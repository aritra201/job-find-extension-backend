import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { ScraperAdapter, ScraperCriteria, RawScrapedJob } from './scraper.interface';
import { PlaywrightScraperBase } from './playwright-base.scraper';

/**
 * Scrapes Indeed job search (regional host, e.g. in.indeed.com for India).
 */
@Injectable()
export class IndeedScraper extends PlaywrightScraperBase implements ScraperAdapter {
  private static readonly DESCRIPTION_SELECTORS = [
    '#jobDescriptionText',
    '.jobsearch-jobDescriptionText',
    '[id*="jobDescriptionText"]',
    '[class*="jobDescriptionContent"]',
    '#job-description',
    '.jobsearch-JobComponent-description',
  ];

  private static readonly MIN_DESC_CHARS = 200;

  private static readonly CARD_WAIT_SELECTORS = [
    'div.job_seen_beacon',
    'a[data-jk]',
    'div[data-testid="job-card"]',
    '.jobsearch-ResultsList li',
    'td.resultContent',
  ];

  constructor(private readonly configService: ConfigService) {
    super('IndeedScraper');
  }

  async scrape(criteria: ScraperCriteria, _boardTokens: string[]): Promise<RawScrapedJob[]> {
    const base = this.indeedSiteBase(criteria);
    const url = this.buildUrl(criteria, base);
    this.logger.log(`Indeed → ${url}`);

    const browser = await this.launchBrowser();
    try {
      const india = base.includes('in.indeed');
      const ctx = await this.newContext(browser, india
        ? {
            locale: 'en-IN',
            timezoneId: 'Asia/Kolkata',
            acceptLanguage: 'en-IN,en;q=0.9',
          }
        : {});
      const page = await this.newPage(ctx);

      await this.gotoPage(page, url, { timeoutMs: 40_000, label: 'Indeed search' });
      await this.dismissCookieBanner(page);

      const cardSel = await this.waitForAnySelector(page, IndeedScraper.CARD_WAIT_SELECTORS, 18_000);
      if (!cardSel) {
        const title = await page.title();
        const urlNow = page.url();
        this.logger.warn(
          `Indeed: no job cards (title="${title}", url="${urlNow}" — blocked, consent, or no results)`,
        );
        return [];
      }

      await this.randomDelay(1200, 2200);

      const viewBase = `${base}/viewjob`;
      const cards = await page.evaluate(
        ({ limit, viewJobBase }: { limit: number; viewJobBase: string }) => {
          const seen = new Set<string>();
          const results: Array<{
            title: string;
            company: string;
            location: string;
            snippet: string;
            url: string;
            id: string;
          }> = [];

          const nodes = Array.from(
            document.querySelectorAll(
              '[data-jk], div.job_seen_beacon, div[data-testid="job-card"], td.resultContent',
            ),
          );

          for (const node of nodes) {
            if (results.length >= limit) break;
            const el = node as HTMLElement;
            const jk =
              el.getAttribute('data-jk') ??
              el.querySelector('[data-jk]')?.getAttribute('data-jk') ??
              '';
            if (!jk || seen.has(jk)) continue;
            seen.add(jk);

            const root =
              el.closest('div.job_seen_beacon') ??
              el.closest('td.resultContent') ??
              el.closest('div[data-testid="job-card"]') ??
              el;

            const titleEl = root.querySelector(
              'h2.jobTitle a, h2.jobTitle span[title], a[data-jk] span[title], [data-testid="job-title"]',
            );
            const title =
              titleEl?.getAttribute('title')?.trim() ??
              titleEl?.textContent?.trim() ??
              root.querySelector('h2')?.textContent?.trim() ??
              '';

            const company =
              root.querySelector('span.companyName, [data-testid="company-name"], [data-testid="text-company"]')
                ?.textContent?.trim() ?? '';

            const location =
              root.querySelector(
                'div.companyLocation, [data-testid="text-location"], [data-testid="job-location"]',
              )?.textContent?.trim() ?? '';

            const snippet =
              root.querySelector('.job-snippet, ul.jobCardShelfItem, [data-testid="job-snippet"]')
                ?.textContent?.trim() ?? '';

            const linkEl = root.querySelector('h2.jobTitle a, a[data-jk]') as HTMLAnchorElement | null;
            const href =
              linkEl?.href?.startsWith('http')
                ? linkEl.href
                : `${viewJobBase}?jk=${jk}`;

            if (title && href) {
              results.push({
                title,
                company: company || 'Unknown',
                location,
                snippet,
                url: href,
                id: jk,
              });
            }
          }
          return results;
        },
        { limit: criteria.result_limit, viewJobBase: viewBase },
      );

      if (!cards.length) {
        this.logger.warn('Indeed: cards matched selector but parsing yielded 0 jobs');
        return [];
      }

      this.logger.log(`Indeed: ${cards.length} cards — fetching descriptions`);

      const jobs: RawScrapedJob[] = [];
      for (const card of cards) {
        const viewUrl = this.normalizeIndeedViewUrl(card.url, card.id, base);
        let desc = await this.fetchPageDescription(
          ctx,
          viewUrl,
          IndeedScraper.DESCRIPTION_SELECTORS,
          28_000,
          IndeedScraper.MIN_DESC_CHARS,
        );
        if (desc.length < IndeedScraper.MIN_DESC_CHARS && viewUrl !== card.url) {
          const alt = await this.fetchPageDescription(
            ctx,
            card.url,
            IndeedScraper.DESCRIPTION_SELECTORS,
            28_000,
            IndeedScraper.MIN_DESC_CHARS,
          );
          if (alt.length > desc.length) desc = alt;
        }
        await this.randomDelay(700, 1400);

        jobs.push({
          title: card.title.slice(0, 500),
          company_name: card.company.slice(0, 500),
          location: card.location || null,
          description:
            desc || card.snippet || `${card.title} at ${card.company}. Visit: ${card.url}`,
          source_url: viewUrl,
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

  private async waitForAnySelector(page: import('playwright').Page, selectors: string[], timeoutMs: number): Promise<string | null> {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      for (const sel of selectors) {
        try {
          const count = await page.locator(sel).count();
          if (count > 0) return sel;
        } catch {
          /* try next */
        }
      }
      await this.delay(400);
    }
    return null;
  }

  /** Regional Indeed host from country (India → in.indeed.com). */
  private indeedSiteBase(c: ScraperCriteria): string {
    const country = (c.country ?? '').trim().toLowerCase();
    if (country === 'india') return 'https://in.indeed.com';
    if (country === 'united states' || country === 'usa' || country === 'us') {
      return 'https://www.indeed.com';
    }
    if (country === 'united kingdom' || country === 'uk' || country === 'great britain') {
      return 'https://uk.indeed.com';
    }
    if (country === 'canada') return 'https://ca.indeed.com';
    if (country === 'australia') return 'https://au.indeed.com';
    // Default India when country omitted (matches typical Naukri/India searches)
    if (!country) return 'https://in.indeed.com';
    return 'https://www.indeed.com';
  }

  private buildUrl(c: ScraperCriteria, base: string): string {
    const p = new URLSearchParams();
    p.set('q', c.role.trim());
    const loc = [c.location, c.country === 'India' ? null : c.country].filter(Boolean).join(', ');
    if (loc) p.set('l', loc);
    else if ((c.country ?? '').toLowerCase() === 'india') p.set('l', 'India');

    if (c.work_mode === 'remote') p.set('sc', '0kf:attr(DSQF7);');
    const fromage = this.fromageParam(c.date_posted);
    if (fromage) p.set('fromage', fromage);
    return `${base}/jobs?${p}`;
  }

  private normalizeIndeedViewUrl(href: string, jk: string, base: string): string {
    if (jk) {
      const params = new URLSearchParams({ jk, from: 'serp', vjs: '3' });
      return `${base}/viewjob?${params.toString()}`;
    }
    if (href.startsWith('http')) return href;
    return `${base}${href.startsWith('/') ? '' : '/'}${href}`;
  }

  private fromageParam(dp: string | null): string {
    if (!dp) return '';
    const map: Record<string, string> = {
      '24h': '1',
      '3d': '3',
      '7d': '7',
      '30d': '14',
    };
    return map[dp] ?? '';
  }
}