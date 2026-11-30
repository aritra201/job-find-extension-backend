import { OnWorkerEvent, Processor, WorkerHost } from '@nestjs/bullmq';
import { Logger } from '@nestjs/common';
import { InjectModel } from '@nestjs/sequelize';
import type { Job as BullJob } from 'bullmq';

import {
  QUEUE_NAMES,
  JOB_SCRAPING_SOURCE_JOBS,
  type JobScrapingSourceJobData,
} from 'src/common/constant/queues.constants';
import { JobScrapeRun } from 'src/modules/models/job-scrape-run.entity';
import { JobScrapeRunSource } from 'src/modules/models/job-scrape-run-source.entity';
import { JobsService } from 'src/modules/jobs/jobs.service';
import type { JobSourcePlatform } from 'src/common/constant/job.constant';
import { GreenhouseScraper } from '../scrapers/greenhouse.scraper';
import { LinkedInScraper } from '../scrapers/linkedin.scraper';
import { NaukriScraper } from '../scrapers/naukri.scraper';
import { IndeedScraper } from '../scrapers/indeed.scraper';
import type { ScraperAdapter, ScraperCriteria } from '../scrapers/scraper.interface';

const SOURCE_SCRAPE_TIMEOUT_MS = 16 * 60 * 1000;

@Processor(QUEUE_NAMES.JOB_SCRAPING_SOURCE, {
  concurrency: 1,
  lockDuration: SOURCE_SCRAPE_TIMEOUT_MS + 60_000,
  maxStalledCount: 1,
})
export class JobScrapingSourceProcessor extends WorkerHost {
  private readonly logger = new Logger(JobScrapingSourceProcessor.name);

  constructor(
    @InjectModel(JobScrapeRun)
    private readonly runModel: typeof JobScrapeRun,
    @InjectModel(JobScrapeRunSource)
    private readonly runSourceModel: typeof JobScrapeRunSource,
    private readonly jobsService: JobsService,
    private readonly greenhouseScraper: GreenhouseScraper,
    private readonly linkedInScraper: LinkedInScraper,
    private readonly naukriScraper: NaukriScraper,
    private readonly indeedScraper: IndeedScraper,
  ) {
    super();
  }

  async process(job: BullJob<JobScrapingSourceJobData>): Promise<void> {
    if (job.name !== JOB_SCRAPING_SOURCE_JOBS.SCRAPE) {
      this.logger.warn(`Unknown job name: ${job.name} — skipping`);
      return;
    }

    const { runId, sourceId, sourceName } = job.data;
    this.logger.log(`Scraping source=${sourceName} runId=${runId} sourceId=${sourceId}`);

    const sourceRow = await this.runSourceModel.findByPk(sourceId);
    if (!sourceRow) {
      throw new Error(`JobScrapeRunSource ${sourceId} not found`);
    }

    const run = await this.runModel.findByPk(runId);
    if (!run) {
      throw new Error(`JobScrapeRun ${runId} not found`);
    }

    await sourceRow.update({ status: 'running', started_at: new Date() });

    const payload = (sourceRow.query_payload ?? {}) as Record<string, unknown>;
    const criteria: ScraperCriteria = {
      role: String(payload.role ?? ''),
      skills: Array.isArray(payload.skills) ? (payload.skills as string[]) : [],
      location: payload.location ? String(payload.location) : null,
      country: payload.country ? String(payload.country) : null,
      experience_min_years: payload.experience_min_years != null ? Number(payload.experience_min_years) : null,
      experience_max_years: payload.experience_max_years != null ? Number(payload.experience_max_years) : null,
      employment_type: payload.employment_type ? String(payload.employment_type) : null,
      work_mode: payload.work_mode ? String(payload.work_mode) : null,
      date_posted: payload.date_posted ? String(payload.date_posted) : null,
      result_limit: payload.result_limit ? Math.min(100, Number(payload.result_limit)) : 50,
    };

    const boardTokens: string[] = Array.isArray(payload.board_tokens)
      ? (payload.board_tokens as string[])
      : [];

    let found = 0;
    let saved = 0;
    let duplicates = 0;
    let failed = 0;

    try {
      const rawJobs = await this.scrapeWithTimeout(sourceName, criteria, boardTokens);
      found = rawJobs.length;

      for (const raw of rawJobs) {
        try {
          const result = await this.jobsService.intakeForUser(
            run.user_id,
            {
              title: raw.title,
              company_name: raw.company_name,
              location: raw.location ?? undefined,
              source_platform: sourceName as JobSourcePlatform,
              source_url: raw.source_url,
              description: raw.description,
              employment_type: raw.employment_type ?? undefined,
              raw_payload: {
                external_id: raw.external_id,
                scrape_run_id: runId,
                source: sourceName,
                scraper_version: '1',
              },
            },
            {
              datePosted: criteria.date_posted,
              scrapedAt: new Date(),
            },
          );

          if (result.already_existed) {
            duplicates += 1;
          } else {
            saved += 1;
          }
        } catch (err) {
          this.logger.warn(
            `Failed to intake job "${raw.title}" from ${sourceName}: ${err instanceof Error ? err.message : String(err)}`,
          );
          failed += 1;
        }
      }

      await sourceRow.update({
        status: 'completed',
        jobs_found: found,
        jobs_saved: saved,
        duplicate_count: duplicates,
        failed_count: failed,
        completed_at: new Date(),
      });

      this.logger.log(
        `Source ${sourceName} done: found=${found} saved=${saved} dupes=${duplicates} failed=${failed}`,
      );
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      this.logger.error(`Source ${sourceName} scrape error: ${message}`);

      await sourceRow.update({
        status: 'failed',
        jobs_found: found,
        jobs_saved: saved,
        duplicate_count: duplicates,
        failed_count: failed,
        error_message: message.slice(0, 1000),
        completed_at: new Date(),
      });

      throw err;
    } finally {
      await this.updateRunAggregates(runId);
    }
  }

  private async scrapeWithTimeout(
    sourceName: string,
    criteria: ScraperCriteria,
    boardTokens: string[],
  ) {
    const scraper = this.pickScraper(sourceName);
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      return await Promise.race([
        scraper.scrape(criteria, boardTokens),
        new Promise<never>((_, reject) => {
          timer = setTimeout(
            () =>
              reject(
                new Error(
                  `Scrape timed out after ${Math.round(SOURCE_SCRAPE_TIMEOUT_MS / 60_000)} minutes (${sourceName})`,
                ),
              ),
            SOURCE_SCRAPE_TIMEOUT_MS,
          );
        }),
      ]);
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  /** Pick the right scraper adapter based on source name. */
  private pickScraper(sourceName: string): ScraperAdapter {
    if (sourceName === 'greenhouse') return this.greenhouseScraper;
    if (sourceName === 'linkedin')   return this.linkedInScraper;
    if (sourceName === 'naukri')     return this.naukriScraper;
    if (sourceName === 'indeed')     return this.indeedScraper;
    throw new Error(`No scraper registered for source: ${sourceName}`);
  }

  /** Re-aggregate counts on the parent run row and determine final run status. */
  private async updateRunAggregates(runId: number): Promise<void> {
    const sources = await this.runSourceModel.findAll({ where: { run_id: runId } });

    const totalSources = sources.length;
    const completedSources = sources.filter((s) =>
      s.status === 'completed' || s.status === 'failed' || s.status === 'blocked',
    ).length;

    const jobsFound = sources.reduce((n, s) => n + s.jobs_found, 0);
    const jobsSaved = sources.reduce((n, s) => n + s.jobs_saved, 0);
    const duplicateCount = sources.reduce((n, s) => n + s.duplicate_count, 0);
    const failedCount = sources.reduce((n, s) => n + s.failed_count, 0);

    let runStatus: 'running' | 'completed' | 'partially_completed' = 'running';
    if (completedSources === totalSources) {
      const anyFailed = sources.some((s) => s.status === 'failed' || s.status === 'blocked');
      const anyOk = sources.some((s) => s.status === 'completed');
      runStatus = anyFailed && anyOk ? 'partially_completed' : anyFailed ? 'completed' : 'completed';
    }

    const update: Record<string, unknown> = {
      total_sources: totalSources,
      completed_sources: completedSources,
      jobs_found: jobsFound,
      jobs_saved: jobsSaved,
      duplicate_count: duplicateCount,
      failed_count: failedCount,
    };

    if (completedSources === totalSources) {
      update.status = runStatus;
      update.completed_at = new Date();
    }

    await this.runModel.update(update, { where: { id: runId } });
  }

  @OnWorkerEvent('failed')
  async onFailed(job: BullJob, error: Error) {
    this.logger.error(`Source job ${job.id} failed: ${error.message}`);
    const { runId } = job.data as JobScrapingSourceJobData;
    await this.updateRunAggregates(runId);
  }

  @OnWorkerEvent('completed')
  onCompleted(job: BullJob) {
    this.logger.log(`Source job ${job.id} completed`);
  }
}
