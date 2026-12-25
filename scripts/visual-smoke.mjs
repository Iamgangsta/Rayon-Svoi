import { chromium, devices } from 'playwright';
import fs from 'node:fs';

const base = process.env.APP_URL || 'http://127.0.0.1:4173';
const out = 'visual-report';
fs.mkdirSync(out, { recursive: true });
const checks = [];
const browser = await chromium.launch({ headless: true });
for (const [name, profile] of [
  ['iphone-se', devices['iPhone SE']],
  ['iphone-13', devices['iPhone 13']],
]) {
  const context = await browser.newContext({ ...profile });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(base + '/?dev=1', { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForTimeout(1200);
  await page.screenshot({ path: `${out}/${name}-initial.png`, fullPage: true });
  const splash = await page.locator('#game-loading').count();
  const welcome = await page.locator('.welcome-screen').count();
  checks.push({ device: name, initialSplashPresent: splash > 0, welcomePresent: welcome > 0 });
  if (welcome) {
    await page.screenshot({ path: `${out}/${name}-welcome.png`, fullPage: true });
    const start = page.locator('.welcome-start');
    if (await start.count()) {
      await start.click({ timeout: 5000 }).catch(() => {});
      await page.waitForTimeout(1000);
      await page.screenshot({ path: `${out}/${name}-district-create.png`, fullPage: true });
    }
  }
  checks.push({ device: name, noHorizontalOverflow: await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), jsErrors: errors });
  await context.close();
}
await browser.close();
fs.writeFileSync(`${out}/checks.json`, JSON.stringify(checks, null, 2));
console.log(JSON.stringify(checks, null, 2));
if (checks.some(c => c.noHorizontalOverflow === false || (c.jsErrors && c.jsErrors.length))) process.exit(1);
