import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  BUILDABLE_CELLS,
  EXCLUDED_CELLS,
  cellUnlocked,
  isBuildableCell,
} from '@rayon/shared';
import {
  HAS_DB,
  call,
  closeApp,
  getApp,
  login,
  onboarded,
  op,
  resetDb,
  sql,
} from './helpers';

describe.skipIf(!HAS_DB)('строительная зона двора 8×8 (интеграционные)', () => {
  let app: Awaited<ReturnType<typeof getApp>>;
  let n = 800;

  beforeAll(async () => {
    app = await getApp();
  });
  afterAll(closeApp);
  beforeEach(resetDb);

  const state = async (p: { token: string }) =>
    (await call(app, 'GET', '/me/state', p.token)).body;

  it('вся внутренняя строительная зона открыта сразу; список купленных клеток пуст', async () => {
    const p = await onboarded(app, n++);
    const st = await state(p);

    expect(st.district.purchasedCells).toEqual([]);
    expect(BUILDABLE_CELLS).toHaveLength(36);
    expect(EXCLUDED_CELLS).toHaveLength(28);
    for (const cell of BUILDABLE_CELLS) {
      expect(isBuildableCell(cell)).toBe(true);
      expect(cellUnlocked(cell, [])).toBe(true);
    }
    for (const cell of EXCLUDED_CELLS) {
      expect(isBuildableCell(cell)).toBe(false);
      expect(cellUnlocked(cell, [])).toBe(false);
    }
  });

  it('покупка уже открытой строительной клетки не списывает ресурсы', async () => {
    const p = await onboarded(app, n++);
    const before = (await sql('SELECT rubles, materials FROM wallets WHERE user_id=$1', [p.id]))[0];
    const ledgerBefore = (await sql('SELECT count(*)::int n FROM ledger WHERE user_id=$1', [p.id]))[0].n;

    const r = await call(app, 'POST', '/cells/unlock', p.token, {
      cell: BUILDABLE_CELLS[0],
      operationId: op(),
    });

    expect(r.status).toBe(400);
    expect(r.body.error).toBe('cell_already_open');
    expect((await sql('SELECT rubles, materials FROM wallets WHERE user_id=$1', [p.id]))[0]).toEqual(before);
    expect((await sql('SELECT count(*)::int n FROM ledger WHERE user_id=$1', [p.id]))[0].n).toBe(ledgerBefore);
    expect((await state(p)).district.purchasedCells).toEqual([]);
  });

  it('исключённые края и углы нельзя открыть или использовать для строительства', async () => {
    const p = await onboarded(app, n++);
    const cell = EXCLUDED_CELLS[0];

    const unlock = await call(app, 'POST', '/cells/unlock', p.token, {
      cell,
      operationId: op(),
    });
    expect(unlock.status).toBe(400);
    expect(unlock.body.error).toBe('cell_excluded');

    const build = await call(app, 'POST', '/buildings/build', p.token, {
      cell,
      type: 'kiosk',
      operationId: op(),
    });
    expect(build.status).toBe(400);
    expect(build.body.error).toBe('cell_excluded');
    expect((await state(p)).district.buildings).toHaveLength(0);
  });

  it('на открытой строительной площадке можно строить без покупки клетки', async () => {
    const p = await onboarded(app, n++);
    const r = await call(app, 'POST', '/buildings/build', p.token, {
      cell: 9,
      type: 'kiosk',
      operationId: op(),
    });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect((await state(p)).district.purchasedCells).toEqual([]);
  });
});
