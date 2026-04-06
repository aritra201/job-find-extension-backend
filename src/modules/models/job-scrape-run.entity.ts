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
  HasMany,
} from 'sequelize-typescript';

import { User } from './user.entity';
import { JobSearchPreference } from './job-search-preference.entity';
import { JobScrapeRunSource } from './job-scrape-run-source.entity';
import {
  JOB_SCRAPE_RUN_STATUS,
  type JobScrapeRunStatus,
} from 'src/common/constant/job-scraping.constant';

@Table({
  tableName: 'job_scrape_runs',
  timestamps: true,
  underscored: true,
})
export class JobScrapeRun extends Model<JobScrapeRun> {
  @PrimaryKey
  @AutoIncrement
  @Column({ type: DataType.INTEGER })
  declare id: number;

  @ForeignKey(() => User)
  @Column({ field: 'user_id', type: DataType.INTEGER, allowNull: false })
  declare user_id: number;

  @BelongsTo(() => User)
  declare user: User;

  /** Nullable — set when run is triggered from a saved preference. */
  @ForeignKey(() => JobSearchPreference)
  @Column({ field: 'preference_id', type: DataType.INTEGER, allowNull: true })
  declare preference_id: number | null;

  @BelongsTo(() => JobSearchPreference)
  declare preference: JobSearchPreference;

  /** Optional label shown in the dashboard. */
  @Column({ field: 'run_name', type: DataType.STRING(255), allowNull: true })
  declare run_name: string | null;

  @Default('queued')
  @Column({
    type: DataType.ENUM(...JOB_SCRAPE_RUN_STATUS),
    allowNull: false,
  })
  declare status: JobScrapeRunStatus;

  @Column({ field: 'started_at', type: DataType.DATE, allowNull: true })
  declare started_at: Date | null;

  @Column({ field: 'completed_at', type: DataType.DATE, allowNull: true })
  declare completed_at: Date | null;

  @Default(0)
  @Column({ field: 'total_sources', type: DataType.SMALLINT, allowNull: false })
  declare total_sources: number;

  @Default(0)
  @Column({ field: 'completed_sources', type: DataType.SMALLINT, allowNull: false })
  declare completed_sources: number;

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

  /** Snapshot of the search criteria sent with this run. */
  @Column({ field: 'request_payload', type: DataType.JSONB, allowNull: true })
  declare request_payload: Record<string, unknown> | null;

  @HasMany(() => JobScrapeRunSource)
  declare sources: JobScrapeRunSource[];
}
