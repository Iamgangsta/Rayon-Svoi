/**
 * Сквозная проверка в эмуляции телефонов (Chromium + профили устройств Playwright).
 * Запуск: API_URL=http://localhost:3000 APP_URL=http://localhost:5173 node scripts/e2e-mobile.cjs
 * Нужны запущенные сервер (DEV_AUTH=true) и клиент (pnpm dev:client) и `npx playwright install chromium`.
 * Скриншоты — в SHOTS_DIR (по умолчанию ./e2e-shots).
 */
const { chromium, devices } = require('playwright');
const fs = require('node:fs');

const API = process.env.API_URL || 'http://localhost:3000';
const APP = process.env.APP_URL || 'http://localhost:5173';
const SHOTS = process.env.SHOTS_DIR || './e2e-shots';
fs.mkdirSync(SHOTS, { recursive: true });

const DEVICES = [
  { name: 'iPhone SE', profile: devices['iPhone SE'] },
  { name: 'iPhone 13', profile: devices['iPhone 13'] },
  { name: 'Pixel 5', profile: devices['Pixel 5'] },
  { name: 'Galaxy S9+', profile: devices['Galaxy S9+'] },
  {
    name: 'iPhone 13 Landscape',
    profile: {
      ...devices['iPhone 13'],
      viewport: { width: 844, height: 390 },
      screen: { width: 844, height: 390 },
    },
  },
  {
    name: 'Узкий 320x568',
    profile: {
      viewport: { width: 320, height: 568 },
      deviceScaleFactor: 2,
      isMobile: true,
      hasTouch: true,
      userAgent: devices['Pixel 5'].userAgent,
    },
  },
];

let fails = 0;
const ok = (c, m) => {
  console.log(c ? '  PASS' : '  FAIL', m);
  if (!c) fails++;
};

async function api(path, token, body) {
  const r = await fetch(API + path, {
    method: body ? 'POST' : 'GET',
    headers: {
      'content-type': 'application/json',
      ...(token ? { authorization: 'Bearer ' + token } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: r.status, body: await r.json().catch(() => ({})) };
}

/** Соперник, которого будем просматривать: район, банда, здание на стройке */
async function seedRival() {
  const id = 9000 + Math.floor(Math.random() * 900);
  const a = await api('/auth/telegram', null, { dev: { id, name: 'Сосед ' + id } });
  const t = a.body.token;
  const name = 'Соседи' + id;
  await api('/district', t, { name, emblem: '🐺', color: '#9b59b6' });
  await api('/gang', t, { name: 'Чужие ' + id, emblem: '🔥', motto: 'Мы тут главные' });
  const built = await api('/buildings/build', t, { cell: 18, type: 'kiosk', operationId: 'seed-' + id + '-1' });
  if (built.status !== 200) throw new Error(`Не удалось подготовить здание соперника: HTTP ${built.status}`);
  return { name };
}

(async () => {
  const rival = await seedRival();
  const browser = await chromium.launch();
  for (const d of DEVICES) {
    console.log(`\n== ${d.name} ==`);
    const ctx = await browser.newContext({ ...d.profile });
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
    page.on('console', (m) => {
      if (m.type() === 'error' && !/telegram-web-app|ERR_|Failed to load resource/.test(m.text()))
        errors.push('console: ' + m.text());
    });
    const id = Math.floor(Math.random() * 1e6);
    await page.addInitScript((i) => localStorage.setItem('devId', String(i)), id);
    const shot = (n) =>
      page.screenshot({ path: `${SHOTS}/${d.name.replace(/\W+/g, '_')}-${n}.png` });
    const noHScroll = async (label) =>
      ok(
        await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1),
        `нет горизонтальной прокрутки: ${label}`,
      );

    await page.goto(APP + '/?dev=1');
    await page.waitForSelector('.welcome-start', { timeout: 15000 });
    await page.click('.welcome-start');
    await page.waitForSelector('input', { timeout: 15000 });
    await noHScroll('онбординг (район)');
    await page.fill('input', 'Тестовый' + id);
    await page.click('.picker.colors button >> nth=3');
    await page.click('text=Дальше');
    await page.waitForSelector('.hud-gang-cta', { timeout: 10000 });
    await noHScroll('двор после создания района');
    await page.click('.hud-gang-cta');
    await page.waitForSelector('.hud-modal input', { timeout: 5000 });
    await page.fill('.hud-modal input >> nth=0', 'Банда' + id);
    await page.click('.hud-modal .btn >> text=Создать банду');
    await page.waitForSelector('.hud-modal', { state: 'detached', timeout: 5000 });
    await page.waitForSelector('canvas');
    await page.waitForTimeout(1200);

    // карта: размеры и частота кадров
    const box = await page.locator('canvas').boundingBox();
    ok(
      box.width >= d.profile.viewport.width - 2,
      `карта на всю ширину (${Math.round(box.width)}px)`,
    );
    const fps = await page.evaluate(
      () =>
        new Promise((res) => {
          let n = 0;
          const t0 = performance.now();
          const f = () => {
            n++;
            performance.now() - t0 < 2000 ? requestAnimationFrame(f) : res(n / 2);
          };
          requestAnimationFrame(f);
        }),
    );
    ok(fps >= 20, `частота кадров ≥ 20 (получилось ${fps.toFixed(0)}; эмуляция без GPU)`);
    await shot('1-yard-empty');

    // перетаскивание по карте не должно выбирать клетку
    await page.mouse.move(box.x + box.width / 2, box.y + box.height * 0.5);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2 + 40, box.y + box.height * 0.5 + 30, { steps: 6 });
    await page.mouse.up();
    await page.waitForTimeout(200);
    ok(
      (await page.locator('.sheet').count()) === 0,
      'перетаскивание карты не открывает меню клетки',
    );

    // вернуться на «Двор» после смены вкладки: холст не должен схлопнуться
    await page.click('.nav button >> nth=1');
    await page.click('.nav button >> nth=0');
    await page.waitForTimeout(500);
    const back = await page.locator('canvas').boundingBox();
    ok(back && back.width > 100 && back.height > 100, 'двор на месте после смены вкладки');

    // тап по пустой разрешённой клетке → меню
    await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height * 0.5);
    await page.waitForSelector('.sheet');
    const sheet = await page.locator('.sheet').boundingBox();
    ok(
      sheet.y >= 0 && sheet.y + sheet.height <= d.profile.viewport.height + 1,
      'меню помещается на экране',
    );
    const btnH = await page.locator('.sheet .btn >> nth=0').boundingBox();
    ok(btnH.height >= 28, `кнопка достаточно крупная для пальца (${Math.round(btnH.height)}px)`);
    await shot('2-build-menu');
    await page.click('.sheet .opt >> nth=0 >> text=Построить');
    await page.waitForTimeout(1200);
    await shot('3-constructing');
    // Проверяем списание сразу после серверного подтверждения старта стройки,
    // до завершения таймера и возможного производства ресурсов.
    ok(
      (await page.locator('.topbar .res >> nth=0').innerText()).includes('400'),
      'ресурсы списаны (500 → 400)',
    );
    // На первом устройстве фиксируем готовое здание, а не только таймер стройки.
    if (d.name === 'iPhone SE') {
      await page.waitForTimeout(31000);
      await shot('4-kiosk-complete');
    }

    // вкладки
    for (const [i, nm] of [
      [1, 'Банда'],
      [2, 'События'],
      [3, 'Рынок'],
      [4, 'Профиль'],
    ]) {
      await page.click(`.nav button >> nth=${i}`);
      await page.waitForTimeout(500);
      await noHScroll(nm);
    }
    await page.click('.nav button >> nth=2');
    await page.click('text=💬 Чат');
    await page.waitForSelector('text=В сети', { timeout: 8000 });
    await page.fill('.chat input', 'привет с ' + d.name);
    await page.press('.chat input', 'Enter');
    await page.waitForSelector('.msg:has-text("привет с")', { timeout: 5000 });
    ok(true, 'чат: сообщение отправлено и получено');
    await shot('5-chat');

    // соперник
    await page.click('.nav button >> nth=1');
    await page.fill('input[placeholder*="Найти"]', rival.name);
    await page.waitForSelector(`.lb:has-text("${rival.name}")`, { timeout: 5000 });
    await page.click(`.lb:has-text("${rival.name}")`);
    await page.waitForSelector('.rivalbar');
    await page.waitForTimeout(800);
    await page.click('.rivalbar >> text=Инфо');
    await page.waitForSelector('.sheet');
    ok(
      (await page.locator('.sheet').innerText()).includes(rival.name),
      'экран соперника: название района',
    );
    ok(
      (await page.locator('.sheet').innerText()).includes('Мы тут главные'),
      'экран соперника: девиз банды',
    );
    await shot('6-rival-info');
    await page.click('.sheet .close');
    await page.waitForTimeout(300);
    const rb = await page.locator('canvas').boundingBox();
    // тап по центру плитки (3,3) — там построен гараж/ларёк соперника? клетка 18 → (2,2)
    const W = rb.width,
      H = rb.height;
    const tw = Math.max(36, Math.min(W / 7.6, ((H - 90) * 2) / 7.6) * 0.98);
    const ox = rb.x + W / 2;
    const oy = rb.y + Math.max(46, (H - (6 * tw) / 2) / 2 + tw * 0.18);
    const cx = ox + 0,
      cy = oy + ((2 + 2) * tw) / 4 + tw / 4; // центр плитки (2,2)
    await page.touchscreen.tap(cx, cy);
    await page.waitForTimeout(500);
    ok(await page.locator('.sheet').isVisible(), 'тап по зданию соперника открывает карточку');
    ok(
      !(await page.locator('.sheet .btn').count()),
      'у чужого здания нет кнопок действий (только просмотр)',
    );
    await shot('7-rival-building');
    await page.click('.rivalbar >> text=Назад');
    await page.waitForSelector('.lb');
    ok(true, 'возврат из просмотра соперника');

    await page.click('.nav button >> nth=4');
    await shot('8-profile');
    ok(
      errors.length === 0,
      'нет ошибок в консоли' + (errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''),
    );
    await ctx.close();
  }
  await browser.close();
  console.log(fails ? `\nПРОВАЛЕНО: ${fails}` : '\nВсе проверки пройдены');
  process.exit(fails ? 1 : 0);
})().catch((e) => {
  console.error('СБОЙ СКРИПТА:', e.message);
  process.exit(1);
});
