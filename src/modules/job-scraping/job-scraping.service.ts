import { Injectable, Logger, NotFoundException, BadRequestException } from '@nestjs/common';
import { InjectModel } from '@nestjs/sequelize';
import { InjectQueue } from '@nestjs/bullmq';
import type { Queue } from 'bullmq';

import { AuthService } from 'src/modules/auth/auth.service';
import {
  QUEUE_NAMES,
  JOB_SCRAPING_RUNS_JOBS,
} from 'src/common/constant/queues.constants';
import type { JobScrapingRunsJobData } from 'src/common/constant/queues.constants';
import { JobSearchPreference } from 'src/modules/models/job-search-preference.entity';
import { JobScrapeRun } from 'src/modules/models/job-scrape-run.entity';
import { JobScrapeRunSource } from 'src/modules/models/job-scrape-run-source.entity';
import { logUserAiOperationDev } from 'src/common/helpers/ai-dev-logger';
import { UserAiCredentialsService } from 'src/modules/user-ai-config/user-ai-credentials.service';
import type { StartScrapingDto } from './dto/start-scraping.dto';

// ── Response shapes ───────────────────────────────────────────────────────────

export type RunSourceDto = {
  id: number;
  source_name: string;
  status: string;
  jobs_found: number;
  jobs_saved: number;
  duplicate_count: number;
  failed_count: number;
  error_message: string | null;
  started_at: Date | null;
  completed_at: Date | null;
};

export type ScrapeRunDto = {
  id: number;
  user_id: number;
  preference_id: number | null;
  run_name: string | null;
  status: string;
  started_at: Date | null;
  completed_at: Date | null;
  total_sources: number;
  completed_sources: number;
  jobs_found: number;
  jobs_saved: number;
  duplicate_count: number;
  failed_count: number;
  error_message: string | null;
  request_payload: Record<string, unknown> | null;
  sources?: RunSourceDto[];
  created_at: Date;
  updated_at: Date;
};

@Injectable()
export class JobScrapingService {
  private readonly logger = new Logger(JobScrapingService.name);

  constructor(
    private readonly authService: AuthService,
    private readonly userAiCredentials: UserAiCredentialsService,
    @InjectModel(JobSearchPreference)
    private readonly preferenceModel: typeof JobSearchPreference,
    @InjectModel(JobScrapeRun)
    private readonly runModel: typeof JobScrapeRun,
    @InjectModel(JobScrapeRunSource)
    private readonly runSourceModel: typeof JobScrapeRunSource,
    @InjectQueue(QUEUE_NAMES.JOB_SCRAPING_RUNS)
    private readonly scrapingRunsQueue: Queue,
  ) {}

  private async requireUserId(authorization?: string): Promise<number> {
    const me = await this.authService.me(authorization);
    return me.id as number;
  }

  private toRunDto(row: JobScrapeRun, sources?: JobScrapeRunSource[]): ScrapeRunDto {
    const plain = row.get({ plain: true }) as unknown as Record<string, unknown>;
    return {
      id: plain.id as number,
      user_id: plain.user_id as number,
      preference_id: (plain.preference_id as number | null) ?? null,
      run_name: (plain.run_name as string | null) ?? null,
      status: plain.status as string,
      started_at: (plain.started_at as Date | null) ?? null,
      completed_at: (plain.completed_at as Date | null) ?? null,
      total_sources: plain.total_sources as number,
      completed_sources: plain.completed_sources as number,
      jobs_found: plain.jobs_found as number,
      jobs_saved: plain.jobs_saved as number,
      duplicate_count: plain.duplicate_count as number,
      failed_count: plain.failed_count as number,
      error_message: (plain.error_message as string | null) ?? null,
      request_payload: (plain.request_payload as Record<string, unknown> | null) ?? null,
      sources: sources?.map((s) => {
        const sp = s.get({ plain: true }) as unknown as Record<string, unknown>;
        return {
          id: sp.id as number,
          source_name: sp.source_name as string,
          status: sp.status as string,
          jobs_found: sp.jobs_found as number,
          jobs_saved: sp.jobs_saved as number,
          duplicate_count: sp.duplicate_count as number,
          failed_count: sp.failed_count as number,
          error_message: (sp.error_message as string | null) ?? null,
          started_at: (sp.started_at as Date | null) ?? null,
          completed_at: (sp.completed_at as Date | null) ?? null,
        };
      }),
      created_at: plain.createdAt as Date,
      updated_at: plain.updatedAt as Date,
    };
  }

  // ── Public API ──────────────────────────────────────────────────────────────

  async startSearch(
    authorization: string | undefined,
    dto: StartScrapingDto,
  ): Promise<ScrapeRunDto> {
    const userId = await this.requireUserId(authorization);

    const activeCreds = await this.userAiCredentials.resolveForUser(userId);
    if (activeCreds) {
      const userEmail = await this.userAiCredentials.getUserEmail(userId);
      logUserAiOperationDev({
        userId,
        userEmail,
        operation: 'job-scraping-search',
        aiProvider: activeCreds.provider,
        apiKey: activeCreds.apiKey,
      });
    }

    if (!dto.board_tokens?.length && (!dto.sources || dto.sources.includes('greenhouse'))) {
      throw new BadRequestException(
        'board_tokens is required when using the greenhouse source (e.g. ["stripe","airbnb"]).',
      );
    }

    const requestPayload: Record<string, unknown> = {
      role: dto.role,
      experience_min_years: dto.experience_min_years ?? null,
      experience_max_years: dto.experience_max_years ?? null,
      skills: dto.skills ?? [],
      location: dto.location ?? null,
      country: dto.country ?? null,
      work_mode: dto.work_mode ?? null,
      date_posted: dto.date_posted ?? null,
      employment_type: dto.employment_type ?? null,
      sources: dto.sources?.length ? dto.sources : ['greenhouse'],
      board_tokens: dto.board_tokens ?? [],
      result_limit: dto.result_limit ?? 50,
    };

    const run = await this.runModel.create({
      user_id: userId,
      run_name: dto.run_name ?? null,
      status: 'queued',
      request_payload: requestPayload,
    } as never);

    const queueJob = await this.scrapingRunsQueue.add(
      JOB_SCRAPING_RUNS_JOBS.ORCHESTRATE,
      { runId: run.id } satisfies JobScrapingRunsJobData,
    );

    this.logger.log(
      `Enqueued scraping run #${run.id} for userId=${userId} (queueJobId=${queueJob.id})`,
    );

    return this.toRunDto(run);
  }

  async getRuns(authorization: string | undefined): Promise<ScrapeRunDto[]> {
    const userId = await this.requireUserId(authorization);
    const rows = await this.runModel.findAll({
      where: { user_id: userId },
      order: [['createdAt', 'DESC']],
    });
    return rows.map((r) => this.toRunDto(r));
  }

  async getRunById(
    authorization: string | undefined,
    runId: number,
  ): Promise<ScrapeRunDto> {
    const userId = await this.requireUserId(authorization);
    const run = await this.runModel.findOne({ where: { id: runId, user_id: userId } });
    if (!run) throw new NotFoundException('Scraping run not found');

    const sources = await this.runSourceModel.findAll({
      where: { run_id: runId },
      order: [['id', 'ASC']],
    });

    return this.toRunDto(run, sources);
  }

  async retryRun(
    authorization: string | undefined,
    runId: number,
  ): Promise<ScrapeRunDto> {
    const userId = await this.requireUserId(authorization);
    const run = await this.runModel.findOne({ where: { id: runId, user_id: userId } });
    if (!run) throw new NotFoundException('Scraping run not found');

    if (run.status === 'running' || run.status === 'queued') {
      throw new BadRequestException('Run is already active — wait for it to finish first.');
    }

    await run.update({
      status: 'queued',
      started_at: null,
      completed_at: null,
      total_sources: 0,
      completed_sources: 0,
      jobs_found: 0,
      jobs_saved: 0,
      duplicate_count: 0,
      failed_count: 0,
      error_message: null,
    });

    await this.runSourceModel.destroy({ where: { run_id: runId } });

    const queueJob = await this.scrapingRunsQueue.add(
      JOB_SCRAPING_RUNS_JOBS.ORCHESTRATE,
      { runId: run.id } satisfies JobScrapingRunsJobData,
    );

    this.logger.log(`Retrying scraping run #${run.id} (queueJobId=${queueJob.id})`);

    return this.toRunDto(run);
  }
}
