import {
  ArrayMaxSize,
  IsArray,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

import { JOB_SCRAPING_SOURCE_NAME } from 'src/common/constant/job-scraping.constant';
import type { JobScrapingSourceName } from 'src/common/constant/job-scraping.constant';

export class StartScrapingDto {
  @IsString()
  @MaxLength(255)
  role: string;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(20)
  experience_min_years?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(20)
  experience_max_years?: number;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @IsString({ each: true })
  @MaxLength(100, { each: true })
  skills?: string[];

  @IsOptional()
  @IsString()
  @MaxLength(255)
  location?: string;

  /** Country name e.g. "India", "United States" */
  @IsOptional()
  @IsString()
  @MaxLength(100)
  country?: string;

  @IsOptional()
  @IsString()
  @MaxLength(50)
  work_mode?: string;

  @IsOptional()
  @IsIn(['full-time', 'part-time', 'contract', 'temporary', 'internship', 'volunteer'])
  employment_type?: string;

  /**
   * Only scrape jobs posted within this window.
   * '24h' | '3d' | '7d' | '30d' — omit for any time.
   */
  @IsOptional()
  @IsIn(['24h', '3d', '7d', '30d'])
  date_posted?: string;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(5)
  @IsIn(JOB_SCRAPING_SOURCE_NAME as unknown as string[], { each: true })
  sources?: JobScrapingSourceName[];

  /**
   * Required only for the "greenhouse" source.
   * Not needed for linkedin / indeed / naukri.
   */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @IsString({ each: true })
  @MaxLength(100, { each: true })
  board_tokens?: string[];

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(100)
  result_limit?: number;

  @IsOptional()
  @IsString()
  @MaxLength(255)
  run_name?: string;
}
