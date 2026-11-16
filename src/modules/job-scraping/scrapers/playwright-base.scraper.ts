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
    return chromiumExtra.launch({
      headless: true,
      args: [
        '--no-sandbox',
        '--disable-setuid-sandbox',
        '--disable-blink-features=AutomationControlled',
        '--disable-infobars',
        '--window-size=1280,800',
        '--disable-dev-shm-usage',
      ],
    }) as unknown as Browser;
  }

  protected async newContext(
    browser: Browser,
    opts: { locale?: string; timezoneId?: string; acceptLanguage?: string } = {},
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
    });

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

  /**
   * Naukri/Indeed/LinkedIn often never reach networkidle (analytics, ads).
   * Prefer domcontentloaded + short Cloudflare/challenge wait.
   */
  protected async gotoPage(
    page: Page,
    url: string,
    opts: { timeoutMs?: number; label?: string } = {},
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
    await this.waitForCloudflare(page);
  }

  protected async waitForCloudflare(page: Page, maxWaitMs = 25_000): Promise<void> {
    const deadline = Date.now() + maxWaitMs;
    while (Date.now() < deadline) {
      const title = (await page.title()).toLowerCase();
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
  }

  protected async dismissCookieBanner(page: Page): Promise<void> {
    const selectors = [
      'button#onetrust-accept-btn-handler',
      'button[id*="accept" i]',
      'button:has-text("Accept")',
      'button:has-text("Accept all")',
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
   * Open a detail page in a new tab, extract text matching any of the provided
   * CSS selectors, then close the tab.  Returns empty string on failure.
   */
  protected async fetchPageDescription(
    ctx: BrowserContext,
    url: string,
    selectors: string[],
    timeoutMs = 12_000,
  ): Promise<string> {
    let page: Page | null = null;
    try {
      page = await ctx.newPage();
      await page.goto(url, { waitUntil: 'domcontentloaded', timeout: timeoutMs });

      for (const sel of selectors) {
        try {
          await page.waitForSelector(sel, { timeout: 5_000 });
          const text = await page.textContent(sel);
          if (text && text.trim().length > 80) {
            return text.trim().slice(0, 500_000);
          }
        } catch {
          // try next selector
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
