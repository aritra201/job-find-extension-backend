import { IsIn, IsOptional, IsString, MaxLength, MinLength } from 'class-validator';

import { RESUME_PARSE_AI_PROVIDER } from 'src/common/constant/resume-parse-ai.constant';

export class UpdateUserAiConfigDto {
  @IsOptional()
  @IsIn([RESUME_PARSE_AI_PROVIDER.OPENAI, RESUME_PARSE_AI_PROVIDER.GEMINI])
  ai_provider?: 1 | 2;

  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(80)
  key_name?: string;

  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  api_model?: string;

  @IsOptional()
  @IsString()
  @MaxLength(4096)
  @MinLength(8, { message: 'api_key must be at least 8 characters when provided' })
  api_key?: string;
}
