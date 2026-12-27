// Безопасный локальный нагрузочный прогон: отдельная тестовая БД, только loopback API.
// Запуск: API_URL=http://127.0.0.1:3000 PLAYERS=200 pnpm load
import { randomUUID } from 'node:crypto';

const API = process.env.API_URL || 'http://127.0.0.1:3000';
const N = Number(process.env.PLAYERS || 20);
const CONFIRMED_DB = process.env.LOAD_TEST_CONFIRM_DATABASE;
const TIMEOUT_MS = 15_000;
const lat = [];
const errs = {};
const note = (key) => (errs[key] = (errs[key] ?? 0) + 1);

let target;
try {
  target = new URL(API);
} catch {
  throw new Error('API_URL должен быть корректным URL, например http://127.0.0.1:3000');
}
if (!['http:', 'https:'].includes(target.protocol)) {
  throw new Error('Разрешены только HTTP/HTTPS адреса API_URL');
}
if (!['localhost', '127.0.0.1', '::1'].includes(target.hostname)) {
  throw new Error(
    'Защита от случайной нагрузки на production: этот прогон разрешён только на localhost/127.0.0.1/::1. Удалённые адреса не поддерживаются.',
  );
}
if (target.username || target.password || target.search || target.hash) {
  throw new Error('API_URL не должен содержать логин, пароль, query-параметры или hash');
}
if (CONFIRMED_DB !== 'rayon_load') {
  throw new Error('Для защиты данных явно подтвердите отдельную локальную БД: LOAD_TEST_CONFIRM_DATABASE=rayon_load');
}
if (!Number.isInteger(N) || N < 1 || N > 200) {
  throw new Error('Для первого этапа PLAYERS должен быть целым числом от 1 до 200');
}

async function call(method, path, token, body) {
  const started = performance.now();
  try {
    const response = await fetch(new URL(path, target), {
      method,
      headers: {
        'content-type': 'application/json',
        ...(token ? { authorization: 'Bearer ' + token } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    lat.push(performance.now() - started);
    return {
      status: response.status,
      body: await response.json().catch(() => ({})),
    };
  } catch (error) {
    lat.push(performance.now() - started);
    note('network_or_timeout');
    return { status: 0, body: {}, error: String(error) };
  }
}

// Проверяем, что тестовый сервер и его зависимости доступны до создания тестовых игроков.
const health = await call('GET', '/health');
if (health.status !== 200 || health.body?.ok !== true) {
  throw new Error(
    `Тест остановлен: /health вернул HTTP ${health.status}. Проверьте локальный API, PostgreSQL и Redis. Никакие тестовые игроки не созданы.`,
  );
}

const adminAuth = await call('POST', '/auth/telegram', null, {
  dev: { id: 1, name: 'Админ нагрузочного теста' },
});
const admin = adminAuth.body?.token;
if (adminAuth.status !== 200 || !admin) {
  throw new Error(
    'Не удалось получить dev-токен администратора. Для локального сервера задайте DEV_AUTH=true и ADMIN_TG_IDS=dev:1.',
  );
}

// Уникальный диапазон dev Telegram ID для повторных прогонов без пересечения с прошлыми запусками.
const base = 1_000_000_000_000 + Date.now() * N;

async function player(i) {
  const id = base + i;
  const auth = await call('POST', '/auth/telegram', null, {
    dev: { id, name: 'Нагрузка ' + id },
  });
  const token = auth.body?.token;
  if (auth.status !== 200 || !token) {
    note('auth:' + auth.status);
    return;
  }

  const district = await call('POST', '/district', token, {
    name: 'Район' + id,
    emblem: '🦅',
    color: '#e74c3c',
  });
  if (district.status !== 200 || !district.body?.district?.id) {
    note('district:' + district.status);
    return;
  }

  const gang = await call('POST', '/gang', token, {
    name: 'Банда' + id,
    emblem: '🐺',
    motto: '',
  });
  if (gang.status !== 200) note('gang:' + gang.status);

  const cells = [7, 8, 9];
  const operations = [
    call('POST', '/buildings/build', token, {
      cell: cells[0],
      type: 'kiosk',
      operationId: randomUUID(),
    }),
    call('POST', '/buildings/build', token, {
      cell: cells[1],
      type: 'garage',
      operationId: randomUUID(),
    }),
    // Третья постройка может быть отклонена правилами/остатком ресурсов; 4xx здесь ожидаемы.
    call('POST', '/buildings/build', token, {
      cell: cells[2],
      type: 'garage',
      operationId: randomUUID(),
    }),
    call('POST', '/quests/t_district/claim', token, { operationId: randomUUID() }),
    call('POST', '/quests/t_district/claim', token, { operationId: randomUUID() }),
    call('GET', '/leaderboard?type=gangs', token),
    call('GET', '/me/state', token),
  ];
  const results = await Promise.all(operations);
  results.forEach((result, index) => {
    if (result.status === 0 || result.status >= 500) note('parallel_request_' + index + ':' + result.status);
  });

  const districtId = district.body.district.id;
  const rival = await call('GET', `/rivals/${districtId}`, token);
  if (rival.status !== 200) note('rival:' + rival.status);

  const search = await call(
    'GET',
    '/rivals/search?q=' + encodeURIComponent('Район' + id),
    token,
  );
  if (search.status !== 200) note('search:' + search.status);
}

const started = performance.now();
await Promise.all(Array.from({ length: N }, (_, index) => player(index)));
const elapsedSec = (performance.now() - started) / 1000;

const sorted = [...lat].sort((a, b) => a - b);
const percentile = (q) =>
  sorted.length
    ? sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * q))].toFixed(0)
    : 'n/a';
const maxLatency = sorted.length ? sorted[sorted.length - 1].toFixed(0) : 'n/a';

const reconciliation = await call('GET', '/admin/reconcile', admin);
const issues = reconciliation.body?.issues;
const prestigeIssues = reconciliation.body?.prestigeIssues;
if (reconciliation.status !== 200 || !Array.isArray(issues) || !Array.isArray(prestigeIssues)) {
  note('admin_reconcile:' + reconciliation.status);
}

console.log(
  `игроков: ${N}, запросов: ${lat.length}, время: ${elapsedSec.toFixed(1)} с (${(lat.length / Math.max(elapsedSec, 0.001)).toFixed(0)} запросов/с)`,
);
console.log(
  `задержка, мс: p50=${percentile(0.5)} p95=${percentile(0.95)} p99=${percentile(0.99)} max=${maxLatency}`,
);
console.log('непредвиденные ошибки:', JSON.stringify(errs));
console.log('расхождения ledger:', Array.isArray(issues) ? issues.length : 'проверка не выполнена');
console.log(
  'расхождения престижа:',
  Array.isArray(prestigeIssues) ? prestigeIssues.length : 'проверка не выполнена',
);

if (
  Object.keys(errs).length ||
  !Array.isArray(issues) ||
  !Array.isArray(prestigeIssues) ||
  issues.length ||
  prestigeIssues.length
) {
  process.exitCode = 1;
}
