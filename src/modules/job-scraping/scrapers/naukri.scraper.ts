import { Injectable } from '@nestjs/common';
import type { BrowserContext, Page } from 'playwright';
import type { ScraperAdapter, ScraperCriteria, RawScrapedJob } from './scraper.interface';
import { resolveNaukriCityTypeGid } from 'src/common/helpers/naukri-city-type-gid.helper';
import { PlaywrightScraperBase } from './playwright-base.scraper';

/* ──────────────────────────────────────────────────────────────────────────
 * Naukri scraper — Cloudflare bypass strategy
 *
 * Naukri protects both its website and internal API with Cloudflare WAF.
 * A cold HTTP request (even with proper headers) returns HTTP 406 / "Access Denied".
 *
 * Fix: open a real Chromium window, visit the homepage first so Cloudflare
 * issues a valid session cookie, THEN call the internal JSON search API
 * from inside the page's JavaScript context (fetch inherits all cookies +
 * correct Origin header automatically).
 *
 * Flow:
 *  1. Launch browser → visit https://www.naukri.com  (passes Cloudflare)
 *  2. page.evaluate → fetch /jobapi/v3/search  (returns full job JSON)
 *  3. If API fails → navigate to search URL and scrape DOM as fallback
 * ──────────────────────────────────────────────────────────────────────── */

interface NaukriApiJob {
  jobId?: string;
  title?: string;
  companyName?: string;
  jdURL?: string;
  jobDescription?: string;
  shortDescription?: string;
  tagsAndSkills?: string;
  placeholders?: Array<{ type: string; label: string }>;
  footerPlaceholderLabel?: string;
}

interface NaukriApiResponse {
  jobDetails?: NaukriApiJob[];
}

@Injectable()
export class NaukriScraper extends PlaywrightScraperBase implements ScraperAdapter {
  private static readonly DESC_SELECTORS = [
    '[class*="dang-inner-html"]',
    '.dang-inner-html',
    '[class*="JDC"] [class*="dang-inner-html"]',
    '[class*="jobDescription"]',
    '#job_description',
    '[class*="jobDescriptionSection"]',
    'section[class*="JDC"]',
  ];

  private static readonly MIN_DESC_CHARS = 250;

  constructor() {
    super('NaukriScraper');
  }

  async scrape(criteria: ScraperCriteria, _boardTokens: string[]): Promise<RawScrapedJob[]> {
    // Naukri only lists jobs in India — skip for other countries
    if (criteria.country && criteria.country.toLowerCase() !== 'india') {
      this.logger.warn(
        `Naukri: skipping — only India jobs available (requested country: ${criteria.country})`,
      );
      return [];
    }

    const browser = await this.launchBrowser();
    try {
      const ctx = await this.newContext(browser, {
        locale: 'en-IN',
        timezoneId: 'Asia/Kolkata',
        acceptLanguage: 'en-IN,en;q=0.9',
      });
      const page = await this.newPage(ctx);
      const searchUrl = this.buildSearchUrl(criteria);
      const jobAge = this.jobAgeParam(criteria.date_posted);
      if (jobAge) {
        this.logger.log(
          `Naukri: date_posted=${criteria.date_posted} → jobAge=${jobAge} (omit date for all-time, like basic search)`,
        );
      }

      // ── Step 1: Session cookies (never use networkidle — analytics never idle) ─
      this.logger.log('Naukri: loading homepage for Cloudflare session…');
      try {
        await this.gotoPage(page, 'https://www.naukri.com', {
          timeoutMs: 55_000,
          label: 'Naukri homepage',
        });
      } catch (err) {
        this.logger.warn(
          `Naukri homepage failed (${err instanceof Error ? err.message : String(err)}) — trying search page`,
        );
        await this.gotoPage(page, searchUrl, { timeoutMs: 40_000, label: 'Naukri search (session)' });
      }

      await this.dismissCookieBanner(page);
      await this.randomDelay(1200, 2000);

      const homeTitle = await page.title();
      if (homeTitle.toLowerCase().includes('access denied')) {
        this.logger.warn(`Naukri: Cloudflare blocked (title="${homeTitle}")`);
        return [];
      }

      // ── Step 2: Open SRP — browser’s own jobapi call (avoids recaptcha on cold fetch) ─
      try {
        let jobs = await this.apiViaSearchPageNavigation(page, searchUrl, criteria);
        if (jobs.length > 0 && jobs.length < criteria.result_limit) {
          const more = await this.apiViaPageEvalPaged(page, criteria, jobs.length);
          jobs = this.mergeNaukriJobs(jobs, more, criteria.result_limit);
        }
        if (jobs.length > 0) {
          this.logger.log(`Naukri API (search page): ${jobs.length} jobs — fetching full descriptions`);
          const enriched = await this.enrichNaukriDescriptions(ctx, page, jobs);
          return enriched;
        }
        this.logger.warn('Naukri search-page API returned 0 results — trying in-page fetch');
      } catch (err) {
        this.logger.warn(
          `Naukri search-page API failed (${err instanceof Error ? err.message : String(err)}) — trying in-page fetch`,
        );
      }

      // ── Step 2b: Direct fetch (may hit recaptcha) ───────────────────────────
      try {
        const jobs = await this.apiViaPageEval(page, criteria);
        if (jobs.length > 0) {
          this.logger.log(`Naukri API (in-page): ${jobs.length} jobs — fetching full descriptions`);
          const enriched = await this.enrichNaukriDescriptions(ctx, page, jobs);
          return enriched;
        }
        this.logger.warn('Naukri API returned 0 results — trying DOM scrape');
      } catch (err) {
        this.logger.warn(
          `Naukri in-page API failed (${err instanceof Error ? err.message : String(err)}) — trying DOM scrape`,
        );
      }

      // ── Step 3: Navigate to search page and scrape DOM ─────────────────────
      this.logger.log(`Naukri DOM → ${searchUrl}`);
      await this.gotoPage(page, searchUrl, { timeoutMs: 40_000, label: 'Naukri search' });
      await this.waitForNaukriSrList(page, this.searchKeyword(criteria), 22_000);
      await page.evaluate(() => window.scrollTo(0, 500));
      await this.delay(1500);
      await page.evaluate(() => window.scrollTo(0, 1000));
      await this.delay(1000);

      const cardSel = await this.findCardSelector(page);
      if (!cardSel) {
        const t = await page.title();
        this.logger.warn(`Naukri DOM: no cards found (page title="${t}")`);
        return [];
      }

      const keywordTokens = this.distinctiveKeywordTokens(criteria);
      const cards = await page.evaluate(
        ({
          sel,
          limit,
          tokens,
        }: {
          sel: string;
          limit: number;
          tokens: string[];
        }) => {
          const generic = new Set(['developer', 'engineer', 'software', 'senior', 'junior', 'lead']);
          const required = tokens.length
            ? tokens.filter((t) => !generic.has(t))
            : [];
          const checkTokens = required.length ? required : tokens;

          const matches = (title: string, snippet: string, href: string) => {
            if (!checkTokens.length) return true;
            const hay = `${title} ${snippet} ${href}`.toLowerCase();
            return checkTokens.some((t) => hay.includes(t));
          };

          const root =
            document.querySelector('#listContainer') ??
            document.querySelector('[class*="job-listing"]') ??
            document.body;
          const nodes = Array.from(root.querySelectorAll(sel));

          const out: Array<{
            title: string;
            company: string;
            location: string;
            snippet: string;
            url: string;
            id: string;
          }> = [];
          for (const card of nodes) {
            if (out.length >= limit) break;
            const a = card.querySelector(
              'a.title, a[class*="title"], .jobTupleHeader a',
            ) as HTMLAnchorElement | null;
            const title = a?.textContent?.trim() ?? '';
            const href = a?.href ?? '';
            const company =
              card.querySelector('a[class*="comp-name"], a.subTitle, a[class*="company"]')?.textContent?.trim() ??
              card.querySelector('[class*="comp-name"]')?.textContent?.trim() ??
              '';
            const location = card.querySelector('[class*="loc"], .locWdth')?.textContent?.trim() ?? '';
            const snippet = card.querySelector('[class*="job-desc"], [class*="jdText"]')?.textContent?.trim() ?? '';
            const idM = href.match(/-(\d{7,})/);
            if (title && company && href && matches(title, snippet, href)) {
              out.push({ title, company, location, snippet, url: href, id: idM?.[1] ?? href });
            }
          }
          return out;
        },
        { sel: cardSel, limit: criteria.result_limit, tokens: keywordTokens },
      );

      this.logger.log(`Naukri DOM: ${cards.length} cards — fetching detail descriptions`);
      const jobs: RawScrapedJob[] = [];
      for (const card of cards) {
        const desc = await this.fetchFullNaukriDescription(ctx, page, card.url, card.id, card.snippet);
        await this.randomDelay(700, 1400);
        jobs.push({
          title:           card.title.slice(0, 500),
          company_name:    card.company.slice(0, 500),
          location:        card.location || null,
          description:     desc || card.snippet || `${card.title} at ${card.company}`,
          source_url:      card.url,
          employment_type: null,
          external_id:     card.id,
        });
      }
      return jobs;
    } finally {
      await browser.close();
    }
  }

  // ── Helpers ───────────────────────────────────────────────────────────────

  /**
   * Call Naukri's internal search API from within the page's JS context.
   * Because the call originates from the Naukri origin (after homepage load),
   * Cloudflare cookies + CORS are satisfied automatically.
   */
  private async apiViaSearchPageNavigation(
    page: Page,
    searchUrl: string,
    criteria: ScraperCriteria,
  ): Promise<RawScrapedJob[]> {
    const responsePromise = page.waitForResponse(
      (res) =>
        res.url().includes('jobapi/v3/search') &&
        res.request().method() === 'GET' &&
        res.status() === 200,
      { timeout: 50_000 },
    );

    this.logger.log(`Naukri search page → ${searchUrl}`);
    await this.gotoPage(page, searchUrl, { timeoutMs: 50_000, label: 'Naukri search (API)' });
    await this.dismissCookieBanner(page);

    const response = await responsePromise;
    const body = await response.text();
    return this.parseNaukriSearchJson(body, criteria);
  }

  private async apiViaPageEval(page: Page, criteria: ScraperCriteria): Promise<RawScrapedJob[]> {
    const params = this.buildApiSearchParams(criteria);
    const apiUrl = `https://www.naukri.com/jobapi/v3/search?${params}`;
    this.logger.log(`Naukri in-page API → ${apiUrl}`);

    const result = await page.evaluate(async (url: string) => {
      try {
        const res = await fetch(url, {
          headers: {
            accept: 'application/json',
            appid: '109',
            systemid: '109',
          },
        });
        return { ok: res.ok, status: res.status, body: await res.text() };
      } catch (e) {
        return { ok: false, status: 0, body: String(e) };
      }
    }, apiUrl);

    if (!result.ok) throw new Error(`HTTP ${result.status}: ${result.body.slice(0, 120)}`);

    return this.parseNaukriSearchJson(result.body, criteria);
  }

  private async apiViaPageEvalPaged(
    page: Page,
    criteria: ScraperCriteria,
    alreadyHave: number,
  ): Promise<RawScrapedJob[]> {
    const need = criteria.result_limit - alreadyHave;
    if (need <= 0) return [];

    const perPage = 20;
    const startPage = Math.floor(alreadyHave / perPage) + 2;
    const maxPage = startPage + Math.ceil(need / perPage) + 1;
    const out: RawScrapedJob[] = [];

    for (let pageNo = startPage; pageNo < maxPage && out.length < need; pageNo++) {
      const params = this.buildApiSearchParams(criteria, pageNo);
      const apiUrl = `https://www.naukri.com/jobapi/v3/search?${params}`;
      this.logger.log(`Naukri in-page API (page ${pageNo}) → ${apiUrl}`);

      const result = await page.evaluate(async (url: string) => {
        try {
          const res = await fetch(url, {
            headers: {
              accept: 'application/json',
              appid: '109',
              systemid: '109',
            },
          });
          return { ok: res.ok, status: res.status, body: await res.text() };
        } catch (e) {
          return { ok: false, status: 0, body: String(e) };
        }
      }, apiUrl);

      if (!result.ok) break;
      const batch = this.parseNaukriSearchJson(result.body, criteria);
      if (!batch.length) break;
      out.push(...batch);
      await this.randomDelay(400, 800);
    }

    return out.slice(0, need);
  }

  private mergeNaukriJobs(
    primary: RawScrapedJob[],
    extra: RawScrapedJob[],
    limit: number,
  ): RawScrapedJob[] {
    const seen = new Set(primary.map((j) => j.external_id));
    const merged = [...primary];
    for (const job of extra) {
      if (merged.length >= limit) break;
      if (seen.has(job.external_id)) continue;
      seen.add(job.external_id);
      merged.push(job);
    }
    return merged;
  }

  private buildApiSearchParams(criteria: ScraperCriteria, pageNo = 1): URLSearchParams {
    const params = new URLSearchParams({
      noOfResults: String(Math.min(criteria.result_limit, 20)),
      urlType: 'search_by_keyword',
      shouldLoadAllFilteredJobs: 'false',
      keyword: this.searchKeyword(criteria),
      pageNo: String(Math.max(1, pageNo)),
    });
    const loc = criteria.location?.trim();
    if (loc) params.set('location', loc);
    this.applyExperienceToApiParams(params, criteria);
    const jobAge = this.jobAgeParam(criteria.date_posted);
    if (jobAge) params.set('jobAge', jobAge);
    if (criteria.work_mode === 'remote') params.set('wfhType', '3');
    else if (criteria.work_mode === 'hybrid') params.set('wfhType', '2');
    else if (criteria.work_mode === 'onsite') params.set('wfhType', '1');
    return params;
  }

  private parseNaukriSearchJson(body: string, criteria: ScraperCriteria): RawScrapedJob[] {
    const data = JSON.parse(body) as NaukriApiResponse;
    const list = data.jobDetails ?? [];

    return list
      .slice(0, criteria.result_limit)
      .map((j) => {
        const location = j.placeholders?.find((p) => p.type === 'location')?.label ?? null;
        const empType = j.placeholders?.find((p) => p.type === 'employment')?.label ?? null;
        const jobUrl = j.jdURL
          ? j.jdURL.startsWith('http')
            ? j.jdURL
            : `https://www.naukri.com${j.jdURL}`
          : '';
        const description =
          j.jobDescription?.trim() ||
          j.shortDescription?.trim() ||
          [j.title, j.companyName, j.tagsAndSkills].filter(Boolean).join(' | ');
        return {
          title: (j.title ?? '').slice(0, 500),
          company_name: (j.companyName ?? '').slice(0, 500),
          location: location || criteria.location || null,
          description: (description ?? '').slice(0, 500_000),
          source_url: jobUrl,
          employment_type: empType,
          external_id: j.jobId ?? jobUrl,
        };
      });
  }

  private async findCardSelector(page: Page): Promise<string | null> {
    const candidates = [
      'article.jobTuple',
      '.cust-job-tuple',
      'div.srp-jobtuple-wrapper',
      'article[class*="tuple"]',
      '[data-job-id]',
      'div[class*="jobtuple"]',
      '.list article',
    ];
    for (const sel of candidates) {
      try {
        await page.waitForSelector(sel, { timeout: 6_000 });
        return sel;
      } catch { /* try next */ }
    }
    return null;
  }

  private buildSearchUrl(c: ScraperCriteria): string {
    const slug = c.role
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9\s-]/g, '')
      .replace(/\s+/g, '-');
    const p = new URLSearchParams();
    p.set('k', this.searchKeyword(c).toLowerCase());
    const exp = this.formatExperienceQuery(c);
    if (exp) p.set('experience', exp);
    if (c.work_mode === 'remote') p.set('wfhType', '3');
    else if (c.work_mode === 'hybrid') p.set('wfhType', '2');
    else if (c.work_mode === 'onsite') p.set('wfhType', '1');
    const age = this.jobAgeParam(c.date_posted);
    if (age) p.set('jobAge', age);
    const cityGid = resolveNaukriCityTypeGid(c.location);
    if (cityGid != null) p.set('cityTypeGid', String(cityGid));
    return `https://www.naukri.com/${slug}-jobs?${p.toString()}`;
  }

  /** Same keyword Naukri uses in the `k=` box (role + skills). */
  private searchKeyword(c: ScraperCriteria): string {
    const role = c.role.trim();
    const skills = (c.skills ?? [])
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 5);
    if (!skills.length) return role;
    return [role, ...skills].join(' ');
  }

  private formatExperienceQuery(c: ScraperCriteria): string | null {
    const min = c.experience_min_years;
    const max = c.experience_max_years;
    if (min == null && max == null) return null;
    if (min != null && max != null && min === max) return String(min);
    if (min != null && max == null) return String(min);
    if (min == null && max != null) return `0-${max}`;
    return `${min}-${max}`;
  }

  private applyExperienceToApiParams(params: URLSearchParams, c: ScraperCriteria): void {
    const min = c.experience_min_years;
    const max = c.experience_max_years;
    if (min == null && max == null) return;
    if (min != null && max != null && min === max) {
      params.set('experienceMin', String(min));
      params.set('experienceMax', String(min));
      return;
    }
    params.set('experienceMin', String(min ?? 0));
    params.set(
      'experienceMax',
      String(max ?? Math.max((min ?? 0) + 3, 1)),
    );
  }

  private distinctiveKeywordTokens(c: ScraperCriteria): string[] {
    const hay = this.searchKeyword(c).toLowerCase();
    const generic = new Set(['developer', 'engineer', 'software', 'senior', 'junior', 'lead', 'full', 'stack']);
    return hay
      .split(/\s+/)
      .map((w) => w.replace(/[^a-z0-9.+#-]/g, ''))
      .filter((w) => w.length > 2 && !generic.has(w));
  }

  private jobMatchesKeyword(
    title: string,
    tags: string,
    jdUrl: string,
    tokens: string[],
  ): boolean {
    if (!tokens.length) return true;
    const hay = `${title} ${tags} ${jdUrl}`.toLowerCase();
    return tokens.some((t) => hay.includes(t));
  }

  private async waitForNaukriSrList(page: Page, keyword: string, timeoutMs: number): Promise<void> {
    const rootSel = '#listContainer .srp-jobtuple-wrapper, #listContainer article.jobTuple, #listContainer .cust-job-tuple';
    try {
      await page.waitForSelector(rootSel, { timeout: timeoutMs });
    } catch {
      await page.waitForFunction(
        ({ kw }: { kw: string }) => {
          const text = document.body?.innerText ?? '';
          const slug = kw.toLowerCase().split(/\s+/)[0];
          return (
            document.querySelectorAll('div.srp-jobtuple-wrapper, article.jobTuple').length > 0 ||
            text.toLowerCase().includes(`${slug} developer`) ||
            text.toLowerCase().includes(slug)
          );
        },
        { kw: keyword },
        { timeout: timeoutMs },
      ).catch(() => undefined);
    }
    await this.delay(800);
  }

  private jobAgeParam(dp: string | null): string {
    const map: Record<string, string> = { '24h': '1', '3d': '3', '7d': '7', '30d': '30' };
    return (dp && map[dp]) ? map[dp] : '';
  }

  private extractNaukriJobId(sourceUrl: string, externalId?: string): string | null {
    if (externalId && /^\d{8,}$/.test(String(externalId))) {
      return String(externalId);
    }
    const tail = sourceUrl.match(/-(\d{10,})(?:\?|$)/);
    if (tail?.[1]) return tail[1];
    const end = sourceUrl.match(/(\d{10,})\/?(?:\?|$)/);
    return end?.[1] ?? null;
  }

  private async fetchNaukriDetailFromApi(page: Page, jobId: string): Promise<string> {
    const apiUrl = `https://www.naukri.com/jobapi/v3/job?jobId=${encodeURIComponent(jobId)}`;
    const result = await page.evaluate(async (url: string) => {
      try {
        const res = await fetch(url, {
          headers: {
            accept: 'application/json',
            appid: '109',
            systemid: '109',
          },
        });
        return { ok: res.ok, status: res.status, body: await res.text() };
      } catch (e) {
        return { ok: false, status: 0, body: String(e) };
      }
    }, apiUrl);

    if (!result.ok) {
      this.logger.debug(`Naukri job API ${jobId}: HTTP ${result.status}`);
      return '';
    }

    try {
      const data = JSON.parse(result.body) as Record<string, unknown>;
      const nested = data.jobDetail as Record<string, unknown> | undefined;
      const candidates = [
        data.jobDescription,
        data.description,
        nested?.jobDescription,
        nested?.description,
      ];
      for (const raw of candidates) {
        if (typeof raw === 'string' && raw.trim().length > 0) {
          return raw.trim();
        }
      }
    } catch {
      return '';
    }
    return '';
  }

  private async fetchFullNaukriDescription(
    ctx: BrowserContext,
    sessionPage: Page,
    sourceUrl: string,
    externalId: string,
    fallback: string,
  ): Promise<string> {
    let best = (fallback ?? '').trim();
    const jobId = this.extractNaukriJobId(sourceUrl, externalId);

    if (jobId) {
      const fromApi = await this.fetchNaukriDetailFromApi(sessionPage, jobId);
      if (fromApi.length > best.length) best = fromApi;
    }

    if (best.length < NaukriScraper.MIN_DESC_CHARS && sourceUrl) {
      const fromPage = await this.fetchPageDescription(
        ctx,
        sourceUrl,
        NaukriScraper.DESC_SELECTORS,
        28_000,
        NaukriScraper.MIN_DESC_CHARS,
      );
      if (fromPage.length > best.length) best = fromPage;
    }

    return best.slice(0, 500_000);
  }

  private async enrichNaukriDescriptions(
    ctx: BrowserContext,
    sessionPage: Page,
    jobs: RawScrapedJob[],
  ): Promise<RawScrapedJob[]> {
    const out: RawScrapedJob[] = [];
    for (const job of jobs) {
      const desc = await this.fetchFullNaukriDescription(
        ctx,
        sessionPage,
        job.source_url,
        job.external_id,
        job.description,
      );
      out.push({ ...job, description: desc });
      await this.randomDelay(500, 1100);
    }
    return out;
  }
}
