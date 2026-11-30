import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { InjectQueue } from '@nestjs/bullmq';
import { InjectModel } from '@nestjs/sequelize';
import type { Queue } from 'bullmq';
import { col, fn, Op, where } from 'sequelize';

import { AuthService } from 'src/modules/auth/auth.service';
import { Job } from 'src/modules/models/job.entity';
import { JobAnalysis } from 'src/modules/models/job-analysis.entity';
import type { JobStatus } from 'src/common/constant/job.constant';
import {
  QUEUE_NAMES,
  JOB_INTAKE_PROCESSING_JOBS,
} from 'src/common/constant/queues.constants';
import type { CreateJobDto } from './dto/create-job.dto';
import type { ListJobsQueryDto } from './dto/list-jobs.query.dto';
import type { UpdateJobApplicationDto } from './dto/update-job-application.dto';
import type { UpdateJobStatusDto } from './dto/update-job-status.dto';
import { scrapeDatePostedLookbackMs } from 'src/common/constant/job-scraping.constant';
import {
  extractLinkedInJobId,
  jobSourceUrlsEquivalent,
  normalizeJobSourceUrl,
} from 'src/common/helpers/normalize-job-source-url.helper';

/** Passed from job-scraping worker — scopes duplicate vs re-capture. */
export type ScrapeIntakeContext = {
  datePosted: string | null;
  scrapedAt?: Date;
};

export type JobPublicDto = {
  id: number;
  user_id: number;
  title: string;
  company_name: string;
  location: string | null;
  work_mode: string | null;
  work_time: string | null;
  salary: string | null;
  source_platform: string;
  source_url: string | null;
  description: string;
  employment_type: string | null;
  experience_level: string | null;
  skills: string[];
  raw_payload: Record<string, unknown> | null;
  extracted_metadata: Record<string, unknown> | null;
  parsed_job: Record<string, unknown> | null;
  error_message: string | null;
  status: string;
  is_applied: boolean;
  applied_date: Date | null;
  created_at: Date;
  updated_at: Date;
  /** True when intake matched an existing job (dedupe) instead of inserting a new row. */
  already_existed?: boolean;
  analysis_status: string | null;
  analysis_fit_score: number | null;
};

@Injectable()
export class JobsService {
  private readonly logger = new Logger(JobsService.name);

  constructor(
    private readonly authService: AuthService,
    @InjectModel(Job)
    private readonly jobModel: typeof Job,
    @InjectModel(JobAnalysis)
    private readonly jobAnalysisModel: typeof JobAnalysis,
    @InjectQueue(QUEUE_NAMES.JOB_INTAKE_PROCESSING)
    private readonly jobIntakeQueue: Queue,
  ) {}

  private toResponse(row: Job): JobPublicDto {
    const plain = row.get({ plain: true }) as unknown as Record<string, unknown>;
    return {
      id: plain.id as number,
      user_id: plain.user_id as number,
      title: plain.title as string,
      company_name: plain.company_name as string,
      location: (plain.location as string | null) ?? null,
      work_mode: (plain.work_mode as string | null) ?? null,
      work_time: (plain.work_time as string | null) ?? null,
      salary: (plain.salary as string | null) ?? null,
      source_platform: plain.source_platform as string,
      source_url: (plain.source_url as string | null) ?? null,
      description: plain.description as string,
      employment_type: (plain.employment_type as string | null) ?? null,
      experience_level: (plain.experience_level as string | null) ?? null,
      skills: Array.isArray(plain.skills)
        ? (plain.skills as string[]).filter((s) => typeof s === 'string')
        : [],
      raw_payload: (plain.raw_payload as Record<string, unknown> | null) ?? null,
      extracted_metadata:
        (plain.extracted_metadata as Record<string, unknown> | null) ?? null,
      parsed_job: (plain.parsed_job as Record<string, unknown> | null) ?? null,
      error_message: (plain.error_message as string | null) ?? null,
      status: plain.status as string,
      is_applied: Boolean(plain.is_applied),
      applied_date: (plain.applied_date as Date | null) ?? null,
      created_at: plain.createdAt as Date,
      updated_at: plain.updatedAt as Date,
      analysis_status: null,
      analysis_fit_score: null,
    };
  }

  private async attachAnalysisSummaries(
    userId: number,
    items: JobPublicDto[],
  ): Promise<JobPublicDto[]> {
    if (!items.length) {
      return items;
    }
    const jobIds = items.map((item) => item.id);
    const analyses = await this.jobAnalysisModel.findAll({
      where: {
        user_id: userId,
        job_id: { [Op.in]: jobIds },
      },
    });
    const byJobId = new Map<number, JobAnalysis>();
    for (const row of analyses) {
      byJobId.set(row.job_id, row);
    }
    return items.map((item) => {
      const analysis = byJobId.get(item.id);
      if (!analysis) {
        return { ...item, analysis_status: null, analysis_fit_score: null };
      }
      const plain = analysis.get({ plain: true }) as unknown as Record<string, unknown>;
      return {
        ...item,
        analysis_status: (plain.status as string) ?? null,
        analysis_fit_score: (plain.fit_score as number | null) ?? null,
      };
    });
  }

  private async requireUserId(authorization?: string): Promise<number> {
    const me = await this.authService.me(authorization);
    return me.id as number;
  }

  private normalizeOptionalString(value?: string): string | null {
    if (value === undefined || value === null) return null;
    const t = value.trim();
    return t.length ? t : null;
  }

  private normalizeRequiredString(value: string): string {
    return (value ?? '').trim();
  }

  private resolveSourceUrl(
    url: string | null,
    platform?: string,
  ): string | null {
    const raw = this.normalizeOptionalString(url ?? undefined);
    if (!raw) return null;
    return normalizeJobSourceUrl(raw, platform) ?? raw;
  }

  private buildSourceUrlDedupeClause(
    userId: number,
    sourceUrl: string,
    platform?: string,
  ): Record<string, unknown> {
    const urlClauses: unknown[] = [{ source_url: sourceUrl }];
    const linkedInId = extractLinkedInJobId(sourceUrl);
    if (linkedInId && platform === 'linkedin') {
      urlClauses.push(
        { source_url: { [Op.iLike]: `%/jobs/view/${linkedInId}%` } },
        { source_url: { [Op.iLike]: `%-${linkedInId}%` } },
      );
    }
    return {
      user_id: userId,
      [Op.or]: urlClauses,
    };
  }

  private async enqueueStructureJob(jobId: number): Promise<void> {
    const structureJob = await this.jobIntakeQueue.add(
      JOB_INTAKE_PROCESSING_JOBS.STRUCTURE,
      { jobId },
    );
    this.logger.log(
      `Enqueued ${JOB_INTAKE_PROCESSING_JOBS.STRUCTURE} job id=${structureJob.id} for jobId=${jobId} (queue ${QUEUE_NAMES.JOB_INTAKE_PROCESSING})`,
    );
  }

  /**
   * Re-enqueue AI structuring for jobs stuck in `failed` with no `parsed_job`
   * (e.g. DB copied from another env but Redis is empty).
   */
  async requeueFailedStructureJobsOnBoot(): Promise<number> {
    const rows = await this.jobModel.findAll({
      where: { status: 'failed', parsed_job: null },
    });
    let n = 0;
    for (const row of rows) {
      await row.update({ status: 'captured', error_message: null });
      await this.enqueueStructureJob(row.id);
      n += 1;
    }
    return n;
  }

  async retryStructure(
    authorization: string | undefined,
    id: number,
  ): Promise<JobPublicDto> {
    const userId = await this.requireUserId(authorization);
    const row = await this.jobModel.findOne({
      where: { id, user_id: userId },
    });
    if (!row) {
      throw new NotFoundException('Job not found');
    }
    if (row.parsed_job) {
      throw new BadRequestException('Job is already structured.');
    }
    if (row.status === 'processing') {
      throw new BadRequestException('Job structuring is already in progress.');
    }
    await row.update({ status: 'captured', error_message: null });
    await this.enqueueStructureJob(row.id);
    return this.toResponse(await row.reload());
  }

  private normalizeSkills(value?: string[]): string[] | null {
    if (!value?.length) return null;
    const seen = new Set<string>();
    const out: string[] = [];
    for (const raw of value) {
      if (typeof raw !== 'string') continue;
      const t = raw.trim();
      if (!t) continue;
      const key = t.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(t.slice(0, 150));
    }
    return out.length ? out : null;
  }

  private hasListQuery(query?: ListJobsQueryDto): boolean {
    if (!query) return false;
    return Boolean(
      query.page ||
        query.limit ||
        (typeof query.q === 'string' && query.q.trim()) ||
        (typeof query.title === 'string' && query.title.trim()) ||
        (typeof query.company_name === 'string' && query.company_name.trim()) ||
        (typeof query.source_platform === 'string' && query.source_platform.trim()) ||
        typeof query.is_applied === 'boolean',
    );
  }

  private likeLower(colName: 'title' | 'company_name', term: string) {
    const t = term.trim().toLowerCase();
    return where(fn('lower', col(colName)), { [Op.like]: `%${t}%` });
  }

  async intake(
    authorization: string | undefined,
    dto: CreateJobDto,
  ): Promise<JobPublicDto> {
    const userId = await this.requireUserId(authorization);

    const title = this.normalizeRequiredString(dto.title).slice(0, 500);
    const company = this.normalizeRequiredString(dto.company_name).slice(0, 500);
    const sourceUrl = this.resolveSourceUrl(
      this.normalizeOptionalString(dto.source_url),
      dto.source_platform,
    );

    // Best path: if caller provides a job id, update that specific record.
    if (dto.id) {
      const existingById = await this.jobModel.findOne({
        where: { id: dto.id, user_id: userId },
      });
      if (existingById) {
        existingById.title = title;
        existingById.company_name = company;
        existingById.location = this.normalizeOptionalString(dto.location);
        existingById.work_mode = this.normalizeOptionalString(dto.work_mode);
        existingById.work_time = this.normalizeOptionalString(dto.work_time);
        existingById.salary = this.normalizeOptionalString(dto.salary);
        existingById.source_platform = dto.source_platform as never;
        existingById.source_url = sourceUrl;
        existingById.description = this.normalizeRequiredString(dto.description).slice(
          0,
          500000,
        );
        existingById.employment_type = this.normalizeOptionalString(
          dto.employment_type,
        );
        existingById.experience_level = this.normalizeOptionalString(
          dto.experience_level,
        );
        existingById.skills = this.normalizeSkills(dto.skills);
        existingById.raw_payload = dto.raw_payload ?? null;
        existingById.extracted_metadata = dto.extracted_metadata ?? null;
        // keep parsed_job/error_message as-is
        await existingById.save();
        return this.toResponse(await existingById.reload());
      }
      // If id provided but not found, fall back to de-dupe/create path.
    }

    // De-dupe: same user + (source_url OR case-insensitive title+company).
    const dedupeOr: unknown[] = [];
    if (sourceUrl) {
      dedupeOr.push(
        this.buildSourceUrlDedupeClause(userId, sourceUrl, dto.source_platform),
      );
    }
    dedupeOr.push({
      user_id: userId,
      [Op.and]: [
        where(fn('lower', col('title')), title.toLowerCase()),
        where(fn('lower', col('company_name')), company.toLowerCase()),
      ],
    });

    const existing = await this.jobModel.findOne({
      // paranoid table => soft-deleted rows won't match
      where: { [Op.or]: dedupeOr } as never,
      order: [['createdAt', 'DESC']],
    });

    if (existing) {
      // Optionally enrich existing record with any missing info.
      const nextSalary = this.normalizeOptionalString(dto.salary);
      const nextLocation = this.normalizeOptionalString(dto.location);
      const nextWorkMode = this.normalizeOptionalString(dto.work_mode);
      const nextWorkTime = this.normalizeOptionalString(dto.work_time);
      const nextEmployment = this.normalizeOptionalString(dto.employment_type);
      const nextExperience = this.normalizeOptionalString(dto.experience_level);
      const nextSkills = this.normalizeSkills(dto.skills);
      const nextDesc = this.normalizeRequiredString(dto.description);

      let changed = false;
      if (!existing.source_url && sourceUrl) {
        existing.source_url = sourceUrl;
        changed = true;
      }
      if (!existing.salary && nextSalary) {
        existing.salary = nextSalary;
        changed = true;
      }
      if (!existing.location && nextLocation) {
        existing.location = nextLocation;
        changed = true;
      }
      if (!existing.work_mode && nextWorkMode) {
        existing.work_mode = nextWorkMode;
        changed = true;
      }
      if (!existing.work_time && nextWorkTime) {
        existing.work_time = nextWorkTime;
        changed = true;
      }
      if (!existing.employment_type && nextEmployment) {
        existing.employment_type = nextEmployment;
        changed = true;
      }
      if (!existing.experience_level && nextExperience) {
        existing.experience_level = nextExperience;
        changed = true;
      }
      if ((!existing.skills || !existing.skills.length) && nextSkills?.length) {
        existing.skills = nextSkills;
        changed = true;
      }
      if (nextDesc.length > (existing.description?.length ?? 0) + 50) {
        existing.description = nextDesc.slice(0, 500000);
        changed = true;
      }

      if (changed) {
        await existing.save();
      }

      // If we never structured it, ensure we enqueue once.
      if (!existing.parsed_job && existing.status !== 'processing') {
        await this.enqueueStructureJob(existing.id);
      }

      return {
        ...this.toResponse(await existing.reload()),
        already_existed: true,
      };
    }

    const row = await this.jobModel.create({
      user_id: userId,
      title,
      company_name: company,
      location: this.normalizeOptionalString(dto.location),
      work_mode: this.normalizeOptionalString(dto.work_mode),
      work_time: this.normalizeOptionalString(dto.work_time),
      salary: this.normalizeOptionalString(dto.salary),
      source_platform: dto.source_platform,
      source_url: sourceUrl,
      description: this.normalizeRequiredString(dto.description).slice(0, 500000),
      employment_type: this.normalizeOptionalString(dto.employment_type),
      experience_level: this.normalizeOptionalString(dto.experience_level),
      skills: this.normalizeSkills(dto.skills),
      raw_payload: dto.raw_payload ?? null,
      extracted_metadata: dto.extracted_metadata ?? null,
      parsed_job: null,
      error_message: null,
      is_applied: false,
      applied_date: null,
    } as never);

    await this.enqueueStructureJob(row.id);
    return { ...this.toResponse(row), already_existed: false };
  }

  async findAll(
    authorization: string | undefined,
    query?: ListJobsQueryDto,
  ): Promise<
    | JobPublicDto[]
    | {
        items: JobPublicDto[];
        page: number;
        limit: number;
        total: number;
        total_pages: number;
      }
  > {
    const userId = await this.requireUserId(authorization);

    // Backward compatible: if no query params provided, return the original array.
    if (!this.hasListQuery(query)) {
      const rows = await this.jobModel.findAll({
        where: { user_id: userId },
        order: [['createdAt', 'DESC']],
      });
      const items = rows.map((r) => this.toResponse(r));
      return this.attachAnalysisSummaries(userId, items);
    }

    const page = Math.max(1, Number(query?.page || 1));
    const limit = Math.min(100, Math.max(1, Number(query?.limit || 20)));
    const offset = (page - 1) * limit;

    const and: unknown[] = [{ user_id: userId }];

    if (query?.source_platform?.trim()) {
      and.push({ source_platform: query.source_platform.trim() });
    }
    if (typeof query?.is_applied === 'boolean') {
      and.push({ is_applied: query.is_applied });
    }
    if (query?.title?.trim()) {
      and.push(this.likeLower('title', query.title));
    }
    if (query?.company_name?.trim()) {
      and.push(this.likeLower('company_name', query.company_name));
    }
    if (query?.q?.trim()) {
      const q = query.q.trim();
      and.push({
        [Op.or]: [this.likeLower('title', q), this.likeLower('company_name', q)],
      });
    }

    const { count, rows } = await this.jobModel.findAndCountAll({
      where: { [Op.and]: and } as never,
      order: [['createdAt', 'DESC']],
      limit,
      offset,
    });

    const total = count as number;
    const total_pages = Math.max(1, Math.ceil(total / limit));

    const items = rows.map((r) => this.toResponse(r));
    const withAnalysis = await this.attachAnalysisSummaries(userId, items);

    return {
      items: withAnalysis,
      page,
      limit,
      total,
      total_pages,
    };
  }

  async findOne(
    authorization: string | undefined,
    id: number,
  ): Promise<JobPublicDto> {
    const userId = await this.requireUserId(authorization);
    const row = await this.jobModel.findOne({
      where: { id, user_id: userId },
    });
    if (!row) {
      throw new NotFoundException('Job not found');
    }
    return this.toResponse(row);
  }

  async findApplied(
    authorization: string | undefined,
    query?: ListJobsQueryDto,
  ): Promise<
    | JobPublicDto[]
    | {
        items: JobPublicDto[];
        page: number;
        limit: number;
        total: number;
        total_pages: number;
      }
  > {
    return this.findAll(authorization, {
      ...query,
      is_applied: true,
    });
  }

  async updateApplication(
    authorization: string | undefined,
    id: number,
    dto: UpdateJobApplicationDto,
  ): Promise<JobPublicDto> {
    const userId = await this.requireUserId(authorization);
    const row = await this.jobModel.findOne({
      where: { id, user_id: userId },
    });
    if (!row) {
      throw new NotFoundException('Job not found');
    }

    if (dto.is_applied) {
      row.is_applied = true;
      row.applied_date = dto.applied_date
        ? new Date(dto.applied_date)
        : row.applied_date ?? new Date();
    } else {
      row.is_applied = false;
      row.applied_date = null;
    }

    await row.save();
    return this.toResponse(await row.reload());
  }

  async updateStatus(
    authorization: string | undefined,
    id: number,
    dto: UpdateJobStatusDto,
  ): Promise<JobPublicDto> {
    const userId = await this.requireUserId(authorization);
    const row = await this.jobModel.findOne({
      where: { id, user_id: userId },
    });
    if (!row) {
      throw new NotFoundException('Job not found');
    }
    row.status = dto.status as JobStatus;
    await row.save();
    return this.toResponse(await row.reload());
  }

  /**
   * Internal intake for background workers (e.g. job-scraping module).
   * Accepts userId directly — no auth token required.
   * Does NOT auto-enqueue AI structuring; caller triggers on demand via
   * POST /jobs/:id/retry-structure to control token cost.
   */
  private jobCreatedAtMs(job: Job): number {
    const raw = job.createdAt as Date | string | undefined;
    if (!raw) return 0;
    return new Date(raw).getTime();
  }

  /** Existing row is inside the current scrape’s posted-age window → count as duplicate. */
  private scrapeDuplicateWithinLookback(
    existing: Job,
    scrapeCtx: ScrapeIntakeContext,
  ): boolean {
    const lookbackMs = scrapeDatePostedLookbackMs(scrapeCtx.datePosted);
    if (!lookbackMs) {
      return true;
    }
    const anchor = (scrapeCtx.scrapedAt ?? new Date()).getTime();
    const windowStart = anchor - lookbackMs;
    return this.jobCreatedAtMs(existing) >= windowStart;
  }

  private async refreshJobFromScrapeIntake(
    existing: Job,
    dto: CreateJobDto,
  ): Promise<void> {
    const title = this.normalizeRequiredString(dto.title).slice(0, 500);
    const company = this.normalizeRequiredString(dto.company_name).slice(0, 500);
    const sourceUrl = this.resolveSourceUrl(
      this.normalizeOptionalString(dto.source_url),
      dto.source_platform,
    );
    const nextDesc = this.normalizeRequiredString(dto.description);

    existing.title = title;
    existing.company_name = company;
    existing.location = this.normalizeOptionalString(dto.location);
    existing.employment_type = this.normalizeOptionalString(dto.employment_type);
    if (sourceUrl) {
      existing.source_url = sourceUrl;
    }
    if (dto.source_platform) {
      existing.source_platform = dto.source_platform as never;
    }
    if (nextDesc.length >= (existing.description?.length ?? 0)) {
      existing.description = nextDesc.slice(0, 500000);
    }
    const incomingRaw = dto.raw_payload;
    if (incomingRaw && typeof incomingRaw === 'object') {
      const prev =
        existing.raw_payload && typeof existing.raw_payload === 'object'
          ? (existing.raw_payload as Record<string, unknown>)
          : {};
      existing.raw_payload = { ...prev, ...incomingRaw } as never;
    }
    await existing.save();
  }

  async intakeForUser(
    userId: number,
    dto: CreateJobDto,
    scrapeCtx?: ScrapeIntakeContext,
  ): Promise<Pick<JobPublicDto, 'id' | 'status'> & { already_existed: boolean }> {
    const title = this.normalizeRequiredString(dto.title).slice(0, 500);
    const company = this.normalizeRequiredString(dto.company_name).slice(0, 500);
    const sourceUrl = this.resolveSourceUrl(
      this.normalizeOptionalString(dto.source_url),
      dto.source_platform,
    );

    const dedupeOr: unknown[] = [];
    if (sourceUrl) {
      dedupeOr.push(
        this.buildSourceUrlDedupeClause(userId, sourceUrl, dto.source_platform),
      );
    }
    // Scraped jobs: dedupe on URL only (title+company caused false dupes across daily runs).
    if (!scrapeCtx) {
      dedupeOr.push({
        user_id: userId,
        [Op.and]: [
          where(fn('lower', col('title')), title.toLowerCase()),
          where(fn('lower', col('company_name')), company.toLowerCase()),
        ],
      });
    } else if (!sourceUrl) {
      dedupeOr.push({
        user_id: userId,
        [Op.and]: [
          where(fn('lower', col('title')), title.toLowerCase()),
          where(fn('lower', col('company_name')), company.toLowerCase()),
        ],
      });
    }

    const existing = await this.jobModel.findOne({
      where: { [Op.or]: dedupeOr } as never,
      order: [['createdAt', 'DESC']],
    });

    if (existing) {
      if (
        sourceUrl &&
        jobSourceUrlsEquivalent(
          existing.source_url,
          sourceUrl,
          dto.source_platform,
        ) &&
        existing.source_url !== sourceUrl
      ) {
        existing.source_url = sourceUrl;
        await existing.save();
      }
      if (
        scrapeCtx &&
        sourceUrl &&
        jobSourceUrlsEquivalent(
          existing.source_url,
          sourceUrl,
          dto.source_platform,
        ) &&
        !this.scrapeDuplicateWithinLookback(existing, scrapeCtx)
      ) {
        await this.refreshJobFromScrapeIntake(existing, dto);
        return { id: existing.id, status: existing.status, already_existed: false };
      }
      return { id: existing.id, status: existing.status, already_existed: true };
    }

    const row = await this.jobModel.create({
      user_id: userId,
      title,
      company_name: company,
      location: this.normalizeOptionalString(dto.location),
      work_mode: this.normalizeOptionalString(dto.work_mode),
      work_time: null,
      salary: null,
      source_platform: dto.source_platform,
      source_url: sourceUrl,
      description: this.normalizeRequiredString(dto.description).slice(0, 500000),
      employment_type: this.normalizeOptionalString(dto.employment_type),
      experience_level: null,
      skills: this.normalizeSkills(dto.skills),
      raw_payload: dto.raw_payload ?? null,
      extracted_metadata: dto.extracted_metadata ?? null,
      parsed_job: null,
      error_message: null,
      is_applied: false,
      applied_date: null,
    } as never);

    return { id: row.id, status: row.status, already_existed: false };
  }
}
