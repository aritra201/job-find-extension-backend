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
import { JobScrapeRun } from './job-scrape-run.entity';

@Table({
  tableName: 'job_search_preferences',
  timestamps: true,
  underscored: true,
})
export class JobSearchPreference extends Model<JobSearchPreference> {
  @PrimaryKey
  @AutoIncrement
  @Column({ type: DataType.INTEGER })
  declare id: number;

  @ForeignKey(() => User)
  @Column({ field: 'user_id', type: DataType.INTEGER, allowNull: false })
  declare user_id: number;

  @BelongsTo(() => User)
  declare user: User;

  /** Human-readable label the user gives this saved search. */
  @Column({ type: DataType.STRING(255), allowNull: false })
  declare name: string;

  @Column({ type: DataType.STRING(255), allowNull: false })
  declare role: string;

  @Column({ field: 'experience_min_years', type: DataType.SMALLINT, allowNull: true })
  declare experience_min_years: number | null;

  @Column({ field: 'experience_max_years', type: DataType.SMALLINT, allowNull: true })
  declare experience_max_years: number | null;

  /** Array of skill strings e.g. ["Node.js", "TypeScript"]. */
  @Column({ type: DataType.JSONB, allowNull: true })
  declare skills: string[] | null;

  @Column({ type: DataType.STRING(255), allowNull: true })
  declare location: string | null;

  @Column({ field: 'work_mode', type: DataType.STRING(50), allowNull: true })
  declare work_mode: string | null;

  @Column({ field: 'employment_type', type: DataType.STRING(50), allowNull: true })
  declare employment_type: string | null;

  /** Array of source keys to scrape e.g. ["greenhouse"]. */
  @Column({ type: DataType.JSONB, allowNull: true })
  declare sources: string[] | null;

  /** Maximum jobs to save per run (server-side cap enforced in service). */
  @Default(50)
  @Column({ field: 'result_limit', type: DataType.SMALLINT, allowNull: false })
  declare result_limit: number;

  @Default(true)
  @Column({ field: 'is_active', type: DataType.BOOLEAN, allowNull: false })
  declare is_active: boolean;

  @HasMany(() => JobScrapeRun)
  declare runs: JobScrapeRun[];
}
