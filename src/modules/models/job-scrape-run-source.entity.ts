import {
  Table,
  Column,
  Model,
  DataType,
  PrimaryKey,
  AutoIncrement,
  Default,
  ForeignKey,
  BelongsTo,
} from 'sequelize-typescript';

import { JobScrapeRun } from './job-scrape-run.entity';
import {
  JOB_SCRAPE_SOURCE_STATUS,
  JOB_SCRAPING_SOURCE_NAME,
  type JobScrapeSourceStatus,
  type JobScrapingSourceName,
} from 'src/common/constant/job-scraping.constant';

@Table({
  tableName: 'job_scrape_run_sources',
  timestamps: true,
  underscored: true,
})
export class JobScrapeRunSource extends Model<JobScrapeRunSource> {
  @PrimaryKey
  @AutoIncrement
  @Column({ type: DataType.INTEGER })
  declare id: number;

  @ForeignKey(() => JobScrapeRun)
  @Column({ field: 'run_id', type: DataType.INTEGER, allowNull: false })
  declare run_id: number;

  @BelongsTo(() => JobScrapeRun)
  declare run: JobScrapeRun;

  @Column({
    field: 'source_name',
    type: DataType.ENUM(...JOB_SCRAPING_SOURCE_NAME),
    allowNull: false,
  })
  declare source_name: JobScrapingSourceName;

  @Default('queued')
  @Column({
    type: DataType.ENUM(...JOB_SCRAPE_SOURCE_STATUS),
    allowNull: false,
  })
  declare status: JobScrapeSourceStatus;

  /** Criteria sent to this specific source (may differ from run-level payload). */
  @Column({ field: 'query_payload', type: DataType.JSONB, allowNull: true })
  declare query_payload: Record<string, unknown> | null;

  @Default(0)
  @Column({ field: 'jobs_found', type: DataType.INTEGER, allowNull: false })
  declare jobs_found: number;

  @Default(0)
  @Column({ field: 'jobs_saved', type: DataType.INTEGER, allowNull: false })
  declare jobs_saved: number;

  @Default(0)
  @Column({ field: 'duplicate_count', type: DataType.INTEGER, allowNull: false })
  declare duplicate_count: number;

  @Default(0)
  @Column({ field: 'failed_count', type: DataType.INTEGER, allowNull: false })
  declare failed_count: number;

  @Column({ field: 'error_message', type: DataType.TEXT, allowNull: true })
  declare error_message: string | null;

  @Column({ field: 'started_at', type: DataType.DATE, allowNull: true })
  declare started_at: Date | null;

  @Column({ field: 'completed_at', type: DataType.DATE, allowNull: true })
  declare completed_at: Date | null;
}
