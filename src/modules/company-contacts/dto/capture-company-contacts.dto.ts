import { Type } from 'class-transformer';
import {
  ArrayMinSize,
  IsArray,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';

import { COMPANY_CONTACT_CAPTURE_SOURCE } from 'src/common/constant/company-contact.constant';

export class CaptureCompanyContactRowDto {
  @IsOptional()
  @IsString()
  @MaxLength(500)
  full_name?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(255)
  job_title?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(2048)
  linkedin_url?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(255)
  email?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(50)
  phone?: string | null;
}

export class CaptureCompanyContactsDto {
  @IsIn(COMPANY_CONTACT_CAPTURE_SOURCE as unknown as string[])
  source: (typeof COMPANY_CONTACT_CAPTURE_SOURCE)[number];

  @IsOptional()
  @IsInt()
  @Min(1)
  job_id?: number;

  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  company_name: string;

  @IsOptional()
  @IsString()
  @MaxLength(255)
  company_domain?: string | null;

  @IsString()
  @IsNotEmpty()
  @MaxLength(2048)
  page_url: string;

  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => CaptureCompanyContactRowDto)
  contacts: CaptureCompanyContactRowDto[];

  @IsOptional()
  @IsString()
  @MaxLength(48_000)
  raw_text?: string | null;
}
