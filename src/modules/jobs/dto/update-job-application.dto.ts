import { IsBoolean, IsISO8601, IsOptional } from 'class-validator';

export class UpdateJobApplicationDto {
  @IsOptional()
  @IsBoolean()
  is_applied?: boolean;

  @IsOptional()
  @IsISO8601()
  applied_date?: string;
}
