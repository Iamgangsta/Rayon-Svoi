import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import type { StateDTO } from '@rayon/shared';

export const HAS_DB = !!process.env.TEST_DATABASE_URL;
if (HAS_DB && !/test/i.test(process.env.TEST_DATABASE_URL!)) {
  throw new Error(
    'TEST_DATABASE_URL должен содержать "test" в имени базы — защита от стирания боевых данных',
  );
}

let app: FastifyInstance | null = null;

export async function getApp() {
  if (app) return app;
  const { buildApp } = await import('../src/app');
  const { migrate } = await import('../src/db');
  await migrate();
  app = await buildApp();
  await app.ready();
  return app;
}

export async function closeApp() {
  if (!app) return;
  await app.close();
  const { pool } = await import('../src/db');
  await pool.end();
  app = null;
}

export async function db() {
  return (await import('../src/db')).pool;
}

export async function resetDb() {
  (await import('../src/ratelimit')).resetRateLimits();
  const pool = await db();
  await pool.query(
    `TRUNCATE users, player_profiles, wallets, operations, ledger, districts, buildings, gangs,
              quest_progress, events, chat_messages RESTART IDENTITY CASCADE`,
  );
}

export async function sql<T = any>(q: string, params: any[] = []): Promise<T[]> {
  const pool = await db();
  return (await pool.query(q, params)).rows as T[];
}

export const op = () => randomUUID();

export interface Res<T = any> {
  status: number;
  body: T;
}

export async function call<T = any>(
  a: FastifyInstance,
  method: 'GET' | 'POST' | 'PATCH',
  url: string,
  token?: string,
  body?: unknown,
): Promise<Res<T>> {
  const r = await a.inject({
    method,
    url,
    headers: token ? { authorization: `Bearer ${token}` } : {},
    payload: body as any,
  });
  let parsed: any = {};
  try {
    parsed = r.json();
  } catch {
    /* пустой ответ */
  }
  return { status: r.statusCode, body: parsed };
}

export interface Player {
  token: string;
  id: number;
  state: StateDTO;
}

export async function login(
  a: FastifyInstance,
  tg: number | string,
  name = `Игрок ${tg}`,
): Promise<Player> {
  const r = await call(a, 'POST', '/auth/telegram', undefined, { dev: { id: tg, name } });
  if (r.status !== 200) throw new Error(`login failed: ${JSON.stringify(r.body)}`);
  return { token: r.body.token, id: r.body.state.player.id, state: r.body.state };
}

const EMB = ['🦅', '🐺', '🦁', '🐻', '🔥', '💀', '⚡', '👑'];
const COL = [
  '#e74c3c',
  '#e67e22',
  '#f1c40f',
  '#2ecc71',
  '#1abc9c',
  '#3498db',
  '#9b59b6',
  '#ecf0f1',
];

/** Игрок с районом и бандой, готовый играть */
export async function onboarded(
  a: FastifyInstance,
  tg: number | string,
  district?: string,
  /** true — оставить новичка в обучении; по умолчанию обучение считается пройденным, чтобы тесты строили что угодно */
  opts: { tutorial?: boolean } = {},
): Promise<Player> {
  const p = await login(a, tg);
  const n = Number(String(tg).replace(/\D/g, '')) || 0;
  const r = await call(a, 'POST', '/district', p.token, {
    name: district ?? `Район ${tg}`,
    emblem: EMB[n % EMB.length],
    color: COL[n % COL.length],
  });
  if (r.status !== 200) throw new Error(`district failed: ${JSON.stringify(r.body)}`);
  const g = await call(a, 'POST', '/gang', p.token, {
    name: `Банда ${tg}`,
    emblem: EMB[(n + 1) % EMB.length],
    motto: '',
  });
  if (g.status !== 200) throw new Error(`gang failed: ${JSON.stringify(g.body)}`);
  if (!opts.tutorial) {
    await sql(`UPDATE player_profiles SET tutorial_stage=6 WHERE user_id=$1`, [p.id]);
  }
  return { ...p, state: g.body };
}

/**
 * Номер клетки по «старым» координатам двора 6x6 (строки и столбцы 1..4 — бывшая открытая область).
 * Поле теперь 8x8, прежний двор лежит в центре со сдвигом на 1, поэтому свободный центр 4x4 — те же 1..4.
 */
/** Тестовый слот здания 2×2: размещения не пересекаются; row=0 оставлен для проверки исключённого края. */
export const cellAt = (row: number, col: number) => {
  if (row === 0) return col; // верхний край поля — исключённая зона
  const slot = row === 3 && col === 3 ? 8 : (row - 1) * 4 + (col - 1);
  const slotRow = 1 + 2 * Math.floor(slot / 3);
  const slotCol = 1 + 2 * (slot % 3);
  return cellRC(slotRow, slotCol);
};
/** Девять непересекающихся площадок 2×2 внутри строительной зоны 6×6. */
export const BUILDING_TEST_CELLS = [9, 11, 13, 25, 27, 29, 41, 43, 45] as const;
/** Номер клетки на поле 8x8 напрямую (строки и столбцы 0..7; свободный центр — 2..5) */
export const cellRC = (row: number, col: number) => row * 8 + col;

/** Дать ресурсы через админа (dev:1) */
export async function grant(
  a: FastifyInstance,
  adminToken: string,
  userId: number,
  resource: string,
  amount: number,
) {
  let left = amount;
  while (left > 0) {
    const part = Math.min(left, 100000);
    const r = await call(a, 'POST', '/admin/grant', adminToken, { userId, resource, amount: part });
    if (r.status !== 200) throw new Error(JSON.stringify(r.body));
    left -= part;
  }
}

/** Мгновенно завершить все стройки игрока (перемотка времени в БД) */
export async function finishBuilds(userId: number) {
  await sql(
    `UPDATE buildings SET build_finish_at = now() - interval '1 second'
     WHERE build_finish_at IS NOT NULL AND district_id IN (SELECT id FROM districts WHERE user_id=$1)`,
    [userId],
  );
}

/** Построить здание и сразу достроить */
export async function buildNow(a: FastifyInstance, p: Player, type: string, cell: number) {
  const r = await call(a, 'POST', '/buildings/build', p.token, { cell, type, operationId: op() });
  if (r.status !== 200) throw new Error(`build ${type}: ${JSON.stringify(r.body)}`);
  await finishBuilds(p.id);
  return (await call(a, 'GET', '/me/state', p.token)).body as StateDTO;
}

/**
 * Тестовый «подъём района»: престиж считается только из зданий, поэтому поднять его через UPDATE нельзя
 * (и это правильно). Вместо этого вставляем готовые здания-«наполнители» в клетки 52–63 (12 шт., два нижних ряда поля 8x8):
 * бенчи уровня 2 дают 96 престижа (район 4), гаражи уровня 3 — 108.
 */
export const FILLER_FIRST_CELL = 52;
export async function boost(userId: number, type: 'bench' | 'garage' = 'bench') {
  const level = type === 'bench' ? 2 : 3;
  await unboost(userId);
  const d = (await sql(`SELECT id FROM districts WHERE user_id=$1`, [userId]))[0];
  for (let cell = FILLER_FIRST_CELL; cell < 64; cell++) {
    await sql(`INSERT INTO buildings(district_id, cell, type, level) VALUES ($1,$2,$3,$4)`, [
      d.id,
      cell,
      type,
      level,
    ]);
  }
}
export async function unboost(userId: number) {
  await sql(
    `DELETE FROM buildings WHERE cell >= $2 AND district_id IN (SELECT id FROM districts WHERE user_id=$1)`,
    [userId, FILLER_FIRST_CELL],
  );
}
