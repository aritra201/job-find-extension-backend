import { Injectable, Logger } from '@nestjs/common';
import type { ScraperAdapter, ScraperCriteria, RawScrapedJob } from './scraper.interface';

// ── Greenhouse public API response shapes ─────────────────────────────────────

interface GreenhouseJob {
  id: number;
  title: string;
  updated_at: string;
  location: { name: string } | null;
  content: string | null;
  absolute_url: string;
  departments: { name: string }[];
  employment_type?: string | null;
}

interface GreenhouseApiResponse {
  jobs: GreenhouseJob[];
}

// ── Helpers ───────────────────────────────────────────────────────────────────

function stripHtml(html: string): string {
  return html
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

function matchesCriteria(job: GreenhouseJob, criteria: ScraperCriteria): boolean {
  const titleLower = job.title.toLowerCase();
  const roleLower = criteria.role.toLowerCase();

  // Title must loosely match role (at least one word in common).
  const roleWords = roleLower.split(/\s+/).filter((w) => w.length > 2);
  const titleMatch = roleWords.some((word) => titleLower.includes(word));
  if (!titleMatch) return false;

  // If skills provided, at least one must appear in title or description.
  if (criteria.skills.length > 0) {
    const haystack = (job.title + ' ' + (job.content ?? '')).toLowerCase();
    const anySkill = criteria.skills.some((s) => haystack.includes(s.toLowerCase()));
    if (!anySkill) return false;
  }

  return true;
}

// ── Greenhouse scraper ────────────────────────────────────────────────────────

/**
 * Fetches job listings from the public Greenhouse Jobs API.
 *
 * API reference: https://developers.greenhouse.io/job-board.html
 * Endpoint: GET https://api.greenhouse.io/v1/boards/{board_token}/jobs?content=true
 *
 * No API key required for public boards. No Playwright needed for this source.
 * For sources that do not have a public API, a Playwright-based adapter would
 * extend a PlaywrightScraperBase class instead (planned for phase 2+).
 */
@Injectable()
export class GreenhouseScraper implements ScraperAdapter {
  private readonly logger = new Logger(GreenhouseScraper.name);

  async scrape(criteria: ScraperCriteria, boardTokens: string[]): Promise<RawScrapedJob[]> {
    if (!boardTokens.length) {
      this.logger.warn('No board_tokens provided for Greenhouse — nothing to scrape');
      return [];
    }

    const results: RawScrapedJob[] = [];

    for (const token of boardTokens) {
      if (results.length >= criteria.result_limit) break;
      try {
        const board = await this.fetchBoard(token);
        const matched = board.jobs
          .filter((j) => matchesCriteria(j, criteria))
          .slice(0, criteria.result_limit - results.length);

        for (const job of matched) {
          results.push({
            title: job.title,
            company_name: token,
            location: job.location?.name ?? null,
            description: job.content ? stripHtml(job.content) : job.title,
            source_url: job.absolute_url,
            employment_type: job.employment_type ?? null,
            external_id: String(job.id),
          });
        }

        this.logger.log(
          `Greenhouse [${token}]: fetched ${board.jobs.length} total, matched ${matched.length}`,
        );
      } catch (err) {
        this.logger.error(
          `Greenhouse [${token}] fetch failed: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
    }

    return results;
  }

  private async fetchBoard(token: string): Promise<GreenhouseApiResponse> {
    const url = `https://api.greenhouse.io/v1/boards/${encodeURIComponent(token)}/jobs?content=true`;
    const res = await fetch(url, {
      headers: { 'User-Agent': 'HireReach-Scraper/1.0' },
      signal: AbortSignal.timeout(20_000),
    });

    if (!res.ok) {
      throw new Error(`Greenhouse API ${token} returned ${res.status}`);
    }

    return res.json() as Promise<GreenhouseApiResponse>;
  }
}
