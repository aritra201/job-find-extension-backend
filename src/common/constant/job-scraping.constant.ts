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

/** UI scrape filter → lookback window (matches board filters). */
export const JOB_SCRAPE_DATE_POSTED_LOOKBACK_MS: Record<string, number> = {
  '24h': 24 * 60 * 60 * 1000,
  '3d': 3 * 24 * 60 * 60 * 1000,
  '7d': 7 * 24 * 60 * 60 * 1000,
  '30d': 30 * 24 * 60 * 60 * 1000,
};

export type JobScrapeDatePosted = keyof typeof JOB_SCRAPE_DATE_POSTED_LOOKBACK_MS;

export function scrapeDatePostedLookbackMs(
  datePosted: string | null | undefined,
): number | null {
  if (!datePosted) return null;
  return JOB_SCRAPE_DATE_POSTED_LOOKBACK_MS[datePosted] ?? null;
}
