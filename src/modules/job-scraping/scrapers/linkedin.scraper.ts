import { Injectable } from '@nestjs/common';
import type { ScraperAdapter, ScraperCriteria, RawScrapedJob } from './scraper.interface';
import { normalizeJobSourceUrl } from 'src/common/helpers/normalize-job-source-url.helper';
import { PlaywrightScraperBase } from './playwright-base.scraper';

/**
 * Scrapes LinkedIn public job search (no login required — 25 cards/page).
 * After collecting the card list, visits each job detail page to grab the
 * full description text.
 */
@Injectable()
export class LinkedInScraper extends PlaywrightScraperBase implements ScraperAdapter {
  private static readonly DESCRIPTION_SELECTORS = [
    '.show-more-less-html__markup',
    'article.job-description',
    '.description__text',
    '#job-details',
  ];

  constructor() {
    super('LinkedInScraper');
  }

  async scrape(criteria: ScraperCriteria, _boardTokens: string[]): Promise<RawScrapedJob[]> {
    const url = this.buildUrl(criteria);
    this.logger.log(`LinkedIn → ${url}`);

    const browser = await this.launchBrowser();
    try {
      const ctx = await this.newContext(browser);
      const page = await this.newPage(ctx);

      await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30_000 });

      try {
        await page.waitForSelector('ul.jobs-search__results-list li', { timeout: 15_000 });
      } catch {
        this.logger.warn('LinkedIn: no job cards found (blocked or no results)');
        return [];
      }

      await this.randomDelay(1500, 2500);

      // Collect card metadata from search results page
      const cards = await page.evaluate((limit: number) => {
        const results: Array<{
          title: string; company: string; location: string; url: string; id: string;
        }> = [];

        for (const card of Array.from(
          document.querySelectorAll('ul.jobs-search__results-list li'),
        ).slice(0, limit)) {
          const a = card.querySelector('a.base-card__full-link') as HTMLAnchorElement | null;
          const title = card.querySelector('h3.base-search-card__title')?.textContent?.trim() ?? '';
          const company = card.querySelector('h4.base-search-card__subtitle')?.textContent?.trim() ?? '';
          const location = card.querySelector('span.job-search-card__location')?.textContent?.trim() ?? '';
          const href = a?.href ?? '';
          const idMatch = href.match(/\/view\/(\d+)/) ?? href.match(/(\d{7,})/);
          if (title && company && href) {
            results.push({ title, company, location, url: href, id: idMatch?.[1] ?? href });
          }
        }
        return results;
      }, criteria.result_limit);

      this.logger.log(`LinkedIn: ${cards.length} cards found — fetching descriptions`);

      const jobs: RawScrapedJob[] = [];
      for (const card of cards) {
        const canonicalUrl =
          normalizeJobSourceUrl(card.url, 'linkedin') ??
          card.url.split('?')[0]?.split('#')[0] ??
          card.url;
        const jobIdMatch = canonicalUrl.match(/\/jobs\/view\/(\d{5,})$/);
        const externalId = jobIdMatch?.[1] ?? card.id;

        const desc = await this.fetchPageDescription(
          ctx,
          card.url,
          LinkedInScraper.DESCRIPTION_SELECTORS,
        );
        await this.randomDelay(800, 1500);

        jobs.push({
          title: card.title.slice(0, 500),
          company_name: card.company.slice(0, 500),
          location: card.location || null,
          description: desc || `${card.title} at ${card.company}. Visit: ${canonicalUrl}`,
          source_url: canonicalUrl,
          employment_type: null,
          external_id: externalId,
        });
      }

      this.logger.log(`LinkedIn: done. ${jobs.length} jobs with descriptions.`);
      return jobs;
    } finally {
      await browser.close();
    }
  }

  private buildUrl(c: ScraperCriteria): string {
    const p = new URLSearchParams();
    p.set('keywords', c.role);

    // Build location string: "City, Country" or just country or city
    const locationParts = [c.location, c.country].filter(Boolean);
    if (locationParts.length) p.set('location', locationParts.join(', '));

    if (c.work_mode === 'remote')  p.set('f_WT', '2');
    else if (c.work_mode === 'onsite')  p.set('f_WT', '1');
    else if (c.work_mode === 'hybrid')  p.set('f_WT', '3');
    const levels = this.expLevels(c.experience_min_years, c.experience_max_years);
    if (levels) p.set('f_E', levels);
    const tpr = this.tprParam(c.date_posted);
    if (tpr) p.set('f_TPR', tpr);
    p.set('position', '1');
    p.set('pageNum', '0');
    return `https://www.linkedin.com/jobs/search/?${p}`;
  }

  /** LinkedIn f_TPR (time-posted-range) values */
  private tprParam(dp: string | null): string {
    if (!dp) return '';
    const map: Record<string, string> = {
      '24h': 'r86400',
      '3d':  'r259200',
      '7d':  'r604800',
      '30d': 'r2592000',
    };
    return map[dp] ?? '';
  }

  private expLevels(min?: number | null, max?: number | null): string {
    if (!min && !max) return '';
    const lo = min ?? 0;
    const hi = max ?? lo + 3;
    const out: string[] = [];
    if (lo <= 1) out.push('2');
    if (lo <= 3 && hi >= 1) out.push('3');
    if (lo <= 6 && hi >= 3) out.push('4');
    if (hi > 6) out.push('5');
    return out.join(',');
  }
}
