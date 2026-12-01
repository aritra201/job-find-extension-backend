import { Injectable } from '@nestjs/common';
import type { ScraperAdapter, ScraperCriteria, RawScrapedJob } from './scraper.interface';
import { normalizeJobSourceUrl } from 'src/common/helpers/normalize-job-source-url.helper';
import { PlaywrightScraperBase } from './playwright-base.scraper';

type LinkedInJobCard = {
  title: string;
  company: string;
  location: string;
  url: string;
  id: string;
};

/**
 * LinkedIn job search — listings via the public guest API (no login; headless /jobs/search
 * hits authwall). Filter query params match logged-in search (f_TPR, f_E, f_WT, f_JT); paginate
 * with `start=` (25 per page). Descriptions from guest jobPosting HTML when possible.
 */
@Injectable()
export class LinkedInScraper extends PlaywrightScraperBase implements ScraperAdapter {
  private static readonly PAGE_SIZE = 25;

  private static readonly DESCRIPTION_SELECTORS = [
    '.show-more-less-html__markup',
    '.jobs-description__content',
    'article.jobs-description__container',
    'article.job-description',
    '.description__text',
    '#job-details',
    '[class*="jobs-box__html-content"]',
  ];

  constructor() {
    super('LinkedInScraper');
  }

  async scrape(criteria: ScraperCriteria, _boardTokens: string[]): Promise<RawScrapedJob[]> {
    const limit = Math.min(100, Math.max(1, criteria.result_limit));
    const maxPages = Math.ceil(limit / LinkedInScraper.PAGE_SIZE) + 1;

    const browser = await this.launchBrowser();
    try {
      const ctx = await this.newContext(browser);
      const page = await this.newPage(ctx);
      const seenIds = new Set<string>();
      const cards: LinkedInJobCard[] = [];

      for (let pageNum = 0; pageNum < maxPages && cards.length < limit; pageNum++) {
        const guestUrl = this.buildGuestListingUrl(criteria, pageNum);
        const humanUrl = this.buildSearchUrl(criteria, pageNum);
        this.logger.log(`LinkedIn → ${humanUrl} (guest API)`);

        const batch = await this.fetchGuestListingBatch(ctx, page, guestUrl, limit - cards.length);
        if (!batch.length) {
          if (pageNum === 0) {
            this.logger.warn(
              'LinkedIn: guest API returned no job cards (empty search or rate limit)',
            );
          }
          break;
        }

        for (const row of batch) {
          if (seenIds.has(row.id)) continue;
          seenIds.add(row.id);
          cards.push(row);
          if (cards.length >= limit) break;
        }

        await this.randomDelay(400, 900);
      }

      if (!cards.length) {
        return [];
      }

      this.logger.log(`LinkedIn: ${cards.length} cards — fetching descriptions`);

      const jobs: RawScrapedJob[] = [];
      for (const card of cards) {
        const canonicalUrl =
          normalizeJobSourceUrl(card.url, 'linkedin') ??
          card.url.split('?')[0]?.split('#')[0] ??
          card.url;
        const jobIdMatch = canonicalUrl.match(/\/jobs\/view\/(\d{5,})$/);
        const externalId = jobIdMatch?.[1] ?? card.id;

        let desc = await this.fetchGuestJobDescription(ctx, page, externalId);
        if (desc.length < 120) {
          desc = await this.fetchPageDescription(
            ctx,
            canonicalUrl,
            LinkedInScraper.DESCRIPTION_SELECTORS,
            26_000,
            120,
          );
        }
        await this.randomDelay(300, 700);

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

  private static readonly GuestListingBase =
    'https://www.linkedin.com/jobs-guest/jobs/api/seeMoreJobPostings/search';

  private static readonly GuestJobPostingBase =
    'https://www.linkedin.com/jobs-guest/jobs/api/jobPosting';

  private buildSearchParams(c: ScraperCriteria, pageNum: number): URLSearchParams {
    const p = new URLSearchParams();
    p.set('keywords', this.searchKeywords(c));

    const locationParts = [c.location, c.country].filter(Boolean);
    if (locationParts.length) {
      p.set('location', locationParts.join(', '));
    }

    if (c.work_mode === 'remote') p.set('f_WT', '2');
    else if (c.work_mode === 'onsite') p.set('f_WT', '1');
    else if (c.work_mode === 'hybrid') p.set('f_WT', '3');

    const levels = this.expLevels(c.experience_min_years, c.experience_max_years);
    if (levels) p.set('f_E', levels);

    const jt = this.jobTypeParam(c.employment_type);
    if (jt) p.set('f_JT', jt);

    const tpr = this.tprParam(c.date_posted);
    if (tpr) {
      p.set('f_TPR', tpr);
      p.set('sortBy', 'DD');
    }

    p.set('start', String(pageNum * LinkedInScraper.PAGE_SIZE));
    return p;
  }

  /** Logged-in URL shape (for logs); scraping uses guest API instead. */
  private buildSearchUrl(c: ScraperCriteria, pageNum: number): string {
    const p = this.buildSearchParams(c, pageNum);
    p.set('origin', 'JOB_SEARCH_PAGE_JOB_FILTER');
    return `https://www.linkedin.com/jobs/search/?${p.toString()}`;
  }

  private buildGuestListingUrl(c: ScraperCriteria, pageNum: number): string {
    return `${LinkedInScraper.GuestListingBase}?${this.buildSearchParams(c, pageNum).toString()}`;
  }

  private async fetchGuestListingBatch(
    ctx: import('playwright').BrowserContext,
    page: import('playwright').Page,
    apiUrl: string,
    remaining: number,
  ): Promise<LinkedInJobCard[]> {
    if (remaining <= 0) return [];

    const res = await ctx.request.get(apiUrl, {
      headers: {
        Accept: 'text/html,application/xhtml+xml',
        'Sec-Fetch-Dest': 'document',
        'Sec-Fetch-Mode': 'navigate',
        Referer: 'https://www.linkedin.com/jobs/',
      },
      timeout: 30_000,
    });

    if (!res.ok()) {
      this.logger.warn(`LinkedIn guest listing HTTP ${res.status()} — ${apiUrl.slice(0, 120)}`);
      return [];
    }

    const html = await res.text();
    if (!html.includes('/jobs/view/') && !html.includes('base-search-card')) {
      return [];
    }

    return this.parseJobCardsFromHtml(page, html, remaining);
  }

  private async fetchGuestJobDescription(
    ctx: import('playwright').BrowserContext,
    page: import('playwright').Page,
    jobId: string,
  ): Promise<string> {
    const url = `${LinkedInScraper.GuestJobPostingBase}/${jobId}`;
    try {
      const res = await ctx.request.get(url, {
        headers: { Referer: 'https://www.linkedin.com/jobs/' },
        timeout: 22_000,
      });
      if (!res.ok()) return '';
      const html = await res.text();
      return this.extractDescriptionFromHtml(page, html, 120);
    } catch (err) {
      this.logger.debug(
        `LinkedIn guest detail failed for ${jobId}: ${err instanceof Error ? err.message : String(err)}`,
      );
      return '';
    }
  }

  private async parseJobCardsFromHtml(
    page: import('playwright').Page,
    html: string,
    remaining: number,
  ): Promise<LinkedInJobCard[]> {
    const doc = `<!DOCTYPE html><html><body><div id="guest-jobs">${html}</div></body></html>`;
    try {
      await page.setContent(doc, { waitUntil: 'domcontentloaded', timeout: 15_000 });
    } catch {
      return [];
    }

    return page.evaluate(({ max }: { max: number }) => {
      const seen = new Set<string>();
      const out: Array<{
        title: string;
        company: string;
        location: string;
        url: string;
        id: string;
      }> = [];

      const pushFromAnchor = (a: HTMLAnchorElement) => {
        const href = a.href?.trim() ?? '';
        if (!href || !href.includes('/jobs/view/')) return;
        const id = href.match(/(\d{8,})/)?.[1] ?? '';
        if (!id || seen.has(id)) return;
        const root =
          a.closest('li') ??
          a.closest('.job-search-card') ??
          a.closest('[data-entity-urn]') ??
          a.parentElement;

        const title =
          root?.querySelector('h3.base-search-card__title, h3')?.textContent?.trim() ??
          a.getAttribute('aria-label')?.trim() ??
          '';
        const company =
          root?.querySelector('h4.base-search-card__subtitle, h4')?.textContent?.trim() ?? '';
        const location =
          root?.querySelector('span.job-search-card__location, [class*="location"]')?.textContent?.trim() ??
          '';

        if (!title) return;
        seen.add(id);
        out.push({
          title,
          company: company || 'Unknown',
          location,
          url: href,
          id,
        });
      };

      for (const a of Array.from(document.querySelectorAll('a[href*="/jobs/view/"]'))) {
        if (out.length >= max) break;
        pushFromAnchor(a as HTMLAnchorElement);
      }

      return out;
    }, { max: remaining });
  }

  private async extractDescriptionFromHtml(
    page: import('playwright').Page,
    html: string,
    minChars: number,
  ): Promise<string> {
    const doc = `<!DOCTYPE html><html><body>${html}</body></html>`;
    try {
      await page.setContent(doc, { waitUntil: 'domcontentloaded', timeout: 15_000 });
    } catch {
      return '';
    }

    const selectors = LinkedInScraper.DESCRIPTION_SELECTORS;
    return page.evaluate(
      ({ sels, min }: { sels: string[]; min: number }) => {
        for (const sel of sels) {
          for (const el of Array.from(document.querySelectorAll(sel))) {
            const text = (el as HTMLElement).innerText?.replace(/\s+/g, ' ').trim() ?? '';
            if (text.length >= min) return text.slice(0, 500_000);
          }
        }
        return '';
      },
      { sels: selectors, min: minChars },
    );
  }

  /** Role + optional skill chips (same spirit as LinkedIn suggested keywords). */
  private searchKeywords(c: ScraperCriteria): string {
    const role = c.role.trim();
    const skills = (c.skills ?? [])
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 5);
    if (!skills.length) return role;
    return [role, ...skills].join(' ');
  }

  private jobTypeParam(employmentType: string | null): string {
    if (!employmentType) return '';
    const map: Record<string, string> = {
      'full-time': 'F',
      'part-time': 'P',
      contract: 'C',
      temporary: 'T',
      internship: 'I',
      volunteer: 'V',
    };
    return map[employmentType.trim().toLowerCase()] ?? '';
  }

  private tprParam(dp: string | null): string {
    if (!dp) return '';
    const map: Record<string, string> = {
      '24h': 'r86400',
      '3d': 'r259200',
      '7d': 'r604800',
      '30d': 'r2592000',
    };
    return map[dp] ?? '';
  }

  /**
   * LinkedIn f_E: 1 internship, 2 entry, 3 associate, 4 mid-senior, 5 director, 6 executive.
   */
  private expLevels(min?: number | null, max?: number | null): string {
    if (min == null && max == null) return '';
    const lo = min ?? 0;
    const hi = max ?? Math.max(lo + 2, lo);
    const out = new Set<string>();
    if (lo <= 1 && hi >= 0) out.add('2');
    if (lo <= 3 && hi >= 1) out.add('3');
    if (lo <= 7 && hi >= 2) out.add('4');
    if (lo <= 12 && hi >= 5) out.add('5');
    if (hi >= 10) out.add('6');
    return Array.from(out).sort().join(',');
  }

}