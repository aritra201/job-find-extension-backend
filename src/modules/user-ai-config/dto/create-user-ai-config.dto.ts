import { Type } from 'class-transformer';
import { IsBoolean, IsIn, IsInt, IsOptional, IsString, MaxLength, MinLength } from 'class-validator';

import { RESUME_PARSE_AI_PROVIDER } from 'src/common/constant/resume-parse-ai.constant';

export class CreateUserAiConfigDto {
  @Type(() => Number)
  @IsInt()
  @IsIn([RESUME_PARSE_AI_PROVIDER.OPENAI, RESUME_PARSE_AI_PROVIDER.GEMINI])
  ai_provider: 1 | 2;

  @IsString()
  @MinLength(1)
  @MaxLength(80)
  key_name: string;

  @IsString()
  @MinLength(1)
  @MaxLength(120)
  api_model: string;

  @IsString()
  @MinLength(8)
  @MaxLength(4096)
  api_key: string;

  /** When true (default), this key becomes the only active key for the user. */
  @IsOptional()
  @Type(() => Boolean)
  @IsBoolean()
  set_active?: boolean;
}
