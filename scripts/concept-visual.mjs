/**
 * Mobile runtime visual check for the approved 16:9 concept screen.
 * Requires the CI API, PostgreSQL, Redis and Vite client to be running.
 */
import { chromium, devices } from 'playwright';
import fs from 'node:fs';

const API = process.env.API_URL || 'http://127.0.0.1:3000';
const APP = process.env.APP_URL || 'http://127.0.0.1:5173';
const OUT = process.env.SHOTS_DIR || 'concept-shots';
fs.mkdirSync(OUT, { recursive: true });

async function api(path, body, token) {
  const response = await fetch(API + path, {
    method: body ? 'POST' : 'GET',
    headers: { 'content-type': 'application/json', ...(token ? { authorization: 'Bearer ' + token } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(`API ${path}: HTTP ${response.status} ${JSON.stringify(data)}`);
  return data;
}

const id = 780000000 + Math.floor(Math.random() * 10000000);
const auth = await api('/auth/telegram', { dev: { id, name: 'Concept QA' } });
await api('/district', { name: 'Concept QA', emblem: '🐺', color: '#9b59b6' }, auth.token);

const browser = await chromium.launch({ headless: true });
const results = [];
for (const [name, profile] of [
  ['iphone-se', devices['iPhone SE']],
  ['iphone-13', devices['iPhone 13']],
]) {
  const context = await browser.newContext({ ...profile });
  await context.addInitScript((playerId) => localStorage.setItem('devId', String(playerId)), id);
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto(APP + '/?dev=1', { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForSelector('.concept-screen__art', { timeout: 20000 });
  await page.waitForFunction(() => {
    const image = document.querySelector('.concept-screen__art');
    return image instanceof HTMLImageElement && image.complete && image.naturalWidth > 0;
  }, { timeout: 15000 });

  const image = await page.locator('.concept-screen__art').evaluate((el) => ({
    naturalWidth: el.naturalWidth,
    naturalHeight: el.naturalHeight,
    renderedWidth: el.getBoundingClientRect().width,
    renderedHeight: el.getBoundingClientRect().height,
  }));
  if (image.naturalWidth !== 1536 || image.naturalHeight !== 864) {
    throw new Error(`${name}: expected original 1536x864 concept, got ${image.naturalWidth}x${image.naturalHeight}`);
  }
  const hotspots = await page.locator('.concept-screen__hotspot').count();
  if (hotspots !== 30) throw new Error(`${name}: expected 30 interactive hotspots, got ${hotspots}`);
  await page.screenshot({ path: `${OUT}/${name}-approved-concept.png`, fullPage: true });

  await page.getByRole('button', { name: 'Чат', exact: true }).click();
  await page.waitForFunction(() => document.querySelector('.view')?.classList.contains('hidden') === false);
  if (!(await page.locator('.chat').count())) throw new Error(`${name}: Chat hotspot did not open the chat screen`);
  await page.screenshot({ path: `${OUT}/${name}-chat-route.png`, fullPage: true });

  await page.getByRole('button', { name: 'Главный двор', exact: true }).click();
  await page.waitForSelector('.concept-screen__art');
  const active = await page.locator('#app').evaluate((el) => el.classList.contains('concept-screen-active'));
  if (!active) throw new Error(`${name}: main courtyard hotspot did not return to concept screen`);
  if (errors.length) throw new Error(`${name}: browser errors: ${errors.join(' | ')}`);

  results.push({ device: name, originalImage: image, hotspots, chatRoute: true, returnToConcept: true, browserErrors: errors });
  await context.close();
}
await browser.close();
fs.writeFileSync(`${OUT}/checks.json`, JSON.stringify(results, null, 2));
console.log(JSON.stringify(results, null, 2));
