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

import { User } from './user.entity';

@Table({
  tableName: 'companies',
  timestamps: true,
  underscored: true,
})
export class Company extends Model<Company> {
  @PrimaryKey
  @AutoIncrement
  @Column({ type: DataType.INTEGER })
  declare id: number;

  @ForeignKey(() => User)
  @Column({ field: 'user_id', type: DataType.INTEGER, allowNull: false })
  declare user_id: number;

  @BelongsTo(() => User)
  declare user: User;

  @Column({ type: DataType.STRING(500), allowNull: false })
  declare name: string;

  /** Normalized hostname, e.g. acme.com */
  @Column({ type: DataType.STRING(255), allowNull: true })
  declare domain: string | null;

  @Column({ field: 'website_url', type: DataType.TEXT, allowNull: true })
  declare website_url: string | null;

  @Column({ field: 'linkedin_url', type: DataType.TEXT, allowNull: true })
  declare linkedin_url: string | null;
}
