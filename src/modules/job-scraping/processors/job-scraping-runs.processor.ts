import { OnWorkerEvent, Processor, WorkerHost } from '@nestjs/bullmq';
import { Logger } from '@nestjs/common';
import { InjectModel } from '@nestjs/sequelize';
import { InjectQueue } from '@nestjs/bullmq';
import type { Job as BullJob } from 'bullmq';
import type { Queue } from 'bullmq';

import {
  QUEUE_NAMES,
  JOB_SCRAPING_RUNS_JOBS,
  JOB_SCRAPING_SOURCE_JOBS,
  type JobScrapingRunsJobData,
  type JobScrapingSourceJobData,
} from 'src/common/constant/queues.constants';
import { JOB_SCRAPING_SOURCE_NAME } from 'src/common/constant/job-scraping.constant';
import type { JobScrapingSourceName } from 'src/common/constant/job-scraping.constant';
import { JobScrapeRun } from 'src/modules/models/job-scrape-run.entity';
import { JobScrapeRunSource } from 'src/modules/models/job-scrape-run-source.entity';

@Processor(QUEUE_NAMES.JOB_SCRAPING_RUNS, { concurrency: 1 })
export class JobScrapingRunsProcessor extends WorkerHost {
  private readonly logger = new Logger(JobScrapingRunsProcessor.name);

  constructor(
    @InjectModel(JobScrapeRun)
    private readonly runModel: typeof JobScrapeRun,
    @InjectModel(JobScrapeRunSource)
    private readonly runSourceModel: typeof JobScrapeRunSource,
    @InjectQueue(QUEUE_NAMES.JOB_SCRAPING_SOURCE)
    private readonly sourceQueue: Queue,
  ) {
    super();
  }

  async process(job: BullJob<JobScrapingRunsJobData>): Promise<void> {
    if (job.name !== JOB_SCRAPING_RUNS_JOBS.ORCHESTRATE) {
      this.logger.warn(`Unknown job name: ${job.name} — skipping`);
      return;
    }

    const { runId } = job.data;
    this.logger.log(`Orchestrating scraping run #${runId} (queue job ${job.id})`);

    const run = await this.runModel.findByPk(runId);
    if (!run) {
      throw new Error(`JobScrapeRun ${runId} not found`);
    }

    await run.update({ status: 'running', started_at: new Date(), error_message: null });

    const payload = run.request_payload as Record<string, unknown> | null;
    const sources: JobScrapingSourceName[] = Array.isArray(payload?.['sources'])
      ? (payload!['sources'] as string[]).filter(
          (s): s is JobScrapingSourceName =>
            JOB_SCRAPING_SOURCE_NAME.includes(s as JobScrapingSourceName),
        )
      : ['greenhouse'];

    if (!sources.length) {
      await run.update({ status: 'failed', error_message: 'No valid sources in request_payload', completed_at: new Date() });
      return;
    }

    await run.update({ total_sources: sources.length });

    for (const sourceName of sources) {
      const sourceRow = await this.runSourceModel.create({
        run_id: runId,
        source_name: sourceName,
        status: 'queued',
        query_payload: payload,
      } as never);

      await this.sourceQueue.add(
        JOB_SCRAPING_SOURCE_JOBS.SCRAPE,
        { runId, sourceId: sourceRow.id, sourceName } satisfies JobScrapingSourceJobData,
      );

      this.logger.log(`Enqueued source job for run #${runId} source=${sourceName} (sourceId=${sourceRow.id})`);
    }
  }

  @OnWorkerEvent('failed')
  async onFailed(job: BullJob, error: Error) {
    this.logger.error(`Runs job ${job.id} failed: ${error.message}`);
    const { runId } = job.data as JobScrapingRunsJobData;
    await this.runModel.update(
      { status: 'failed', error_message: error.message.slice(0, 1000), completed_at: new Date() },
      { where: { id: runId } },
    );
  }

  @OnWorkerEvent('completed')
  onCompleted(job: BullJob) {
    this.logger.log(`Runs orchestrator job ${job.id} completed`);
  }
}
