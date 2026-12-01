import { Logger } from '@nestjs/common';
import { chromium as chromiumExtra } from 'playwright-extra';
import StealthPlugin from 'puppeteer-extra-plugin-stealth';
import type { Browser, BrowserContext, Page } from 'playwright';

// Apply stealth plugin once (it patches Chromium to evade bot-detection)
chromiumExtra.use(StealthPlugin());

/**
 * Shared Playwright browser factory with stealth anti-detection.
 *
 * The stealth plugin patches these fingerprint vectors that Cloudflare checks:
 *  - navigator.webdriver
 *  - window.chrome / chrome.runtime
 *  - navigator.plugins (realistic plugin list)
 *  - navigator.languages / platform
 *  - canvas & WebGL fingerprints
 *  - Permission queries (notifications, etc.)
 *  - and more (17+ evasion techniques)
 */
export abstract class PlaywrightScraperBase {
  protected readonly logger: Logger;

  constructor(loggerName: string) {
    this.logger = new Logger(loggerName);
  }

  protected async launchBrowser(): Promise<Browser> {
    return this.launchChromium({ headless: true });
  }

  protected async newContext(
    browser: Browser,
    opts: {
      locale?: string;
      timezoneId?: string;
      acceptLanguage?: string;
      storageState?: string;
      /** Skip addInitScript when reusing real-browser cookies (Cloudflare binding). */
      skipFingerprintPatches?: boolean;
    } = {},
  ): Promise<BrowserContext> {
    const locale    = opts.locale         ?? 'en-US';
    const timezone  = opts.timezoneId     ?? 'Asia/Kolkata';
    const acceptLang = opts.acceptLanguage ?? 'en-US,en;q=0.9';

    const ctx = await browser.newContext({
      userAgent:
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
      viewport: { width: 1280, height: 800 },
      locale,
      timezoneId: timezone,
      extraHTTPHeaders: {
        'Accept-Language': acceptLang,
      },
      ...(opts.storageState ? { storageState: opts.storageState } : {}),
    });

    if (opts.skipFingerprintPatches) {
      return ctx;
    }

    // Extra patches on top of stealth plugin
    await ctx.addInitScript(() => {
      // Ensure webdriver is gone
      Object.defineProperty(navigator, 'webdriver', { get: () => undefined });

      // Add window.chrome (missing in headless)
      (window as unknown as Record<string, unknown>)['chrome'] = {
        app: { isInstalled: false },
        webstore: { onInstallStageChanged: {}, onDownloadProgress: {} },
        runtime: {
          PlatformOs: { MAC: 'mac', WIN: 'win', ANDROID: 'android', CROS: 'cros', LINUX: 'linux', OPENBSD: 'openbsd' },
          PlatformArch: { ARM: 'arm', X86_32: 'x86-32', X86_64: 'x86-64' },
          RequestUpdateCheckStatus: { THROTTLED: 'throttled', NO_UPDATE: 'no_update', UPDATE_AVAILABLE: 'update_available' },
          OnInstalledReason: { INSTALL: 'install', UPDATE: 'update', CHROME_UPDATE: 'chrome_update', SHARED_MODULE_UPDATE: 'shared_module_update' },
          OnRestartRequiredReason: { APP_UPDATE: 'app_update', OS_UPDATE: 'os_update', PERIODIC: 'periodic' },
        },
      };

      // Realistic plugin list
      const pluginData = [
        { name: 'Chrome PDF Plugin', filename: 'internal-pdf-viewer', description: 'Portable Document Format' },
        { name: 'Chrome PDF Viewer', filename: 'mhjfbmdgcfjbbpaeojofohoefgiehjai', description: '' },
        { name: 'Native Client', filename: 'internal-nacl-plugin', description: '' },
      ];
      Object.defineProperty(navigator, 'plugins', {
        get: () => {
          const ps = pluginData as unknown as PluginArray;
          Object.defineProperty(ps, 'length', { value: pluginData.length });
          return ps;
        },
      });
    });

    return ctx;
  }

  protected async newPage(ctx: BrowserContext): Promise<Page> {
    return ctx.newPage();
  }

  protected delay(ms: number): Promise<void> {
    return new Promise((r) => setTimeout(r, ms));
  }

  protected randomDelay(min = 1000, max = 2500): Promise<void> {
    return this.delay(min + Math.random() * (max - min));
  }

  /** Hard cap so a single detail fetch cannot hang the whole scrape run. */
  protected withTimeout<T>(promise: Promise<T>, ms: number, fallback: T): Promise<T> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<T>((resolve) => {
      timer = setTimeout(() => resolve(fallback), ms);
    });
    return Promise.race([promise, timeout]).finally(() => {
      if (timer) clearTimeout(timer);
    });
  }

  /**
   * Naukri/Indeed/LinkedIn often never reach networkidle (analytics, ads).
   * Prefer domcontentloaded + short Cloudflare/challenge wait.
   */
  protected async gotoPage(
    page: Page,
    url: string,
    opts: { timeoutMs?: number; label?: string; cloudflareMaxMs?: number } = {},
  ): Promise<void> {
    const timeout = opts.timeoutMs ?? 45_000;
    try {
      await page.goto(url, { waitUntil: 'domcontentloaded', timeout });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this.logger.warn(
        `${opts.label ?? 'goto'}: domcontentloaded timed out for ${url} — ${msg.slice(0, 120)}`,
      );
      if (!page.url() || page.url() === 'about:blank') {
        throw err;
      }
    }
    await this.stabilizePageAfterNavigation(page);
    await this.waitForCloudflare(page, opts.cloudflareMaxMs ?? 25_000);
    await this.stabilizePageAfterNavigation(page, 10_000);
  }

  protected async isCloudflareChallengePage(page: Page): Promise<boolean> {
    try {
      const title = (await page.title()).toLowerCase();
      if (title.includes('just a moment') || title.includes('attention required')) {
        return true;
      }
      const hint = await page
        .evaluate(() => (document.body?.innerText ?? '').slice(0, 320).toLowerCase())
        .catch(() => '');
      return (
        hint.includes('checking your browser') ||
        hint.includes('verify you are human') ||
        hint.includes('enable javascript')
      );
    } catch {
      return false;
    }
  }

  /** Job detail pages: shorter waits — full gotoPage() per card was taking minutes. */
  protected async gotoJobDetailPage(
    page: Page,
    url: string,
    opts: { timeoutMs?: number; label?: string } = {},
  ): Promise<void> {
    const timeout = opts.timeoutMs ?? 28_000;
    try {
      await page.goto(url, { waitUntil: 'domcontentloaded', timeout });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this.logger.warn(
        `${opts.label ?? 'job detail'}: domcontentloaded timed out for ${url} — ${msg.slice(0, 120)}`,
      );
      if (!page.url() || page.url() === 'about:blank') {
        throw err;
      }
    }
    await this.waitForCloudflare(page, 12_000);
    await this.stabilizePageAfterNavigation(page, 5_000);
  }

  /**
   * Indeed/Naukri detail pages often redirect after first paint; wait until URL is stable.
   */
  protected async stabilizePageAfterNavigation(page: Page, maxWaitMs = 14_000): Promise<void> {
    const deadline = Date.now() + maxWaitMs;
    let lastUrl = page.url();
    let stableMs = 0;

    while (Date.now() < deadline) {
      try {
        await page.waitForLoadState('domcontentloaded', { timeout: 2_500 });
      } catch {
        /* redirect in flight */
      }

      await this.delay(250);
      const url = page.url();
      if (url !== lastUrl) {
        lastUrl = url;
        stableMs = 0;
        continue;
      }
      stableMs += 250;
      if (stableMs >= 900) {
        return;
      }
    }
  }

  protected isDestroyedContextError(err: unknown): boolean {
    const msg = err instanceof Error ? err.message : String(err);
    return /Execution context was destroyed|navigation|Target (page|closed)/i.test(msg);
  }

  protected async waitForCloudflare(page: Page, maxWaitMs = 25_000): Promise<void> {
    const deadline = Date.now() + maxWaitMs;
    while (Date.now() < deadline) {
      let title = '';
      try {
        title = (await page.title()).toLowerCase();
      } catch {
        await this.delay(400);
        continue;
      }
      const hint = await page
        .evaluate(() => (document.body?.innerText ?? '').slice(0, 280).toLowerCase())
        .catch(() => '');
      const challenge =
        title.includes('just a moment') ||
        title.includes('attention required') ||
        hint.includes('checking your browser') ||
        hint.includes('verify you are human');
      if (!challenge) {
        return;
      }
      await this.delay(900);
    }
    if (await this.isCloudflareChallengePage(page)) {
      this.logger.warn('Cloudflare challenge still present after wait — page may stay blocked');
    }
  }

  protected async launchChromium(opts: {
    headless?: boolean;
    channel?: string;
  } = {}): Promise<Browser> {
    const headless = opts.headless ?? true;
    const launchOpts: Parameters<typeof chromiumExtra.launch>[0] = {
      headless,
      args: [
        '--no-sandbox',
        '--disable-setuid-sandbox',
        '--disable-blink-features=AutomationControlled',
        '--disable-infobars',
        '--window-size=1280,800',
        '--disable-dev-shm-usage',
      ],
    };
    if (opts.channel?.trim()) {
      launchOpts.channel = opts.channel.trim();
    }
    try {
      return (await chromiumExtra.launch(launchOpts)) as unknown as Browser;
    } catch (err) {
      if (launchOpts.channel) {
        this.logger.warn(
          `Chromium channel "${launchOpts.channel}" unavailable (${err instanceof Error ? err.message : String(err)}) — using bundled Chromium`,
        );
        delete launchOpts.channel;
        return (await chromiumExtra.launch(launchOpts)) as unknown as Browser;
      }
      throw err;
    }
  }

  protected async dismissCookieBanner(page: Page): Promise<void> {
    const selectors = [
      'button#onetrust-accept-btn-handler',
      'button[id*="gdpr" i][id*="accept" i]',
      'button[id*="accept" i]',
      'button:has-text("Accept All Cookies")',
      'button:has-text("Accept")',
      'button:has-text("Accept all")',
      'button:has-text("I agree")',
    ];
    for (const sel of selectors) {
      try {
        const loc = page.locator(sel).first();
        if (await loc.isVisible({ timeout: 1_500 })) {
          await loc.click({ timeout: 2_000 });
          await this.delay(400);
          return;
        }
      } catch {
        /* next */
      }
    }
  }

  /**
   * Open a job detail page and extract the full description (not SRP snippets).
   */
  protected async fetchPageDescription(
    ctx: BrowserContext,
    url: string,
    selectors: string[],
    timeoutMs = 22_000,
    minChars = 200,
  ): Promise<string> {
    let page: Page | null = null;
    try {
      page = await ctx.newPage();
      page.setDefaultTimeout(Math.min(timeoutMs, 25_000));
      page.setDefaultNavigationTimeout(timeoutMs);
      await this.gotoJobDetailPage(page, url, { timeoutMs, label: 'job detail' });
      await this.dismissCookieBanner(page);

      try {
        await page.evaluate(() => window.scrollTo(0, 500));
      } catch (err) {
        if (!this.isDestroyedContextError(err)) throw err;
      }
      await this.stabilizePageAfterNavigation(page, 4_000);
      await this.delay(350);

      const extractFn = ({ sels, min }: { sels: string[]; min: number }) => {
        for (const sel of sels) {
          for (const el of Array.from(document.querySelectorAll(sel))) {
            const text = (el as HTMLElement).innerText?.replace(/\s+/g, ' ').trim() ?? '';
            if (text.length >= min) return text;
          }
        }
        const heading = Array.from(document.querySelectorAll('h1,h2,h3,h4,h5')).find((h) =>
          /job description|description du poste/i.test((h.textContent ?? '').trim()),
        );
        if (heading) {
          const block =
            heading.closest('section') ??
            heading.parentElement?.parentElement ??
            heading.parentElement;
          const text = block?.innerText?.replace(/\s+/g, ' ').trim() ?? '';
          if (text.length >= min) return text;
        }
        return '';
      };

      let fromScript = '';
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          await this.stabilizePageAfterNavigation(page, 5_000);
          fromScript = await page.evaluate(extractFn, { sels: selectors, min: minChars });
          break;
        } catch (err) {
          if (attempt < 1 && this.isDestroyedContextError(err)) {
            await this.delay(400);
            continue;
          }
          throw err;
        }
      }

      if (fromScript.length >= minChars) {
        return fromScript.slice(0, 500_000);
      }

      for (const sel of selectors) {
        for (let attempt = 0; attempt < 2; attempt++) {
          try {
            await this.stabilizePageAfterNavigation(page, 4_000);
            await page.waitForSelector(sel, { timeout: 5_000 });
            const text = await page.locator(sel).first().innerText({ timeout: 4_000 });
            const trimmed = text.replace(/\s+/g, ' ').trim();
            if (trimmed.length >= minChars) {
              return trimmed.slice(0, 500_000);
            }
            break;
          } catch (err) {
            if (attempt < 1 && this.isDestroyedContextError(err)) {
              await this.delay(350);
              continue;
            }
            break;
          }
        }
      }
    } catch (err) {
      this.logger.debug(
        `fetchPageDescription failed for ${url}: ${err instanceof Error ? err.message : String(err)}`,
      );
    } finally {
      await page?.close();
    }
    return '';
  }
}
