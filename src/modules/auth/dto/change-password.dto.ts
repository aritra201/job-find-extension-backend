import { Transform } from 'class-transformer';
import { IsOptional, IsString, Length } from 'class-validator';

export class ChangePasswordDto {
  /** Omitted when the account has no password yet (e.g. Google-only). */
  @IsOptional()
  @Transform(({ value }) => (value === '' || value === undefined ? undefined : value))
  @IsString()
  @Length(6, 255)
  old_password?: string;

  @IsString()
  @Length(6, 255)
  new_password: string;

  @IsString()
  @Length(6, 255)
  confirm_password: string;
}

