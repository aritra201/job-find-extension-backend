import {
  Table,
  Column,
  Model,
  DataType,
  PrimaryKey,
  AutoIncrement,
  Default,
} from 'sequelize-typescript';
import { USER_ROLES } from 'src/common/constant/user.constant';
import type { UserRole } from 'src/common/constant/user.constant';
import type { AuthMethod } from 'src/common/constant/auth.constant';

@Table({ tableName: 'users', timestamps: true, paranoid: true, underscored: true })
export class User extends Model<User> {
  @PrimaryKey
  @AutoIncrement
  @Column({ type: DataType.INTEGER })
  declare id: number;

  @Column({ field: 'first_name', type: DataType.STRING(100), allowNull: false })
  declare first_name: string;

  @Column({ field: 'last_name', type: DataType.STRING(100), allowNull: true })
  declare last_name: string | null;

  @Column({ type: DataType.STRING(150), allowNull: false, unique: true })
  declare email: string;

  @Column({ type: DataType.STRING(100), allowNull: true })
  declare country_code: string | null;

  @Column({ type: DataType.STRING(20), allowNull: true })
  declare phone_number: string | null;

  /** Null until password is set (e.g. Google-only signup). */
  @Column({ type: DataType.STRING(255), allowNull: true })
  declare password_hash: string | null;

  @Default('local')
  @Column({ field: 'auth_method', type: DataType.STRING(20), allowNull: false })
  declare auth_method: AuthMethod;

  /** Google account subject (`sub`) when signed up or linked via Google. */
  @Column({ field: 'google_sub', type: DataType.STRING(255), allowNull: true, unique: true })
  declare google_sub: string | null;

  @Default(true)
  @Column({ field: 'is_active', type: DataType.BOOLEAN, allowNull: false })
  declare is_active: boolean;

  @Default(false)
  @Column({ field: 'is_verified', type: DataType.BOOLEAN, allowNull: false })
  declare is_verified: boolean;

  @Default(0)
  @Column({ field: 'password_reset_version', type: DataType.INTEGER, allowNull: false })
  declare password_reset_version: number;

  @Default('user')
  @Column({ type: DataType.ENUM(...USER_ROLES), allowNull: false })
  declare user_role: UserRole;
}