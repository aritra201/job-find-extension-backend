import { IsBoolean } from 'class-validator';

export class SelectCompanyContactDto {
  @IsBoolean()
  selected: boolean;
}
