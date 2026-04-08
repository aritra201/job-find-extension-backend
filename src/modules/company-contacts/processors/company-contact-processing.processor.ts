import { OnWorkerEvent, Processor, WorkerHost } from '@nestjs/bullmq';
import { Logger } from '@nestjs/common';
import type { Job as BullJob } from 'bullmq';

import {
  COMPANY_CONTACT_PROCESSING_JOBS,
  QUEUE_NAMES,
  type CompanyContactProcessingJobData,
} from 'src/common/constant/queues.constants';

/**
 * V1 placeholder: logs capture batches. Future: normalize fields, dedupe across companies, enrich.
 */
@Processor(QUEUE_NAMES.COMPANY_CONTACT_PROCESSING, { concurrency: 2 })
export class CompanyContactProcessingProcessor extends WorkerHost {
  private readonly logger = new Logger(CompanyContactProcessingProcessor.name);

  async process(bullJob: BullJob<CompanyContactProcessingJobData>): Promise<void> {
    if (bullJob.name !== COMPANY_CONTACT_PROCESSING_JOBS.PROCESS_CAPTURE) {
      this.logger.warn(`Unknown job name: ${bullJob.name} — skipping`);
      return;
    }
    const { contactIds } = bullJob.data;
    this.logger.log(
      `company-contact-processing #${bullJob.id} — ${contactIds.length} contact(s): ${contactIds.join(', ')}`,
    );
  }

  @OnWorkerEvent('failed')
  onFailed(job: BullJob<CompanyContactProcessingJobData>, err: Error): void {
    this.logger.error(`Job ${job.id} failed: ${err.message}`);
  }
}
