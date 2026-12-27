// Безопасный нагрузочный прогон для ИЗОЛИРОВАННОЙ тестовой среды.
// Локально: LOAD_TEST_CONFIRM=LOCAL PLAYERS=200 pnpm load
// Удалённый staging: LOAD_TEST_ENV=staging LOAD_TEST_ALLOWED_HOST=staging.example.com
//   LOAD_TEST_CONFIRM=STAGING:staging.example.com API_URL=https://staging.example.com PLAYERS=200 pnpm load
// Требуются NODE_ENV=development/test, DEV_AUTH=true, ADMIN_TG_IDS содержит dev:1,
// PostgreSQL и Redis. Созданные тестовые аккаунты/районы/банды остаются в БД.

import { randomUUID } from 'node:crypto';

const API = process.env.API_URL || 'http://localhost:3000';
const N = Number(process.env.PLAYERS || 200);
const parsed = new URL(API);
const hostname = parsed.hostname.toLowerCase();
const loopback = ['localhost', '127.0.0.1', '::1'].includes(hostname);
const confirmation = process.env.LOAD_TEST_CONFIRM || '';

if (!['http:', 'https:'].includes(parsed.protocol)) {
  throw new Error('API_URL должен использовать http или https');
}
if (parsed.username || parsed.password || parsed.search || parsed.hash) {
  throw new Error('API_URL не должен содержать логин, пароль, query или hash');
}
if (!Number.isInteger(N) || N < 1 || N > 200) {
  throw new Error('PLAYERS должен быть целым числом от 1 до 200. Для следующего этапа будет отдельный прогон.');
}
if (loopback) {
  if (confirmation !== 'LOCAL') {
    throw new Error('Локальный прогон требует LOAD_TEST_CONFIRM=LOCAL');
  }
} else {
  if (
    process.env.LOAD_TEST_ENV !== 'staging' ||
    process.env.LOAD_TEST_ALLOWED_HOST?.toLowerCase() !== hostname ||
    confirmation !== `STAGING:${hostname}`
  ) {
    throw new Error(
      'Удалённый прогон разрешён только с явным staging allowlist: LOAD_TEST_ENV=staging, LOAD_TEST_ALLOWED_HOST=<точный hostname>, LOAD_TEST_CONFIRM=STAGING:<точный hostname>',
    );
  }
  if (parsed.protocol !== 'https:') {
    throw new Error('Удалённая тестовая среда должна использовать HTTPS');
  }
}

const latencies = [];
const errors = [];
let requestCount = 0;

async function call(label, method, path, token, body) {
  const started = performance.now();
  requestCount += 1;
  try {
    const response = await fetch(new URL(path, API), {
      method,
      headers: {
        'content-type': 'application/json',
        ...(token ? { authorization: 'Bearer ' + token } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(20_000),
    });
    const elapsed = performance.now() - started;
    latencies.push(elapsed);
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) errors.push({ label, status: response.status, code: payload.code });
    return { status: response.status, body: payload };
  } catch (error) {
    const elapsed = performance.now() - started;
    latencies.push(elapsed);
    errors.push({ label, error: error instanceof Error ? error.message : String(error) });
    return { status: 0, body: {} };
  }
}

function requireOk(result, label) {
  if (result.status !== 200) {
    throw new Error(`${label}: ожидался HTTP 200, получен ${result.status}`);
  }
  return result.body;
}

function percentile(values, q) {
  if (!values.length) return 0;
  return values[Math.min(values.length - 1, Math.floor((values.length - 1) * q))];
}

console.log(`Цель: ${API}; игроков: ${N}; режим: ${loopback ? 'local' : 'staging'}`);
const health = requireOk(await call('health', 'GET', '/health'), 'Health check');
if (health.dependencies?.postgres !== true || health.dependencies?.redis !== true) {
  throw new Error('Перед тестом должны быть доступны PostgreSQL и Redis; нагрузка не запускалась.');
}

// DEV_AUTH-проверка и административный доступ выполняются до создания тестовых записей.
// В production DEV_AUTH отключён, поэтому прогон остановится на этом шаге.
const adminAuth = requireOk(
  await call('admin-auth', 'POST', '/auth/telegram', null, {
    dev: { id: 1, name: 'Нагрузочный администратор' },
  }),
  'Dev admin auth',
);
if (!adminAuth.token) throw new Error('Сервер не выдал dev admin token; нагрузка не запускалась.');
const adminToken = adminAuth.token;

const before = requireOk(
  await call('reconcile-before', 'GET', '/admin/reconcile', adminToken),
  'Предварительная сверка экономики',
);
if (!Array.isArray(before.issues) || !Array.isArray(before.prestigeIssues)) {
  throw new Error('Неожиданный формат /admin/reconcile; нагрузка не запускалась.');
}
if (before.issues.length || before.prestigeIssues.length) {
  throw new Error(
    `В тестовой БД уже есть расхождения (ledger: ${before.issues.length}, prestige: ${before.prestigeIssues.length}); сначала разберите их.`,
  );
}

const runId = `${Date.now().toString(36)}-${randomUUID().slice(0, 8)}`;

async function player(index) {
  const id = `load-${runId}-${index}`;
  const auth = requireOk(
    await call(`player-${index}-auth`, 'POST', '/auth/telegram', null, {
      dev: { id, name: `Нагрузка ${index}` },
    }),
    `Авторизация игрока ${index}`,
  );
  if (!auth.token) throw new Error(`Игрок ${index}: токен не получен`);
  const token = auth.token;

  const district = requireOk(
    await call(`player-${index}-district`, 'POST', '/district', token, {
      name: `НГ${runId.replace(/[^a-z0-9]/gi, '').slice(-8)}${index}`,
      emblem: '🦅',
      color: '#e74c3c',
    }),
    `Создание района игрока ${index}`,
  );
  const districtId = district.district?.id;
  if (!districtId) throw new Error(`Игрок ${index}: сервер не вернул district.id`);

  requireOk(
    await call(`player-${index}-district-quest`, 'POST', '/quests/t_district/claim', token, {
      operationId: randomUUID(),
    }),
    `Награда за создание района игрока ${index}`,
  );
  requireOk(
    await call(`player-${index}-gang`, 'POST', '/gang', token, {
      name: `БН${runId.replace(/[^a-z0-9]/gi, '').slice(-8)}${index}`,
      emblem: '🐺',
      motto: '',
    }),
    `Создание банды игрока ${index}`,
  );

  // Параллельные чтения моделируют открытие основных экранов после онбординга.
  const reads = await Promise.all([
    call(`player-${index}-state`, 'GET', '/me/state', token),
    call(`player-${index}-leaderboard`, 'GET', '/leaderboard?type=gangs', token),
    call(`player-${index}-rival`, 'GET', `/rivals/${districtId}`, token),
    call(
      `player-${index}-search`,
      'GET',
      '/rivals/search?q=' + encodeURIComponent(`НГ${runId.replace(/[^a-z0-9]/gi, '').slice(-8)}${index}`),
      token,
    ),
  ]);
  reads.forEach((result, readIndex) => {
    if (result.status !== 200) {
      // Ошибка уже записана в call(); не продолжаем считать этот экран успешным.
      errors.push({ label: `player-${index}-read-${readIndex}`, status: result.status });
    }
  });
}

const started = performance.now();
const results = await Promise.allSettled(Array.from({ length: N }, (_, i) => player(i)));
results.forEach((result, index) => {
  if (result.status === 'rejected') {
    errors.push({
      label: `player-${index}-flow`,
      error: result.reason instanceof Error ? result.reason.message : String(result.reason),
    });
  }
});
const durationSec = (performance.now() - started) / 1000;

const after = requireOk(
  await call('reconcile-after', 'GET', '/admin/reconcile', adminToken),
  'Итоговая сверка экономики',
);
const newLedgerIssues = after.issues.length - before.issues.length;
const newPrestigeIssues = after.prestigeIssues.length - before.prestigeIssues.length;
if (newLedgerIssues !== 0 || newPrestigeIssues !== 0) {
  errors.push({ label: 'reconcile', newLedgerIssues, newPrestigeIssues });
}

latencies.sort((a, b) => a - b);
const p = (q) => percentile(latencies, q).toFixed(0);
const throughput = durationSec > 0 ? (requestCount / durationSec).toFixed(1) : '0';

console.log(`Игроков: ${N}; HTTP-запросов: ${requestCount}; время: ${durationSec.toFixed(1)} с; throughput: ${throughput} req/s`);
console.log(`Задержка запросов, мс: p50=${p(0.50)} p95=${p(0.95)} p99=${p(0.99)} max=${(latencies.at(-1) ?? 0).toFixed(0)}`);
console.log(`Ledger issues: ${after.issues.length}; prestige issues: ${after.prestigeIssues.length}`);
console.log(`Ошибки: ${errors.length}`);
if (errors.length) console.log(JSON.stringify(errors.slice(0, 50), null, 2));
console.log('Тестовые аккаунты и игровые данные не удаляются автоматически.');

process.exit(errors.length ? 1 : 0);
