import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { ScraperAdapter, ScraperCriteria, RawScrapedJob } from './scraper.interface';
import { PlaywrightScraperBase } from './playwright-base.scraper';

/**
 * Scrapes Indeed.com job search results using Playwright.
 * Collects cards from the search page, then visits each detail URL to get the
 * full job description from #jobDescriptionText.
 */
@Injectable()
export class IndeedScraper extends PlaywrightScraperBase implements ScraperAdapter {
  private static readonly DESCRIPTION_SELECTORS = [
    '#jobDescriptionText',
    '.jobsearch-jobDescriptionText',
    '[class*="jobDescriptionContent"]',
  ];

  constructor(private readonly configService: ConfigService) {
    super('IndeedScraper');
  }

  async scrape(criteria: ScraperCriteria, _boardTokens: string[]): Promise<RawScrapedJob[]> {
    const url = this.buildUrl(criteria);
    this.logger.log(`Indeed → ${url}`);

    const browser = await this.launchBrowser();
    try {
      const ctx = await this.newContext(browser);
      const page = await this.newPage(ctx);

      await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30_000 });

      try {
        await page.waitForSelector(
          'div.job_seen_beacon, div[data-jk], td.resultContent',
          { timeout: 15_000 },
        );
      } catch {
        this.logger.warn('Indeed: no job cards found (blocked or no results)');
        return [];
      }

      await this.randomDelay(1500, 2500);

      const cards = await page.evaluate((limit: number) => {
        const results: Array<{
          title: string; company: string; location: string;
          snippet: string; url: string; id: string;
        }> = [];

        for (const card of Array.from(
          document.querySelectorAll('div.job_seen_beacon, div[data-jk]'),
        ).slice(0, limit)) {
          const jk = card.getAttribute('data-jk') ?? '';
          const titleEl = card.querySelector('h2.jobTitle a, h2.jobTitle span[title]');
          const title = titleEl?.getAttribute('title') ?? titleEl?.textContent?.trim() ?? '';
          const company =
            card.querySelector('span.companyName, [data-testid="company-name"]')?.textContent?.trim() ?? '';
          const location =
            card.querySelector('div.companyLocation, [data-testid="text-location"]')?.textContent?.trim() ?? '';
          const snippet =
            card.querySelector('.job-snippet, ul.jobCardShelfItem')?.textContent?.trim() ?? '';
          const linkEl = card.querySelector('h2.jobTitle a') as HTMLAnchorElement | null;
          const href = linkEl?.href ?? (jk ? `https://www.indeed.com/viewjob?jk=${jk}` : '');

          if (title && company && href) {
            results.push({ title, company, location, snippet, url: href, id: jk || href });
          }
        }
        return results;
      }, criteria.result_limit);

      this.logger.log(`Indeed: ${cards.length} cards — fetching descriptions`);

      const jobs: RawScrapedJob[] = [];
      for (const card of cards) {
        const desc = await this.fetchPageDescription(
          ctx,
          card.url,
          IndeedScraper.DESCRIPTION_SELECTORS,
        );
        await this.randomDelay(800, 1500);

        jobs.push({
          title: card.title.slice(0, 500),
          company_name: card.company.slice(0, 500),
          location: card.location || null,
          description: desc || card.snippet || `${card.title} at ${card.company}. Visit: ${card.url}`,
          source_url: card.url,
          employment_type: null,
          external_id: card.id,
        });
      }

      this.logger.log(`Indeed: done. ${jobs.length} jobs with descriptions.`);
      return jobs;
    } finally {
      await browser.close();
    }
  }

  private buildUrl(c: ScraperCriteria): string {
    const p = new URLSearchParams();
    const q = c.experience_min_years
      ? `${c.role} ${c.experience_min_years}+ years`
      : c.role;
    p.set('q', q);
    if (c.location) p.set('l', c.location);
    if (c.work_mode === 'remote') p.set('sc', '0kf:attr(DSQF7);');
    const fromage = this.fromageParam(c.date_posted);
    if (fromage) p.set('fromage', fromage);
    return `https://www.indeed.com/jobs?${p}`;
  }

  /** Indeed fromage (days since posting) */
  private fromageParam(dp: string | null): string {
    if (!dp) return '';
    const map: Record<string, string> = {
      '24h': '1',
      '3d':  '3',
      '7d':  '7',
      '30d': '14',   // Indeed max is 14
    };
    return map[dp] ?? '';
  }
}
