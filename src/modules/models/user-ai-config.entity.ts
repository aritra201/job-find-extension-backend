import {
  AutoIncrement,
  BelongsTo,
  Column,
  DataType,
  Default,
  ForeignKey,
  Model,
  PrimaryKey,
  Table,
} from 'sequelize-typescript';

import { User } from './user.entity';

/** 1 = OpenAI, 2 = Gemini */
export type UserAiProviderId = 1 | 2;

@Table({
  tableName: 'user_ai_configs',
  timestamps: true,
  underscored: true,
})
export class UserAiConfig extends Model<UserAiConfig> {
  @PrimaryKey
  @AutoIncrement
  @Column({ type: DataType.INTEGER })
  declare id: number;

  @ForeignKey(() => User)
  @Column({ field: 'user_id', type: DataType.INTEGER, allowNull: false })
  declare user_id: number;

  @BelongsTo(() => User)
  declare user: User;

  @Column({ field: 'ai_provider', type: DataType.SMALLINT, allowNull: false })
  declare ai_provider: UserAiProviderId;

  /** User-defined label so multiple keys are easy to tell apart. */
  @Column({ field: 'key_name', type: DataType.STRING(80), allowNull: false, defaultValue: '' })
  declare key_name: string;

  @Column({ field: 'api_model', type: DataType.STRING(120), allowNull: false })
  declare api_model: string;

  @Column({ field: 'api_key', type: DataType.TEXT, allowNull: false })
  declare api_key: string;

  @Default(false)
  @Column({ field: 'is_active', type: DataType.BOOLEAN, allowNull: false })
  declare is_active: boolean;
}
