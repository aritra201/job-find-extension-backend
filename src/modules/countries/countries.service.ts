import { Injectable } from '@nestjs/common';
import { existsSync, readFileSync } from 'fs';
import { join } from 'path';

export interface CountryOption {
  id: number;
  name: string;
}

@Injectable()
export class CountriesService {
  private readonly countries: CountryOption[];

  constructor() {
    this.countries = this.loadCountries();
  }

  getAll(): CountryOption[] {
    return this.countries;
  }

  private loadCountries(): CountryOption[] {
    const sourcePath = join(process.cwd(), 'src', 'libs', 'country.json');
    const distPath = join(process.cwd(), 'dist', 'libs', 'country.json');
    const filePath = existsSync(sourcePath) ? sourcePath : distPath;
    const raw = readFileSync(filePath, 'utf8');
    const parsed = JSON.parse(raw) as Array<Partial<CountryOption>>;

    return parsed
      .map((item, index) => ({
        id: Number(item.id) || index + 1,
        name: this.normalizeCountryName(String(item.name ?? '').trim()),
      }))
      .filter((item) => item.name.length > 0);
  }

  private normalizeCountryName(name: string): string {
    if (name === 'Ã…land Islands') {
      return 'Aland Islands';
    }

    return name;
  }
}
