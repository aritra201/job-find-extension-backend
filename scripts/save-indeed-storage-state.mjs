/**
 * One-time helper: open Indeed in Chrome, pass Cloudflare/login manually, save cookies for the scraper.
 *
 * Usage (from backend folder):
 *   node scripts/save-indeed-storage-state.mjs
 *
 * Then in .env:
 *   INDEED_STORAGE_STATE_PATH=indeed-storage-state.json
 */
import readline from 'readline';
import path from 'path';
import { fileURLToPath } from 'url';
import { chromium } from 'playwright-extra';
import StealthPlugin from 'puppeteer-extra-plugin-stealth';

chromium.use(StealthPlugin());

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const outFile = path.join(__dirname, '..', 'indeed-storage-state.json');
const targetUrl = process.env.INDEED_HOME_URL ?? 'https://in.indeed.com/';

function waitForEnter(prompt) {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  return new Promise((resolve) => {
    rl.question(prompt, () => {
      rl.close();
      resolve();
    });
  });
}

const browser = await chromium.launch({
  channel: process.env.SCRAPER_CHROME_CHANNEL ?? 'chrome',
  headless: false,
  args: ['--disable-blink-features=AutomationControlled'],
});

const context = await browser.newContext({
  locale: 'en-IN',
  timezoneId: 'Asia/Kolkata',
  viewport: { width: 1280, height: 800 },
});

const page = await context.newPage();
console.log(`Opening ${targetUrl}`);
await page.goto(targetUrl, { waitUntil: 'domcontentloaded', timeout: 120_000 });

console.log('\nIn the browser window:');
console.log('  1. Complete Cloudflare / cookie consent if shown');
console.log('  2. Optionally sign in to Indeed');
console.log('  3. Open a job search and confirm results load\n');

await waitForEnter('Press Enter here when Indeed search results load normally… ');

await context.storageState({ path: outFile });
console.log(`Saved: ${outFile}`);
console.log(`Add to .env: INDEED_STORAGE_STATE_PATH=indeed-storage-state.json`);

await browser.close();