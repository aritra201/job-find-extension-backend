import {
  Table,
  Column,
  Model,
  DataType,
  PrimaryKey,
  AutoIncrement,
  ForeignKey,
  BelongsTo,
} from 'sequelize-typescript';

import { CompanyContact } from './company-contact.entity';

@Table({
  tableName: 'company_contact_sources',
  timestamps: true,
  underscored: true,
})
export class CompanyContactSource extends Model<CompanyContactSource> {
  @PrimaryKey
  @AutoIncrement
  @Column({ type: DataType.INTEGER })
  declare id: number;

  @ForeignKey(() => CompanyContact)
  @Column({ field: 'contact_id', type: DataType.INTEGER, allowNull: false })
  declare contact_id: number;

  @BelongsTo(() => CompanyContact)
  declare contact: CompanyContact;

  @Column({ field: 'page_url', type: DataType.TEXT, allowNull: false })
  declare page_url: string;

  @Column({ field: 'source_type', type: DataType.STRING(64), allowNull: false })
  declare source_type: string;

  @Column({ field: 'raw_text', type: DataType.TEXT, allowNull: true })
  declare raw_text: string | null;

  @Column({ field: 'raw_payload_json', type: DataType.JSONB, allowNull: true })
  declare raw_payload_json: Record<string, unknown> | null;
}
