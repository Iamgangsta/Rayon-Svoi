// Нагрузочный прогон: N игроков одновременно проходят онбординг, строят, собирают, смотрят рейтинг и соперников.
// Запуск: API_URL=http://localhost:3000 PLAYERS=200 node scripts/load-test.mjs  (сервер с DEV_AUTH=true, админ dev:1)
import { randomUUID } from 'node:crypto';
const API = process.env.API_URL || 'http://localhost:3000';
const N = Number(process.env.PLAYERS || 200);
const lat = [];
async function call(method, path, token, body) {
  const t0 = performance.now();
  const r = await fetch(API + path, {
    method,
    headers: {
      'content-type': 'application/json',
      ...(token ? { authorization: 'Bearer ' + token } : {}),
    },
    body: body ? JSON.stringify(body) : method === 'GET' ? undefined : '{}',
  });
  lat.push(performance.now() - t0);
  return { status: r.status, body: await r.json().catch(() => ({})) };
}
const errs = {};
const note = (k) => (errs[k] = (errs[k] ?? 0) + 1);
const admin = (await call('POST', '/auth/telegram', null, { dev: { id: 1, name: 'Админ' } })).body
  .token;
const base = 50000 + Math.floor(Math.random() * 40000);

async function player(i) {
  const id = base + i;
  const a = (await call('POST', '/auth/telegram', null, { dev: { id, name: 'Нагрузка ' + id } }))
    .body;
  const t = a.token;
  const r1 = await call('POST', '/district', t, {
    name: 'Район' + id,
    emblem: '🦅',
    color: '#e74c3c',
  });
  if (r1.status !== 200) return note('district:' + r1.status);
  const r2 = await call('POST', '/gang', t, { name: 'Банда' + id, emblem: '🐺', motto: '' });
  if (r2.status !== 200) return note('gang:' + r2.status);
  const cells = [7, 8, 9, 10, 13, 14];
  const ops = [
    call('POST', '/buildings/build', t, {
      cell: cells[0],
      type: 'kiosk',
      operationId: randomUUID(),
    }),
    call('POST', '/buildings/build', t, {
      cell: cells[1],
      type: 'garage',
      operationId: randomUUID(),
    }),
    call('POST', '/buildings/build', t, {
      cell: cells[2],
      type: 'garage',
      operationId: randomUUID(),
    }), // не хватит ресурсов — ожидаемо
    call('POST', '/quests/t_district/claim', t, { operationId: randomUUID() }),
    call('POST', '/quests/t_district/claim', t, { operationId: randomUUID() }), // дубль — ожидаемо 400
    call('GET', '/leaderboard?type=gangs', t),
    call('GET', '/me/state', t),
  ];
  const res = await Promise.all(ops);
  res.forEach((x, k) => {
    if (x.status >= 500) note('5xx:' + k);
  });
  const did = r1.body.district.id;
  const rv = await call('GET', `/rivals/${did}`, t);
  if (rv.status !== 200) note('rival:' + rv.status);
  const s = await call('GET', '/rivals/search?q=' + encodeURIComponent('Район' + id), t);
  if (s.status !== 200) note('search:' + s.status);
}

const t0 = performance.now();
await Promise.all(Array.from({ length: N }, (_, i) => player(i)));
const total = (performance.now() - t0) / 1000;
lat.sort((a, b) => a - b);
const maxLat = lat[lat.length - 1];
const p = (q) => lat[Math.min(lat.length - 1, Math.floor(lat.length * q))].toFixed(0);
const rec = (await call('GET', '/admin/reconcile', admin)).body;
console.log(
  `игроков: ${N}, запросов: ${lat.length}, время: ${total.toFixed(1)} с (${(lat.length / total).toFixed(0)} запр/с)`,
);
console.log(`задержка, мс: p50=${p(0.5)} p95=${p(0.95)} p99=${p(0.99)} max=${maxLat.toFixed(0)}`);
console.log('непредвиденные ошибки:', JSON.stringify(errs));
console.log('сверка ledger, расхождений:', rec.issues.length);
process.exit(rec.issues.length || Object.keys(errs).length ? 1 : 0);
