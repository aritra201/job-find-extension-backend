import {
  Table,
  Column,
  Model,
  DataType,
  PrimaryKey,
  AutoIncrement,
  ForeignKey,
  BelongsTo,
  HasMany,
} from 'sequelize-typescript';

import { User } from './user.entity';
import { Job } from './job.entity';
import { Company } from './company.entity';
import { CompanyContactSource } from './company-contact-source.entity';
import type { CompanyContactVerificationStatus } from 'src/common/constant/company-contact.constant';

@Table({
  tableName: 'company_contacts',
  timestamps: true,
  underscored: true,
})
export class CompanyContact extends Model<CompanyContact> {
  @PrimaryKey
  @AutoIncrement
  @Column({ type: DataType.INTEGER })
  declare id: number;

  @ForeignKey(() => User)
  @Column({ field: 'user_id', type: DataType.INTEGER, allowNull: false })
  declare user_id: number;

  @BelongsTo(() => User)
  declare user: User;

  @ForeignKey(() => Company)
  @Column({ field: 'company_id', type: DataType.INTEGER, allowNull: false })
  declare company_id: number;

  @BelongsTo(() => Company)
  declare company: Company;

  @ForeignKey(() => Job)
  @Column({ field: 'job_id', type: DataType.INTEGER, allowNull: true })
  declare job_id: number | null;

  @BelongsTo(() => Job)
  declare job: Job;

  @Column({ field: 'full_name', type: DataType.STRING(500), allowNull: true })
  declare full_name: string | null;

  @Column({ field: 'first_name', type: DataType.STRING(255), allowNull: true })
  declare first_name: string | null;

  @Column({ field: 'last_name', type: DataType.STRING(255), allowNull: true })
  declare last_name: string | null;

  @Column({ type: DataType.STRING(255), allowNull: true })
  declare title: string | null;

  @Column({ type: DataType.STRING(255), allowNull: true })
  declare department: string | null;

  @Column({ field: 'linkedin_profile_url', type: DataType.TEXT, allowNull: true })
  declare linkedin_profile_url: string | null;

  @Column({ type: DataType.STRING(255), allowNull: true })
  declare email: string | null;

  @Column({ type: DataType.STRING(50), allowNull: true })
  declare phone: string | null;

  /** How the row was first captured (e.g. company_website). */
  @Column({ type: DataType.STRING(64), allowNull: false })
  declare source: string;

  @Column({ field: 'confidence_score', type: DataType.SMALLINT, allowNull: false })
  declare confidence_score: number;

  @Column({
    field: 'verification_status',
    type: DataType.STRING(32),
    allowNull: false,
  })
  declare verification_status: CompanyContactVerificationStatus;

  @Column({
    field: 'selected_for_outreach',
    type: DataType.BOOLEAN,
    allowNull: false,
  })
  declare selected_for_outreach: boolean;

  @HasMany(() => CompanyContactSource)
  declare sources: CompanyContactSource[];
}
