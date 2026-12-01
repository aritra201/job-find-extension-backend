/**
 * Save Indeed cookies for the scraper. Uses plain Playwright + Chrome (same as scraper with INDEED_STORAGE_STATE_PATH).
 *
 * Usage (from backend folder):
 *   node scripts/save-indeed-storage-state.mjs
 *
 * Then in .env:
 *   INDEED_STORAGE_STATE_PATH=indeed-storage-state.json
 *   SCRAPER_CHROME_CHANNEL=chrome
 */
import readline from 'readline';
import path from 'path';
import { fileURLToPath } from 'url';
import { chromium } from 'playwright';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const outFile = path.join(__dirname, '..', 'indeed-storage-state.json');
const jobsUrl =
  process.env.INDEED_JOBS_URL ??
  'https://in.indeed.com/jobs?q=nodejs+developer&l=India';

const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';

function waitForEnter(prompt) {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  return new Promise((resolve) => {
    rl.question(prompt, () => {
      rl.close();
      resolve();
    });
  });
}

const channel = process.env.SCRAPER_CHROME_CHANNEL ?? 'chrome';
let browser;
try {
  browser = await chromium.launch({
    channel,
    headless: false,
    args: ['--disable-blink-features=AutomationControlled'],
  });
} catch (e) {
  console.warn(`Chrome channel "${channel}" failed (${e.message}) — using bundled Chromium`);
  browser = await chromium.launch({
    headless: false,
    args: ['--disable-blink-features=AutomationControlled'],
  });
}

const context = await browser.newContext({
  userAgent: USER_AGENT,
  locale: 'en-IN',
  timezoneId: 'Asia/Kolkata',
  viewport: { width: 1280, height: 800 },
});

const page = await context.newPage();
console.log(`Opening ${jobsUrl}`);
await page.goto(jobsUrl, { waitUntil: 'domcontentloaded', timeout: 120_000 });

console.log('\nIn the browser window:');
console.log('  1. Complete Cloudflare / cookie consent if shown');
console.log('  2. Wait until JOB LISTINGS appear (not "Just a moment")');
console.log('  3. Optionally sign in to Indeed\n');

await waitForEnter('Press Enter only when job cards are visible in the list… ');

const title = await page.title();
if (/just a moment|blocked/i.test(title)) {
  console.warn(`Warning: page title is still "${title}" — saved cookies may not work.`);
}

await context.storageState({ path: outFile });
console.log(`Saved: ${outFile}`);
console.log(`Add to .env: INDEED_STORAGE_STATE_PATH=indeed-storage-state.json`);

await browser.close();