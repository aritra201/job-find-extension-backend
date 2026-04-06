export interface RawScrapedJob {
  title: string;
  company_name: string;
  location: string | null;
  description: string;
  source_url: string;
  employment_type: string | null;
  external_id: string;
}

export interface ScraperCriteria {
  role: string;
  skills: string[];
  location: string | null;
  /** Country name e.g. "India", "United States" */
  country: string | null;
  experience_min_years: number | null;
  experience_max_years: number | null;
  employment_type: string | null;
  work_mode: string | null;
  /** e.g. '24h' | '3d' | '7d' | '30d' — null means any time */
  date_posted: string | null;
  result_limit: number;
}

export interface ScraperAdapter {
  scrape(criteria: ScraperCriteria, boardTokens: string[]): Promise<RawScrapedJob[]>;
}
