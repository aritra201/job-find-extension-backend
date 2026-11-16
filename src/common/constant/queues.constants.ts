export const QUEUE_NAMES = {
  RESUME_PARSING: 'resume-parsing',
  /** Normalize scraped job pages into structured JSON (post-intake). */
  JOB_INTAKE_PROCESSING: 'job-intake-processing-dev',
  JOB_ANALYSIS: 'job-analysis-dev',
  OUTREACH_GENERATION: 'outreach-generation-dev',
  COMPANY_ENRICHMENT: 'company-enrichment-dev',
  /** Orchestrates one full job-scraping run (one job per run). */
  JOB_SCRAPING_RUNS: 'job-scraping-runs-dev',
  /** Scrapes one source inside a run (one job per source per run). */
  JOB_SCRAPING_SOURCE: 'job-scraping-source-dev',
} as const;

export type QueueName = (typeof QUEUE_NAMES)[keyof typeof QUEUE_NAMES];

export const RESUME_PARSING_JOBS = {
  PARSE: 'parse',
} as const;

export type ResumeParsningJobData = {
  resumeId: number;
};

export const JOB_INTAKE_PROCESSING_JOBS = {
  STRUCTURE: 'structure',
} as const;

export type JobIntakeProcessingJobData = {
  jobId: number;
};

export const JOB_ANALYSIS_JOBS = {
  ANALYZE: 'analyze',
} as const;

export type JobAnalysisJobData = {
  jobId: number;
};

export const OUTREACH_GENERATION_JOBS = {
  GENERATE: 'generate',
} as const;

export type OutreachGenerationJobData = {
  outreachId: number;
};

export const COMPANY_ENRICHMENT_JOBS = {
  ENRICH: 'enrich',
} as const;

// ── Job scraping ──────────────────────────────────────────────────────────────

export const JOB_SCRAPING_RUNS_JOBS = {
  /** Orchestrate one full scraping run (create sources, enqueue source jobs). */
  ORCHESTRATE: 'orchestrate',
} as const;

export type JobScrapingRunsJobData = {
  runId: number;
};

export const JOB_SCRAPING_SOURCE_JOBS = {
  /** Scrape one source for one run using Playwright. */
  SCRAPE: 'scrape',
} as const;

export type JobScrapingSourceJobData = {
  runId: number;
  sourceId: number;
  sourceName: string;
};
