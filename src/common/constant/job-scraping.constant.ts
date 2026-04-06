// ── Run-level statuses ────────────────────────────────────────────────────────

export const JOB_SCRAPE_RUN_STATUS = [
  'queued',
  'running',
  'partially_completed',
  'completed',
  'failed',
] as const;

export type JobScrapeRunStatus = (typeof JOB_SCRAPE_RUN_STATUS)[number];

// ── Per-source statuses ───────────────────────────────────────────────────────

export const JOB_SCRAPE_SOURCE_STATUS = [
  'queued',
  'running',
  'completed',
  'failed',
  'blocked',
] as const;

export type JobScrapeSourceStatus = (typeof JOB_SCRAPE_SOURCE_STATUS)[number];

// ── Supported scraping sources ────────────────────────────────────────────────

export const JOB_SCRAPING_SOURCE_NAME = [
  'greenhouse',
  'lever',
  'linkedin',
  'indeed',
  'naukri',
] as const;

export type JobScrapingSourceName = (typeof JOB_SCRAPING_SOURCE_NAME)[number];
