import { Injectable } from '@nestjs/common';
import { existsSync, readFileSync } from 'fs';
import { join } from 'path';

export interface CityOption {
  id: number;
  name: string;
}

interface RawCityOption {
  id?: number;
  'city/state'?: string;
}

@Injectable()
export class CitiesService {
  private readonly cities: CityOption[];

  constructor() {
    this.cities = this.loadCities();
  }

  getAll(): CityOption[] {
    return this.cities;
  }

  private loadCities(): CityOption[] {
    const sourcePath = join(process.cwd(), 'src', 'libs', 'city.json');
    const distPath = join(process.cwd(), 'dist', 'libs', 'city.json');
    const filePath = existsSync(sourcePath) ? sourcePath : distPath;
    const raw = readFileSync(filePath, 'utf8');
    const parsed = JSON.parse(raw) as RawCityOption[];

    return parsed
      .map((item, index) => ({
        id: Number(item.id) || index + 1,
        name: String(item['city/state'] ?? '').trim(),
      }))
      .filter((item) => item.name.length > 0);
  }
}
