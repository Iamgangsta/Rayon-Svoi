import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  BUILDING_BY_ID,
  LIMITS,
  PRODUCTION,
  buildCost,
  productionPerHour,
  storageCapacity,
} from '@rayon/shared';
import {
  HAS_DB,
  boost,
  call,
  cellAt,
  closeApp,
  finishBuilds,
  getApp,
  grant,
  login,
  onboarded,
  op,
  resetDb,
  sql,
} from './helpers';

/** Задача №3: производство ресурсов, сбор, лимиты, улучшения, сохранение, защита */
describe.skipIf(!HAS_DB)('производство и сбор ресурсов (интеграционные)', () => {
  let app: Awaited<ReturnType<typeof getApp>>;
  let admin: Awaited<ReturnType<typeof login>>;
  let n = 900;

  beforeAll(async () => {
    app = await getApp();
  });
  afterAll(closeApp);
  beforeEach(async () => {
    await resetDb();
    admin = await login(app, 1, 'Админ');
  });

  const wallet = async (id: number) =>
    (await sql(`SELECT rubles, materials, authority FROM wallets WHERE user_id=$1`, [id]))[0];
  const state = async (p: { token: string }) => (await call(app, 'GET', '/me/state', p.token)).body;
  const bOf = (st: any, cell: number) => st.district.buildings.find((b: any) => b.cell === cell);

  /** Здание прямо в базе (ставит владелец сервера/тест, не игрок): готовое, с накоплением `hoursAgo` часов */
  async function seed(
    p: { id: number },
    type: string,
    cell: number,
    level: number,
    hoursAgo: number,
  ) {
    const d = (await sql(`SELECT id FROM districts WHERE user_id=$1`, [p.id]))[0];
    return (
      await sql(
        `INSERT INTO buildings(district_id, cell, type, level, last_collect_at)
         VALUES ($1,$2,$3,$4, now() - ($5 || ' minutes')::interval) RETURNING id`,
        [d.id, cell, type, level, String(Math.round(hoursAgo * 60))],
      )
    )[0].id as number;
  }
  const collect = (p: any, id: number, operationId = op()) =>
    call(app, 'POST', `/buildings/${id}/collect`, p.token, { operationId });
  const collectAll = (p: any, operationId = op()) =>
    call(app, 'POST', '/buildings/collect-all', p.token, { operationId });

  // ---------- конфигурация и данные здания ----------
  it('состояние здания содержит производство, лимит и время заполнения из конфигурации', async () => {
    const p = await onboarded(app, n++);
    await seed(p, 'kiosk', 7, 2, 1);
    await seed(p, 'bench', 8, 1, 1);
    const st = await state(p);
    const k = bOf(st, 7);
    expect(k.perHour).toEqual(PRODUCTION.kiosk[1].perHour);
    expect(k.capacity).toEqual(PRODUCTION.kiosk[1].capacity);
    // заполнится через capacity/rate часов после последнего сбора
    const expectMs = Date.parse(k.lastCollectAt) + (800 / 100) * 3600_000;
    expect(Date.parse(k.fullAt)).toBe(expectMs);
    const bench = bOf(st, 8);
    expect(bench.perHour).toEqual({});
    expect(bench.capacity).toEqual({});
    expect(bench.fullAt).toBeNull();
    expect(bench.pending).toEqual({});
  });

  // ---------- таймеры и накопление в офлайне ----------
  it('у каждого здания свой таймер; накопление идёт без игрока и считается сервером', async () => {
    const p = await onboarded(app, n++);
    const a = await seed(p, 'kiosk', 7, 1, 3);
    const b = await seed(p, 'kiosk', 8, 1, 1);
    const st = await state(p); // игрок «зашёл» только сейчас
    expect(bOf(st, 7).pending).toEqual({ rubles: 150 });
    expect(bOf(st, 8).pending).toEqual({ rubles: 50 });

    const before = await sql(`SELECT last_collect_at FROM buildings WHERE id=$1`, [b]);
    const r = await collect(p, a);
    expect(r.status).toBe(200);
    expect(r.body.collected).toEqual({ rubles: 150 });
    // таймер соседнего здания не тронут
    const after = await sql(`SELECT last_collect_at FROM buildings WHERE id=$1`, [b]);
    expect(after[0].last_collect_at).toEqual(before[0].last_collect_at);
    expect(bOf(r.body, 7).pending).toEqual({});
    expect(bOf(r.body, 8).pending).toEqual({ rubles: 50 });
  });

  // ---------- лимит, остановка и возобновление ----------
  it('при заполнении хранилища производство стоит; после сбора возобновляется', async () => {
    const p = await onboarded(app, n++);
    const id = await seed(p, 'kiosk', 7, 1, 500); // 500 ч назад — намного больше лимита (8 ч)
    const w0 = await wallet(p.id);
    const full = await state(p);
    expect(bOf(full, 7).pending).toEqual({ rubles: 400 }); // ровно лимит, а не 25000

    const r = await collect(p, id);
    expect(r.body.collected).toEqual({ rubles: 400 });
    expect((await wallet(p.id)).rubles - w0.rubles).toBe(400);

    // сразу после сбора — пусто, повторный сбор отклоняется
    expect(bOf(r.body, 7).pending).toEqual({});
    const again = await collect(p, id);
    expect(again.status).toBe(400);
    expect(again.body.error).toBe('nothing_to_collect');

    // «прошёл час» после сбора — производство снова идёт
    await sql(`UPDATE buildings SET last_collect_at = now() - interval '1 hour' WHERE id=$1`, [id]);
    expect(bOf(await state(p), 7).pending).toEqual({ rubles: 50 });
  });

  it('лимит ресурсов считается отдельно: Подвальный клуб — рубли и авторитет', async () => {
    const p = await onboarded(app, n++);
    const id = await seed(p, 'club', 7, 1, 2);
    expect(bOf(await state(p), 7).pending).toEqual({ rubles: 160, authority: 60 });
    await sql(`UPDATE buildings SET last_collect_at = now() - interval '1000 hours' WHERE id=$1`, [
      id,
    ]);
    const r = await collect(p, id);
    expect(r.body.collected).toEqual(PRODUCTION.club[0].capacity);
    // авторитет попал в банду (авторитет заработанный растёт)
    expect(
      (await sql(`SELECT authority_earned FROM wallets WHERE user_id=$1`, [p.id]))[0]
        .authority_earned,
    ).toBe(240);
  });

  it('штаб увеличивает лимит накопления у других зданий', async () => {
    const p = await onboarded(app, n++);
    await seed(p, 'kiosk', 7, 1, 500);
    await seed(p, 'hq', 8, 3, 0); // +60%
    const k = bOf(await state(p), 7);
    expect(k.capacity).toEqual(storageCapacity(BUILDING_BY_ID.kiosk, 1, 1.6));
    expect(k.pending).toEqual({ rubles: 640 });
  });

  // ---------- сбор со всех зданий ----------
  it('«собрать всё»: одной операцией зачисляет сумму; стройки и пустые здания пропускаются', async () => {
    const p = await onboarded(app, n++);
    const k = await seed(p, 'kiosk', 7, 1, 5); // 250 ₽
    const g = await seed(p, 'garage', 8, 1, 2); // 90 материалов
    await seed(p, 'hq', 9, 1, 4); // 20 авт.
    await seed(p, 'gym', 10, 1, 2); // 20 авт.
    await seed(p, 'bench', 11, 1, 10); // не производит
    const building = await seed(p, 'market', 12, 1, 10);
    await sql(
      `UPDATE buildings SET build_finish_at = now() + interval '1 hour', build_target_level=2 WHERE id=$1`,
      [building],
    );
    const w0 = await wallet(p.id);
    const operationId = op();
    const r = await collectAll(p, operationId);
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body.collected).toEqual({ rubles: 250, materials: 90, authority: 40 });
    const w1 = await wallet(p.id);
    expect(w1.rubles - w0.rubles).toBe(250);
    expect(w1.materials - w0.materials).toBe(90);
    expect(w1.authority - w0.authority).toBe(40);

    // в журнале одна операция collect_all
    const led = await sql(
      `SELECT resource, delta, reason FROM ledger WHERE user_id=$1 AND operation_id=$2`,
      [p.id, operationId],
    );
    expect(led.map((x) => x.reason)).toEqual(['collect_all', 'collect_all', 'collect_all']);
    expect(led.find((x) => x.resource === 'rubles')!.delta).toBe(250);
    expect(led.find((x) => x.resource === 'materials')!.delta).toBe(90);

    // таймеры собранных обнулены, у строящегося — нет
    const st = r.body;
    expect(bOf(st, 7).pending).toEqual({});
    expect(bOf(st, 8).pending).toEqual({});
    expect(k && g).toBeTruthy();
    expect(
      (
        await sql(
          `SELECT last_collect_at < now() - interval '1 hour' AS old FROM buildings WHERE id=$1`,
          [building],
        )
      )[0].old,
    ).toBe(true);

    // всё собрано — повторный «собрать всё» отклоняется
    const again = await collectAll(p);
    expect(again.status).toBe(400);
    expect(again.body.error).toBe('nothing_to_collect');
  });

  it('«собрать всё» без накоплений — отказ, баланс не меняется', async () => {
    const p = await onboarded(app, n++);
    const w0 = await wallet(p.id);
    const r = await collectAll(p);
    expect(r.status).toBe(400);
    expect(r.body.error).toBe('nothing_to_collect');
    expect(await wallet(p.id)).toEqual(w0);
  });

  // ---------- повторы и одновременный сбор ----------
  it('повтор запроса с тем же operationId (в т.ч. параллельный) зачисляет один раз', async () => {
    const p = await onboarded(app, n++);
    const id = await seed(p, 'kiosk', 7, 1, 500);
    const w0 = await wallet(p.id);
    const operationId = op();
    const rs = await Promise.all(Array.from({ length: 10 }, () => collect(p, id, operationId)));
    expect(rs.every((r) => r.status === 200)).toBe(true);
    expect((await wallet(p.id)).rubles - w0.rubles).toBe(400);
    expect(
      (await sql(`SELECT count(*)::int n FROM ledger WHERE operation_id=$1`, [operationId]))[0].n,
    ).toBe(1);
  });

  it('одновременный сбор разными запросами: ресурсы зачисляются один раз', async () => {
    const p = await onboarded(app, n++);
    const a = await seed(p, 'kiosk', 7, 1, 500);
    await seed(p, 'garage', 8, 1, 500);
    const w0 = await wallet(p.id);
    const rs = await Promise.all([
      ...Array.from({ length: 6 }, () => collectAll(p)),
      ...Array.from({ length: 6 }, () => collect(p, a)),
    ]);
    const ok = rs.filter((r) => r.status === 200).length;
    expect(ok).toBeGreaterThanOrEqual(1);
    expect(
      rs.filter((r) => r.status !== 200).every((r) => r.body.error === 'nothing_to_collect'),
    ).toBe(true);
    // всего зачислено не больше, чем лежало в зданиях: ларёк 400 ₽ + гараж 360 материалов
    const w1 = await wallet(p.id);
    expect(w1.rubles - w0.rubles).toBeLessThanOrEqual(400);
    expect(w1.materials - w0.materials).toBeLessThanOrEqual(360);
    expect(w1.rubles - w0.rubles + (w1.materials - w0.materials)).toBeGreaterThanOrEqual(360);
    const rec = (await call(app, 'GET', '/admin/reconcile', admin.token)).body;
    expect(rec.issues).toEqual([]);
  });

  it('параллельно несколько «собрать всё» с разными operationId: срабатывает один', async () => {
    const p = await onboarded(app, n++);
    await seed(p, 'kiosk', 7, 1, 500);
    await seed(p, 'market', 8, 1, 500);
    const w0 = await wallet(p.id);
    const rs = await Promise.all(Array.from({ length: 10 }, () => collectAll(p)));
    expect(rs.filter((r) => r.status === 200).length).toBe(1);
    expect((await wallet(p.id)).rubles - w0.rubles).toBe(400 + 1760);
  });

  // ---------- улучшения ----------
  it('улучшение меняет производство и лимит; во время стройки производство стоит; накопленное забирается', async () => {
    const p = await onboarded(app, n++);
    await grant(app, admin.token, p.id, 'rubles', 5000);
    await grant(app, admin.token, p.id, 'materials', 5000);
    await boost(p.id, 'garage'); // уровень района для улучшения
    const id = await seed(p, 'kiosk', 7, 1, 4); // накоплено 200 ₽
    await call(app, 'GET', '/me/state', p.token); // пересчёт района
    const w0 = await wallet(p.id);
    const cost = buildCost(BUILDING_BY_ID.kiosk, 2);

    const up = await call(app, 'POST', `/buildings/${id}/upgrade`, p.token, { operationId: op() });
    expect(up.status, JSON.stringify(up.body)).toBe(200);
    const w1 = await wallet(p.id);
    // стоимость в рублях и материалах; накопленное зачислено автоматически
    expect(w0.rubles - w1.rubles).toBe(cost.rubles! - 200);
    expect(w0.materials - w1.materials).toBe(cost.materials);
    const during = bOf(up.body, 7);
    expect(during.pending).toEqual({});
    expect(during.fullAt).toBeNull();
    expect(Date.parse(during.buildFinishAt) - Date.now()).toBeGreaterThan(55_000); // ≈ 60 с

    await finishBuilds(p.id);
    const done = bOf(await state(p), 7);
    expect(done.level).toBe(2);
    expect(done.perHour).toEqual(PRODUCTION.kiosk[1].perHour);
    expect(done.capacity).toEqual(PRODUCTION.kiosk[1].capacity);
    expect(done.perHour.rubles).toBeGreaterThan(productionPerHour(BUILDING_BY_ID.kiosk, 1).rubles!);

    // накопление после улучшения идёт по новой скорости и новому лимиту
    await sql(`UPDATE buildings SET last_collect_at = now() - interval '2 hours' WHERE id=$1`, [
      id,
    ]);
    expect(bOf(await state(p), 7).pending).toEqual({ rubles: 200 });
    await sql(`UPDATE buildings SET last_collect_at = now() - interval '999 hours' WHERE id=$1`, [
      id,
    ]);
    expect(bOf(await state(p), 7).pending).toEqual({ rubles: 800 });
  });

  // ---------- сохранение ----------
  it('после перезапуска сервера накопление и таймеры те же и продолжают идти', async () => {
    const p = await onboarded(app, n++);
    const id = await seed(p, 'kiosk', 7, 1, 3);
    await seed(p, 'club', 8, 1, 100);
    const before = await state(p);
    const { buildApp } = await import('../src/app');
    const app2 = await buildApp();
    await app2.ready();
    try {
      const after = (await call(app2, 'GET', '/me/state', p.token)).body;
      expect(bOf(after, 7).lastCollectAt).toBe(bOf(before, 7).lastCollectAt);
      expect(bOf(after, 7).pending).toEqual({ rubles: 150 });
      expect(bOf(after, 8).pending).toEqual(PRODUCTION.club[0].capacity);
      // пока сервер «спал», прошёл ещё час — производство продолжилось с того же момента
      await sql(
        `UPDATE buildings SET last_collect_at = last_collect_at - interval '1 hour' WHERE id=$1`,
        [id],
      );
      expect(bOf((await call(app2, 'GET', '/me/state', p.token)).body, 7).pending).toEqual({
        rubles: 200,
      });
      const r = await call(app2, 'POST', `/buildings/${id}/collect`, p.token, {
        operationId: op(),
      });
      expect(r.body.collected).toEqual({ rubles: 200 });
    } finally {
      await app2.close();
    }
  });

  // ---------- защита от подмены ----------
  it('клиент не может указать количество ресурсов, время сбора и т.п.: лишние поля — отказ', async () => {
    const p = await onboarded(app, n++);
    const id = await seed(p, 'kiosk', 7, 1, 1);
    const w0 = await wallet(p.id);
    const evil = {
      rubles: 999999,
      amount: 999999,
      collected: { rubles: 999999 },
      pending: { rubles: 999999 },
      lastCollectAt: '2000-01-01T00:00:00Z',
      hours: 9999,
      perHour: { rubles: 99999 },
    };
    for (const [url, body] of [
      [`/buildings/${id}/collect`, { operationId: op(), ...evil }],
      ['/buildings/collect-all', { operationId: op(), ...evil }],
    ] as const) {
      const r = await call(app, 'POST', url, p.token, body);
      expect(r.status, url).toBe(400);
    }
    expect(await wallet(p.id)).toEqual(w0);
    // а честный запрос даёт ровно рассчитанное сервером
    const r = await collect(p, id);
    expect(r.body.collected).toEqual({ rubles: 50 });
  });

  it('чужое здание собрать нельзя; здание в стройке — тоже', async () => {
    const a = await onboarded(app, n++);
    const b = await onboarded(app, n++);
    const mine = await seed(a, 'kiosk', 7, 1, 500);
    const wb = await wallet(b.id);
    const r = await collect(b, mine);
    expect(r.status).toBe(404);
    expect(await wallet(b.id)).toEqual(wb);
    expect(bOf(await state(a), 7).pending).toEqual({ rubles: 400 });

    const building = await seed(a, 'garage', 8, 1, 500);
    await sql(
      `UPDATE buildings SET build_finish_at = now() + interval '1 hour', build_target_level=2 WHERE id=$1`,
      [building],
    );
    const r2 = await collect(a, building);
    expect(r2.body.error).toBe('under_construction');
  });

  it('operationId от другой операции не даёт повторного зачисления', async () => {
    const p = await onboarded(app, n++);
    const id = await seed(p, 'kiosk', cellAt(1, 1), 1, 500);
    const grantOp = op();
    await call(app, 'POST', '/buildings/build', p.token, {
      cell: cellAt(1, 2),
      type: 'kiosk',
      operationId: grantOp,
    });
    const w0 = await wallet(p.id);
    const r = await collect(p, id, grantOp); // тот же id, что у постройки
    expect(r.status).toBe(200);
    expect((await wallet(p.id)).rubles).toBe(w0.rubles); // ничего не зачислено
  });

  it('потолок кошелька: зачисляется только то, что поместилось; журнал сходится', async () => {
    const p = await onboarded(app, n++);
    const id = await seed(p, 'kiosk', 7, 1, 500);
    await sql(`UPDATE wallets SET rubles=$2 WHERE user_id=$1`, [p.id, LIMITS.RESOURCE_CAP - 10]);
    await sql(
      `INSERT INTO ledger(user_id, operation_id, resource, delta, balance_after, reason) VALUES ($1,$2,'rubles',$3,$3,'test_fix')`,
      [p.id, op(), LIMITS.RESOURCE_CAP - 10],
    ).catch(() => {});
    const r = await collect(p, id);
    expect(r.status).toBe(200);
    expect((await wallet(p.id)).rubles).toBe(LIMITS.RESOURCE_CAP);
    expect(r.body.collected).toEqual({ rubles: 10 });
  });

  it('сверка журнала и кошелька в порядке после всех операций сбора', async () => {
    const p = await onboarded(app, n++);
    await seed(p, 'kiosk', 7, 1, 7);
    await seed(p, 'club', 8, 1, 9);
    await collectAll(p);
    await sql(`UPDATE buildings SET last_collect_at = now() - interval '3 hours'`);
    await collectAll(p);
    const rec = (await call(app, 'GET', '/admin/reconcile', admin.token)).body;
    expect(rec.issues).toEqual([]);
  });

  // ---------- задача №4: Гараж производит материалы ----------
  describe('Гараж: материалы', () => {
    const LEVELS = [
      { level: 1, perHour: 45, cap: 360 },
      { level: 2, perHour: 90, cap: 720 },
      { level: 3, perHour: 135, cap: 1080 },
    ];

    it('на каждом уровне производит материалы (45/90/135 в час) и не производит рубли и авторитет', async () => {
      const p = await onboarded(app, n++);
      for (const [i, L] of LEVELS.entries()) {
        await seed(p, 'garage', 7 + i, L.level, 1);
      }
      const st = await state(p);
      for (const [i, L] of LEVELS.entries()) {
        const g = bOf(st, 7 + i);
        expect(g.perHour, `ур.${L.level}`).toEqual({ materials: L.perHour });
        expect(g.capacity, `ур.${L.level}`).toEqual({ materials: L.cap });
        expect(g.pending, `ур.${L.level}`).toEqual({ materials: L.perHour });
      }
      // второй и третий уровни увеличивают производство
      expect(LEVELS[1].perHour).toBeGreaterThan(LEVELS[0].perHour);
      expect(LEVELS[2].perHour).toBeGreaterThan(LEVELS[1].perHour);
    });

    it('сбор начисляет материалы в кошелёк, рубли и авторитет не меняются; в журнале только материалы', async () => {
      const p = await onboarded(app, n++);
      const id = await seed(p, 'garage', 7, 1, 3); // 135 материалов
      const w0 = await wallet(p.id);
      const operationId = op();
      const r = await collect(p, id, operationId);
      expect(r.status, JSON.stringify(r.body)).toBe(200);
      expect(r.body.collected).toEqual({ materials: 135 });
      const w1 = await wallet(p.id);
      expect(w1.materials - w0.materials).toBe(135);
      expect(w1.rubles).toBe(w0.rubles);
      expect(w1.authority).toBe(w0.authority);
      const led = await sql(
        `SELECT resource, delta FROM ledger WHERE user_id=$1 AND operation_id=$2`,
        [p.id, operationId],
      );
      expect(led).toEqual([{ resource: 'materials', delta: 135 }]);
      const rec = (await call(app, 'GET', '/admin/reconcile', admin.token)).body;
      expect(rec.issues).toEqual([]);
    });

    it('лимит накопления работает на каждом уровне; после сбора производство возобновляется', async () => {
      const p = await onboarded(app, n++);
      for (const [i, L] of LEVELS.entries()) {
        const id = await seed(p, 'garage', 7 + i, L.level, 1000);
        expect(bOf(await state(p), 7 + i).pending, `ур.${L.level}`).toEqual({ materials: L.cap });
        const w0 = await wallet(p.id);
        const r = await collect(p, id);
        expect(r.body.collected).toEqual({ materials: L.cap });
        expect((await wallet(p.id)).materials - w0.materials).toBe(L.cap);
        expect((await collect(p, id)).body.error).toBe('nothing_to_collect');
        await sql(`UPDATE buildings SET last_collect_at = now() - interval '1 hour' WHERE id=$1`, [
          id,
        ]);
        expect(bOf(await state(p), 7 + i).pending).toEqual({ materials: L.perHour });
      }
    });

    it('«собрать всё» складывает материалы Гаража с рублями и авторитетом других зданий', async () => {
      const p = await onboarded(app, n++);
      await seed(p, 'kiosk', 7, 1, 4); // 200 рублей
      await seed(p, 'garage', 8, 2, 3); // 270 материалов
      await seed(p, 'garage', 9, 1, 2); // 90 материалов
      await seed(p, 'hq', 10, 1, 6); // 30 авторитета
      await seed(p, 'club', 11, 1, 1); // 80 рублей + 30 авторитета
      const w0 = await wallet(p.id);
      const r = await collectAll(p);
      expect(r.status, JSON.stringify(r.body)).toBe(200);
      expect(r.body.collected).toEqual({ rubles: 280, materials: 360, authority: 60 });
      const w1 = await wallet(p.id);
      expect(w1.rubles - w0.rubles).toBe(280);
      expect(w1.materials - w0.materials).toBe(360);
      expect(w1.authority - w0.authority).toBe(60);
      // у гаражей ничего не осталось, рубли гаражи не давали
      expect(bOf(r.body, 8).pending).toEqual({});
      expect(bOf(r.body, 9).pending).toEqual({});
      const rec = (await call(app, 'GET', '/admin/reconcile', admin.token)).body;
      expect(rec.issues).toEqual([]);
    });

    it('улучшение Гаража меняет производство и лимит материалов, цена — рубли и материалы', async () => {
      const p = await onboarded(app, n++);
      await grant(app, admin.token, p.id, 'rubles', 5000);
      await grant(app, admin.token, p.id, 'materials', 5000);
      await boost(p.id, 'bench'); // уровень района для улучшения
      const id = await seed(p, 'garage', 7, 1, 4); // накоплено 180 материалов
      await call(app, 'GET', '/me/state', p.token);
      const w0 = await wallet(p.id);
      const cost = buildCost(BUILDING_BY_ID.garage, 2);

      const up = await call(app, 'POST', `/buildings/${id}/upgrade`, p.token, {
        operationId: op(),
      });
      expect(up.status, JSON.stringify(up.body)).toBe(200);
      const w1 = await wallet(p.id);
      expect(w0.rubles - w1.rubles).toBe(cost.rubles);
      expect(w0.materials - w1.materials).toBe(cost.materials! - 180); // накопленное зачислено при старте
      expect(bOf(up.body, 7).pending).toEqual({});

      await finishBuilds(p.id);
      const done = bOf(await state(p), 7);
      expect(done.level).toBe(2);
      expect(done.perHour).toEqual({ materials: 90 });
      expect(done.capacity).toEqual({ materials: 720 });
      await sql(`UPDATE buildings SET last_collect_at = now() - interval '999 hours' WHERE id=$1`, [
        id,
      ]);
      expect(bOf(await state(p), 7).pending).toEqual({ materials: 720 });
    });
  });
});
