import * as fs from 'fs';
import * as path from 'path';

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
  /** Stop enriching after this wall time so the run does not stay "processing" for hours. */
  private static readonly SCRAPE_WALL_MS = 12 * 60 * 1000;
  private static readonly PER_JOB_DESC_MS = 55_000;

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

    const storageState = this.resolveIndeedStorageState();
    const browser = await this.launchIndeedBrowser(Boolean(storageState));
    try {
      const india = base.includes('in.indeed');
      const ctx = await this.newContext(
        browser,
        india
          ? {
              locale: 'en-IN',
              timezoneId: 'Asia/Kolkata',
              acceptLanguage: 'en-IN,en;q=0.9',
              storageState,
              skipFingerprintPatches: Boolean(storageState),
            }
          : { storageState, skipFingerprintPatches: Boolean(storageState) },
      );
      const page = await this.newPage(ctx);

      const cfWaitMs = storageState ? 25_000 : 45_000;
      if (!storageState) {
        this.logger.log('Indeed: warming up homepage for Cloudflare session…');
        await this.gotoPage(page, `${base}/`, {
          timeoutMs: 50_000,
          cloudflareMaxMs: cfWaitMs,
          label: 'Indeed homepage',
        });
        await this.dismissCookieBanner(page);
        await this.randomDelay(1200, 2200);
        if (await this.isCloudflareChallengePage(page)) {
          this.logger.warn(this.indeedCloudflareHelp());
        }
      } else {
        this.logger.log('Indeed: using saved cookies — opening search URL directly');
      }

      await this.gotoPage(page, url, {
        timeoutMs: 50_000,
        cloudflareMaxMs: cfWaitMs,
        label: 'Indeed search',
      });
      await this.dismissCookieBanner(page);

      let cardSel = await this.waitForAnySelector(page, IndeedScraper.CARD_WAIT_SELECTORS, 22_000);

      if (!cardSel && (await this.isCloudflareChallengePage(page))) {
        if (!storageState) {
          this.logger.warn(this.indeedCloudflareHelp());
          return [];
        }
        this.logger.warn('Indeed: Cloudflare on SERP — reload + extra wait');
        try {
          await page.reload({ waitUntil: 'domcontentloaded', timeout: 45_000 });
        } catch {
          /* partial load ok */
        }
        await this.waitForCloudflare(page, 40_000);
        await this.dismissCookieBanner(page);
        await this.randomDelay(1500, 2500);
        cardSel = await this.waitForAnySelector(page, IndeedScraper.CARD_WAIT_SELECTORS, 25_000);
      }

      if (!cardSel) {
        const title = await page.title();
        const urlNow = page.url();
        const cf = await this.isCloudflareChallengePage(page);
        const blocked =
          title.toLowerCase().includes('blocked') || title.toLowerCase().includes('just a moment');
        this.logger.warn(
          cf || blocked
            ? `Indeed: blocked by bot protection (title="${title}"). ${this.indeedCloudflareHelp()}`
            : `Indeed: no job cards (title="${title}", url="${urlNow}" — consent, empty results, or UI change)`,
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
      const scrapeDeadline = Date.now() + IndeedScraper.SCRAPE_WALL_MS;
      const detailPage = await this.newPage(ctx);

      const jobs: RawScrapedJob[] = [];
      try {
        for (let i = 0; i < cards.length; i++) {
          const card = cards[i];
          if (Date.now() > scrapeDeadline) {
            this.logger.warn(
              `Indeed: wall-clock limit (${IndeedScraper.SCRAPE_WALL_MS / 60_000}m) — saving ${jobs.length} enriched + ${cards.length - i} from snippets`,
            );
            for (let j = i; j < cards.length; j++) {
              const c = cards[j];
              jobs.push(this.indeedJobFromCard(c, base));
            }
            break;
          }

          const viewUrl = this.normalizeIndeedViewUrl(card.url, card.id, base);
          let desc = await this.withTimeout(
            this.fetchIndeedDescriptionOnPage(
              detailPage,
              viewUrl,
              IndeedScraper.DESCRIPTION_SELECTORS,
            ),
            IndeedScraper.PER_JOB_DESC_MS,
            '',
          );
          if (desc.length < IndeedScraper.MIN_DESC_CHARS && viewUrl !== card.url) {
            const alt = await this.withTimeout(
              this.fetchIndeedDescriptionOnPage(
                detailPage,
                card.url,
                IndeedScraper.DESCRIPTION_SELECTORS,
              ),
              25_000,
              '',
            );
            if (alt.length > desc.length) desc = alt;
          }
          await this.randomDelay(400, 900);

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
      } finally {
        await detailPage.close().catch(() => undefined);
      }

      this.logger.log(`Indeed: done. ${jobs.length} jobs with descriptions.`);
      return jobs;
    } finally {
      await browser.close();
    }
  }

  private indeedJobFromCard(
    card: { title: string; company: string; location: string; snippet: string; url: string; id: string },
    base: string,
  ): RawScrapedJob {
    const viewUrl = this.normalizeIndeedViewUrl(card.url, card.id, base);
    return {
      title: card.title.slice(0, 500),
      company_name: card.company.slice(0, 500),
      location: card.location || null,
      description:
        card.snippet ||
        `${card.title} at ${card.company}. Visit: ${viewUrl}`,
      source_url: viewUrl,
      employment_type: null,
      external_id: card.id,
    };
  }

  /** Reuse one tab instead of opening a new page per job (faster, fewer hangs). */
  private async fetchIndeedDescriptionOnPage(
    page: import('playwright').Page,
    url: string,
    selectors: string[],
  ): Promise<string> {
    const minChars = IndeedScraper.MIN_DESC_CHARS;
    try {
      await this.gotoJobDetailPage(page, url, { timeoutMs: 24_000, label: 'Indeed detail' });
      await this.dismissCookieBanner(page);
      try {
        await page.evaluate(() => window.scrollTo(0, 400));
      } catch (err) {
        if (!this.isDestroyedContextError(err)) throw err;
      }

      const extractFn = ({ sels, min }: { sels: string[]; min: number }) => {
        for (const sel of sels) {
          for (const el of Array.from(document.querySelectorAll(sel))) {
            const text = (el as HTMLElement).innerText?.replace(/\s+/g, ' ').trim() ?? '';
            if (text.length >= min) return text;
          }
        }
        return '';
      };

      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          const text = await page.evaluate(extractFn, { sels: selectors, min: minChars });
          if (text.length >= minChars) return text.slice(0, 500_000);
          break;
        } catch (err) {
          if (attempt < 1 && this.isDestroyedContextError(err)) {
            await this.delay(300);
            continue;
          }
        }
      }
    } catch (err) {
      this.logger.debug(
        `Indeed detail failed for ${url}: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
    return '';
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

  private async launchIndeedBrowser(withSavedCookies: boolean): Promise<import('playwright').Browser> {
    const headless = this.configService.get<string>('SCRAPER_HEADLESS', 'true') !== 'false';
    const channel = this.configService.get<string>('SCRAPER_CHROME_CHANNEL', 'chrome')?.trim();

    if (withSavedCookies) {
      const { chromium } = await import('playwright');
      const args = ['--disable-blink-features=AutomationControlled'];
      const launchBase = { headless, args };
      if (channel) {
        try {
          return await chromium.launch({ ...launchBase, channel });
        } catch (err) {
          this.logger.warn(
            `Indeed: Chrome channel "${channel}" unavailable (${err instanceof Error ? err.message : String(err)}). Install Google Chrome on the server or run: npx playwright install chrome`,
          );
        }
      }
      return await chromium.launch(launchBase);
    }

    return this.launchChromium({ headless, channel });
  }

  private resolveIndeedStorageState(): string | undefined {
    const raw = this.configService.get<string>('INDEED_STORAGE_STATE_PATH')?.trim();
    if (!raw) return undefined;
    const resolved = path.isAbsolute(raw) ? raw : path.join(process.cwd(), raw);
    if (!fs.existsSync(resolved)) {
      this.logger.warn(`INDEED_STORAGE_STATE_PATH not found: ${resolved}`);
      return undefined;
    }
    this.logger.log(`Indeed: loading cookies from ${resolved}`);
    return resolved;
  }

  private indeedCloudflareHelp(): string {
    return (
      'Re-run node scripts/save-indeed-storage-state.mjs on the SAME machine as the scraper (or re-copy the file), pass Cloudflare on a job search, then save. ' +
      'Server: install Google Chrome (apt) and set SCRAPER_CHROME_CHANNEL=chrome — bundled Chromium cannot reuse cf_clearance cookies.'
    );
  }
}