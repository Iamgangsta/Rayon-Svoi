import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  BUILDABLE_CELLS,
  CELL_PRICE_BASE,
  CELL_PRICE_STEP,
  EXCLUDED_CELLS,
  PURCHASABLE_CELLS,
  START_CELLS,
  cellIndex,
  isBuildableCell,
} from '@rayon/shared';
import {
  HAS_DB,
  call,
  closeApp,
  db,
  finishBuilds,
  getApp,
  grant,
  login,
  onboarded,
  op,
  resetDb,
  sql,
} from './helpers';

/** Двор 8x8: закрытые клетки покупаются за рубли; всё проверяет сервер */
describe.skipIf(!HAS_DB)('покупка клеток двора (интеграционные)', () => {
  let app: Awaited<ReturnType<typeof getApp>>;
  let admin: Awaited<ReturnType<typeof login>>;
  let n = 800;

  beforeAll(async () => {
    app = await getApp();
  });
  afterAll(closeApp);
  beforeEach(async () => {
    await resetDb();
    admin = await login(app, 1, 'Админ');
  });

  const state = async (p: { token: string }) => (await call(app, 'GET', '/me/state', p.token)).body;
  const unlock = (p: any, cell: unknown, operationId: string = op()) =>
    call(app, 'POST', '/cells/unlock', p.token, { cell, operationId });
  const build = (p: any, type: string, cell: number) =>
    call(app, 'POST', '/buildings/build', p.token, { cell, type, operationId: op() });
  const rubles = async (p: any) =>
    (await sql(`SELECT rubles FROM wallets WHERE user_id=$1`, [p.id]))[0].rubles as number;
  const ledgerCount = async (p: any) =>
    (await sql(`SELECT count(*)::int n FROM ledger WHERE user_id=$1`, [p.id]))[0].n as number;
  const rich = (p: any) => grant(app, admin.token, p.id, 'rubles', 300000);

  // клетки рядом с центром (центр — строки и столбцы 2..5)
  const NEAR = cellIndex(1, 3); // над центром
  const NEAR2 = cellIndex(1, 4);

  it('новый район: 16 свободных клеток, купленных нет, цена первой клетки из конфигурации', async () => {
    const p = await onboarded(app, n++);
    const st = await state(p);
    expect(st.district.purchasedCells).toEqual([]);
    expect(st.district.nextCellPrice).toEqual({ rubles: CELL_PRICE_BASE });
    expect(START_CELLS.length).toBe(16);
    // у нового района поле сразу 8x8
    expect((await sql(`SELECT grid_size FROM districts WHERE user_id=$1`, [p.id]))[0].grid_size).toBe(8);
  });

  it('покупка соседней клетки: списывается ровно цена, клетка открыта, на ней можно строить', async () => {
    const p = await onboarded(app, n++);
    const before = await rubles(p);
    const ledgerBefore = await ledgerCount(p);
    expect((await build(p, 'kiosk', NEAR)).body.error).toBe('cell_locked');

    const r = await unlock(p, NEAR);
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body.district.purchasedCells).toEqual([NEAR]);
    expect(r.body.district.nextCellPrice).toEqual({ rubles: CELL_PRICE_BASE + CELL_PRICE_STEP });
    expect(await rubles(p)).toBe(before - CELL_PRICE_BASE);
    expect(await ledgerCount(p)).toBe(ledgerBefore + 1);
    expect(
      (await sql(`SELECT delta, reason FROM ledger WHERE user_id=$1 ORDER BY id DESC LIMIT 1`, [p.id]))[0],
    ).toEqual({ delta: -CELL_PRICE_BASE, reason: `cell:${NEAR}` });

    const b = await build(p, 'kiosk', NEAR);
    expect(b.status, JSON.stringify(b.body)).toBe(200);
    // покупка сохраняется: после перезапроса состояния клетка по-прежнему открыта
    expect((await state(p)).district.purchasedCells).toEqual([NEAR]);
  });

  it('цена растёт с каждой купленной клеткой; цепочкой можно дойти до края строительной зоны', async () => {
    const p = await onboarded(app, n++);
    await rich(p);
    const path = [cellIndex(1, 2), cellIndex(0, 2), cellIndex(0, 3)];
    const start = await rubles(p);
    let spent = 0;
    for (let i = 0; i < path.length; i++) {
      const price = CELL_PRICE_BASE + CELL_PRICE_STEP * i;
      const r = await unlock(p, path[i]);
      expect(r.status, `клетка ${path[i]}: ${JSON.stringify(r.body)}`).toBe(200);
      spent += price;
      expect(await rubles(p)).toBe(start - spent);
    }
    const st = await state(p);
    expect(st.district.purchasedCells.sort((a: number, b: number) => a - b)).toEqual(
      [...path].sort((a, b) => a - b),
    );
    const edge = await build(p, 'kiosk', path[path.length - 1]);
    expect(edge.status, JSON.stringify(edge.body)).toBe(200);
  });

  it('нельзя купить клетку не рядом с открытой: нет списания, нет записи в ledger', async () => {
    const p = await onboarded(app, n++);
    await rich(p);
    const before = await rubles(p);
    const ledgerBefore = await ledgerCount(p);
    for (const cell of [0, cellIndex(1, 1), cellIndex(6, 6), 63, cellIndex(0, 3)]) {
      const r = await unlock(p, cell);
      expect(r.status, `клетка ${cell}`).toBe(400);
      // клетка на объекте двора отклоняется как «исключена», остальные — как «не рядом с открытой»
      expect(r.body.error, `клетка ${cell}`).toBe(isBuildableCell(cell) ? 'cell_not_adjacent' : 'cell_excluded');
    }
    expect(await rubles(p)).toBe(before);
    expect(await ledgerCount(p)).toBe(ledgerBefore);
    expect((await state(p)).district.purchasedCells).toEqual([]);
  });

  it('уже открытую клетку (стартовую или купленную) купить повторно нельзя', async () => {
    const p = await onboarded(app, n++);
    await rich(p);
    const start = await unlock(p, START_CELLS[0]);
    expect(start.body.error).toBe('cell_already_open');
    expect((await unlock(p, NEAR)).status).toBe(200);
    const before = await rubles(p);
    const again = await unlock(p, NEAR);
    expect(again.body.error).toBe('cell_already_open');
    expect(await rubles(p)).toBe(before);
  });

  it('не хватает рублей: отказ, баланс и список клеток не меняются', async () => {
    const p = await onboarded(app, n++);
    await sql(`UPDATE wallets SET rubles=$2 WHERE user_id=$1`, [p.id, CELL_PRICE_BASE - 1]);
    const r = await unlock(p, NEAR);
    expect(r.status).toBe(400);
    expect(r.body.error).toBe('not_enough_resources');
    expect(await rubles(p)).toBe(CELL_PRICE_BASE - 1);
    expect((await state(p)).district.purchasedCells).toEqual([]);
    // повтор той же команды после пополнения проходит (прежняя не «залипла» как выполненная)
    await sql(`UPDATE wallets SET rubles=$2 WHERE user_id=$1`, [p.id, CELL_PRICE_BASE]);
    expect((await unlock(p, NEAR)).status).toBe(200);
    expect(await rubles(p)).toBe(0);
  });

  it('повтор с тем же operationId и 10 параллельных одинаковых запросов списывают один раз', async () => {
    const p = await onboarded(app, n++);
    await rich(p);
    const before = await rubles(p);
    const id = op();
    const first = await unlock(p, NEAR, id);
    const dup = await unlock(p, NEAR, id);
    expect(first.status).toBe(200);
    expect(dup.status).toBe(200);
    expect(await rubles(p)).toBe(before - CELL_PRICE_BASE);

    const id2 = op();
    const rs = await Promise.all(Array.from({ length: 10 }, () => unlock(p, NEAR2, id2)));
    expect(rs.every((r) => r.status === 200)).toBe(true);
    expect(await rubles(p)).toBe(before - 2 * CELL_PRICE_BASE - CELL_PRICE_STEP);
    expect((await state(p)).district.purchasedCells.length).toBe(2);
  });

  it('10 параллельных запросов на одну клетку с разными operationId: куплена один раз, списано один раз', async () => {
    const p = await onboarded(app, n++);
    await rich(p);
    const before = await rubles(p);
    const rs = await Promise.all(Array.from({ length: 10 }, () => unlock(p, NEAR)));
    expect(rs.filter((r) => r.status === 200).length).toBe(1);
    expect(rs.filter((r) => r.body.error === 'cell_already_open').length).toBe(9);
    expect(await rubles(p)).toBe(before - CELL_PRICE_BASE);
    expect((await sql(`SELECT count(*)::int n FROM district_cells`))[0].n).toBe(1);
    const rec = await call(app, 'GET', '/admin/reconcile', admin.token);
    expect(rec.body.issues).toEqual([]);
  });

  it('лишние поля (цена, список клеток, уровень) и неверные номера отклоняются, ничего не меняется', async () => {
    const p = await onboarded(app, n++);
    await rich(p);
    const before = await rubles(p);
    for (const extra of [{ price: 1 }, { rubles: 0 }, { purchasedCells: [0] }, { level: 9 }]) {
      const r = await call(app, 'POST', '/cells/unlock', p.token, {
        cell: NEAR,
        operationId: op(),
        ...extra,
      });
      expect(r.status, JSON.stringify(extra)).toBe(400);
    }
    for (const cell of [-1, 64, 999, 1.5, '19', null, undefined]) {
      expect((await unlock(p, cell)).status, String(cell)).toBe(400);
    }
    expect(await rubles(p)).toBe(before);
    expect((await state(p)).district.purchasedCells).toEqual([]);
    // без входа — нельзя
    const anon = await call(app, 'POST', '/cells/unlock', undefined, { cell: NEAR, operationId: op() });
    expect(anon.status).toBe(401);
  });

  it('у чужого района купленные клетки свои: покупка одного игрока другого не открывает', async () => {
    const a = await onboarded(app, n++);
    const b = await onboarded(app, n++);
    await rich(a);
    expect((await unlock(a, NEAR)).status).toBe(200);
    expect((await state(b)).district.purchasedCells).toEqual([]);
    expect((await build(b, 'kiosk', NEAR)).body.error).toBe('cell_locked');
    // соперник видит закрытую территорию так же, как владелец
    const did = (await state(a)).district.id;
    const view = await call(app, 'GET', `/rivals/${did}`, b.token);
    expect(view.status).toBe(200);
    expect(view.body.district.purchasedCells).toEqual([NEAR]);
  });

  it('можно купить все закрытые строительные клетки; исключённые остаются недоступными; потом цены нет', async () => {
    const p = await onboarded(app, n++);
    await grant(app, admin.token, p.id, 'rubles', 1_000_000);
    const bought = new Set<number>(START_CELLS);
    let count = 0;
    let progress = true;
    while (progress) {
      progress = false;
      for (let c = 0; c < 64; c++) {
        if (bought.has(c) || !isBuildableCell(c)) continue; // исключённые клетки купить нельзя
        const nb = [c - 8, c + 8, c % 8 ? c - 1 : -1, c % 8 < 7 ? c + 1 : -1];
        if (!nb.some((x) => x >= 0 && x < 64 && bought.has(x))) continue;
        // лимит частоты запросов не должен мешать самому тесту
        (await import('../src/ratelimit')).resetRateLimits();
        const r = await unlock(p, c);
        expect(r.status, `клетка ${c}: ${JSON.stringify(r.body)}`).toBe(200);
        bought.add(c);
        count++;
        progress = true;
      }
    }
    expect(count).toBe(PURCHASABLE_CELLS);
    const st = await state(p);
    expect(st.district.purchasedCells.length).toBe(PURCHASABLE_CELLS);
    expect(st.district.nextCellPrice).toBeNull();
    // всё купленное — это ровно строительная зона; клетки на объектах двора так и остались закрытыми
    expect([...bought].sort((a, b) => a - b)).toEqual([...BUILDABLE_CELLS]);
    for (const c of EXCLUDED_CELLS) expect(st.district.purchasedCells).not.toContain(c);
    const r = await unlock(p, BUILDABLE_CELLS[BUILDABLE_CELLS.length - 1]);
    expect(r.status).toBe(400);
    expect(r.body.error).toBe('cell_already_open');
    expect((await unlock(p, 0)).body.error).toBe('cell_excluded');
    const rec = await call(app, 'GET', '/admin/reconcile', admin.token);
    expect(rec.body.issues).toEqual([]);
  });

  // ---------- переезд со старого поля 6x6 ----------
  describe('переезд районов со старого поля 6x6 на 8x8', () => {
    /** Превращает свежий район в «старый»: поле 6x6, здания в старых номерах клеток */
    async function makeLegacy(p: any, cells: { cell: number; type: string }[], prestige = 0) {
      const d = (await sql(`SELECT id FROM districts WHERE user_id=$1`, [p.id]))[0].id as number;
      await sql(`DELETE FROM district_cells WHERE district_id=$1`, [d]);
      await sql(`DELETE FROM buildings WHERE district_id=$1`, [d]);
      for (const b of cells) {
        await sql(`INSERT INTO buildings(district_id, cell, type, level) VALUES ($1,$2,$3,1)`, [
          d,
          b.cell,
          b.type,
        ]);
      }
      await sql(`UPDATE districts SET grid_size=6, prestige=$2 WHERE id=$1`, [d, prestige]);
      return d;
    }
    const migrate = async () => (await import('../src/db')).migrate();
    const cellsOf = async (d: number) =>
      (await sql(`SELECT cell FROM buildings WHERE district_id=$1 ORDER BY cell`, [d])).map(
        (r: any) => r.cell as number,
      );

    it('здания остаются на своих местах (центр сдвигается на 1), занятые клетки вне центра сохраняются бесплатно', async () => {
      const p = await onboarded(app, n++);
      // старые клетки: 7 = (1,1), 14 = (2,2), 0 = угол, 35 = противоположный угол
      const d = await makeLegacy(p, [
        { cell: 7, type: 'kiosk' },
        { cell: 14, type: 'garage' },
        { cell: 0, type: 'bench' },
        { cell: 35, type: 'bench' },
      ]);
      await migrate();
      expect(await cellsOf(d)).toEqual([9, 18, 27, 54]); // (1,1), (2,2), (3,3), (6,6)
      expect(
        (await sql(`SELECT grid_size FROM districts WHERE id=$1`, [d]))[0].grid_size,
      ).toBe(8);
      const legacy = await sql(`SELECT cell, source FROM district_cells WHERE district_id=$1 ORDER BY cell`, [d]);
      expect(legacy).toEqual([
        { cell: 9, source: 'legacy' },
        { cell: 54, source: 'legacy' },
      ]);
      // игрок ничего не терял и ничего не платил: цена следующей клетки — базовая
      const st = await state(p);
      expect(st.district.purchasedCells).toEqual([9, 54]);
      expect(st.district.nextCellPrice).toEqual({ rubles: CELL_PRICE_BASE });
      expect(st.district.buildings.map((b: any) => b.cell).sort((a: number, b: number) => a - b)).toEqual([
        9, 18, 27, 54,
      ]);
    });

    it('повторный запуск миграции ничего не меняет', async () => {
      const p = await onboarded(app, n++);
      const d = await makeLegacy(p, [
        { cell: 7, type: 'kiosk' },
        { cell: 0, type: 'bench' },
      ]);
      await migrate();
      const once = await cellsOf(d);
      await migrate();
      await migrate();
      expect(await cellsOf(d)).toEqual(once);
      expect(
        (await sql(`SELECT count(*)::int n FROM district_cells WHERE district_id=$1`, [d]))[0].n,
      ).toBe(1);
    });

    it('район 3-го уровня и выше сохраняет всё прежнее поле 6x6: 20 клеток вне центра открыты бесплатно', async () => {
      const p = await onboarded(app, n++);
      const d = await makeLegacy(p, [{ cell: 7, type: 'kiosk' }], 47);
      await migrate();
      const rows = await sql(`SELECT cell, source FROM district_cells WHERE district_id=$1`, [d]);
      expect(rows.length).toBe(20);
      expect(rows.every((r: any) => r.source === 'legacy')).toBe(true);
      const st = await state(p);
      expect(st.district.purchasedCells.length).toBe(20);
      // бесплатно открытые клетки цену следующей покупки не поднимают
      expect(st.district.nextCellPrice).toEqual({ rubles: CELL_PRICE_BASE });
      await grant(app, admin.token, p.id, 'rubles', 5000);
      await grant(app, admin.token, p.id, 'materials', 5000);
      // клетка 9 при переезде открыта по-старому, но лежит на объекте двора: строить на ней нельзя
      expect((await build(p, 'kiosk', 9)).body.error).toBe('cell_excluded');
      // а прежняя клетка на плитке (1,2) по-прежнему открыта и доступна для стройки
      const b = await build(p, 'kiosk', 10);
      expect(b.status, JSON.stringify(b.body)).toBe(200);
      // клетки за пределами старого поля закрыты и покупаются как обычно, но только рядом с открытыми
      expect((await build(p, 'kiosk', 2)).body.error).toBe('cell_locked');
      expect((await unlock(p, 0)).body.error).toBe('cell_excluded'); // угол лежит на объекте двора
      expect((await unlock(p, 2)).status).toBe(200); // (0,2) граничит с открытой (1,2)
      await finishBuilds(p.id);
    });

    it('миграция не трогает районы, которые уже на поле 8x8', async () => {
      const p = await onboarded(app, n++);
      await grant(app, admin.token, p.id, 'rubles', 5000);
      await build(p, 'kiosk', START_CELLS[0]);
      const d = (await sql(`SELECT id FROM districts WHERE user_id=$1`, [p.id]))[0].id as number;
      const before = await cellsOf(d);
      await (await db()).query('SELECT 1');
      await migrate();
      expect(await cellsOf(d)).toEqual(before);
    });
  });

  // ---------- клетки на объектах двора ----------
  describe('исключённые клетки (объекты окружения)', () => {
    const noLimit = async () => (await import('../src/ratelimit')).resetRateLimits();

    it('ни одну исключённую клетку нельзя купить: отказ, ни списания, ни записи в базе', async () => {
      const p = await onboarded(app, n++);
      await rich(p);
      const before = await rubles(p);
      const ledgerBefore = await ledgerCount(p);
      for (const c of EXCLUDED_CELLS) {
        await noLimit();
        const r = await unlock(p, c);
        expect(r.status, `клетка ${c}`).toBe(400);
        expect(r.body.error, `клетка ${c}`).toBe('cell_excluded');
      }
      expect(await rubles(p)).toBe(before);
      expect(await ledgerCount(p)).toBe(ledgerBefore);
      expect((await sql(`SELECT count(*)::int n FROM district_cells`))[0].n).toBe(0);
    });

    it('на исключённой клетке нельзя строить, даже если все соседи куплены; нет здания, нет списания', async () => {
      const p = await onboarded(app, n++);
      await grant(app, admin.token, p.id, 'rubles', 1_000_000);
      await grant(app, admin.token, p.id, 'materials', 1_000_000);
      for (const c of BUILDABLE_CELLS.filter((x) => !START_CELLS.includes(x))) {
        // покупаем всю строительную зону; несколько исключённых клеток окажутся «окружены» купленными
        await noLimit();
        if (canBuyNow(c)) await unlock(p, c);
      }
      const before = await rubles(p);
      for (const c of EXCLUDED_CELLS) {
        await noLimit();
        const r = await build(p, 'kiosk', c);
        expect(r.status, `клетка ${c}`).toBe(400);
        expect(r.body.error, `клетка ${c}`).toBe('cell_excluded');
      }
      expect((await sql(`SELECT count(*)::int n FROM buildings`))[0].n).toBe(0);
      expect(await rubles(p)).toBe(before);
      // а на строительной клетке тот же запрос проходит
      expect((await build(p, 'kiosk', START_CELLS[0])).status).toBe(200);
    });

    /** покупка по цепочке без лишних запросов: клетка пока не куплена и граничит с открытой */
    const owned = new Set<number>(START_CELLS);
    const canBuyNow = (c: number) => {
      const i = Math.floor(c / 8);
      const j = c % 8;
      const nb = [i > 0 ? c - 8 : -1, i < 7 ? c + 8 : -1, j > 0 ? c - 1 : -1, j < 7 ? c + 1 : -1];
      const ok = !owned.has(c) && nb.some((x) => x >= 0 && owned.has(x));
      if (ok) owned.add(c);
      return ok;
    };

    it('обойти запрет нельзя: повтор с тем же operationId, 10 параллельных запросов, ручная строка в базе', async () => {
      const p = await onboarded(app, n++);
      await grant(app, admin.token, p.id, 'rubles', 100_000);
      await grant(app, admin.token, p.id, 'materials', 100_000);
      const ex = EXCLUDED_CELLS[0];
      const before = await rubles(p);
      const id = op();
      for (let k = 0; k < 2; k++) expect((await unlock(p, ex, id)).body.error).toBe('cell_excluded');
      const rs = await Promise.all(Array.from({ length: 10 }, () => unlock(p, ex)));
      expect(rs.every((r) => r.status === 400 && r.body.error === 'cell_excluded')).toBe(true);
      const bs = await Promise.all(Array.from({ length: 10 }, () => build(p, 'kiosk', ex)));
      expect(bs.every((r) => r.status === 400 && r.body.error === 'cell_excluded')).toBe(true);
      // даже если строка «клетка куплена» каким-то образом попала в базу (старая версия, ручная правка), строить нельзя
      const d = (await sql(`SELECT id FROM districts WHERE user_id=$1`, [p.id]))[0].id as number;
      await sql(`INSERT INTO district_cells(district_id, cell, source) VALUES ($1,$2,'legacy')`, [d, ex]);
      expect((await build(p, 'kiosk', ex)).body.error).toBe('cell_excluded');
      expect((await state(p)).district.buildings.length).toBe(0);
      expect(await rubles(p)).toBe(before);
    });

    it('уже стоящие на такой клетке здания не пропадают: они остаются в состоянии и работают', async () => {
      const p = await onboarded(app, n++);
      const ex = EXCLUDED_CELLS[EXCLUDED_CELLS.length - 1];
      const d = (await sql(`SELECT id FROM districts WHERE user_id=$1`, [p.id]))[0].id as number;
      await sql(`INSERT INTO buildings(district_id, cell, type, level) VALUES ($1,$2,'kiosk',1)`, [d, ex]);
      const st = await state(p);
      expect(st.district.buildings.map((b: any) => b.cell)).toContain(ex);
      // одно здание на клетку: второе туда не поставить в любом случае
      expect((await build(p, 'garage', ex)).status).toBe(400);
      expect((await sql(`SELECT count(*)::int n FROM buildings`))[0].n).toBe(1);
    });
  });
});
