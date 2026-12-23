import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  BUILDING_BY_ID,
  DISTRICT_LEVEL_THRESHOLDS,
  buildingPrestige,
  EXCLUDED_CELLS,
  START_CELLS,
  cellUnlocked,
  isBuildableCell,
  districtLevelFromPrestige,
} from '@rayon/shared';
import {
  HAS_DB,
  buildNow,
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

/** Задача №2: развитие района */
describe.skipIf(!HAS_DB)('развитие района (интеграционные)', () => {
  let app: Awaited<ReturnType<typeof getApp>>;
  let admin: Awaited<ReturnType<typeof login>>;
  let n = 500;

  beforeAll(async () => {
    app = await getApp();
  });
  afterAll(closeApp);
  beforeEach(async () => {
    await resetDb();
    admin = await login(app, 1, 'Админ');
  });

  const rich = async (p: { id: number }) => {
    await grant(app, admin.token, p.id, 'rubles', 300000);
    await grant(app, admin.token, p.id, 'materials', 300000);
  };
  const state = async (p: { token: string }) => (await call(app, 'GET', '/me/state', p.token)).body;
  const build = (p: any, type: string, cell: number) =>
    call(app, 'POST', '/buildings/build', p.token, { cell, type, operationId: op() });
  const upgradeNow = async (p: any, id: number) => {
    const r = await call(app, 'POST', `/buildings/${id}/upgrade`, p.token, { operationId: op() });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    await finishBuilds(p.id);
    return state(p);
  };
  const idAt = async (p: any, cell: number) =>
    (
      await sql(
        `SELECT b.id FROM buildings b JOIN districts d ON d.id=b.district_id WHERE d.user_id=$1 AND b.cell=$2`,
        [p.id, cell],
      )
    )[0].id as number;

  /** Игрок честно доводит район до 2-го, затем 3-го уровня, только через запросы */
  async function playToLevel3(p: any) {
    await buildNow(app, p, 'kiosk', cellAt(1, 1)); // 3
    await buildNow(app, p, 'garage', cellAt(1, 2)); // 6
    await buildNow(app, p, 'hq', cellAt(1, 3)); // 14 → район 2
    await buildNow(app, p, 'bench', cellAt(1, 4)); // 18
    await buildNow(app, p, 'sportground', cellAt(2, 1)); // 25
    await buildNow(app, p, 'gym', cellAt(2, 2)); // 33
    await upgradeNow(p, await idAt(p, cellAt(1, 1))); // kiosk 2: 36
    await upgradeNow(p, await idAt(p, cellAt(1, 2))); // garage 2: 39
    return upgradeNow(p, await idAt(p, cellAt(1, 3))); // hq 2: 47 → район 3
  }

  // ---------- 1. начисление престижа ----------
  it('1. престиж начисляется только за достроенные здания, по таблице', async () => {
    const p = await onboarded(app, n++);
    await rich(p);
    expect((await state(p)).district.prestige).toBe(0);

    const r = await build(p, 'kiosk', cellAt(1, 1));
    expect(r.body.district.prestige).toBe(0); // стройка идёт — престижа нет
    await finishBuilds(p.id);
    const st = await state(p);
    expect(st.district.prestige).toBe(buildingPrestige(BUILDING_BY_ID.kiosk, 1));

    await buildNow(app, p, 'garage', cellAt(1, 2));
    const st2 = await state(p);
    expect(st2.district.prestige).toBe(
      buildingPrestige(BUILDING_BY_ID.kiosk, 1) + buildingPrestige(BUILDING_BY_ID.garage, 1),
    );
  });

  it('1. сбор ресурсов, задания, опыт и выдача ресурсов админом престиж не меняют', async () => {
    const p = await onboarded(app, n++);
    await rich(p);
    await buildNow(app, p, 'kiosk', cellAt(1, 1));
    const before = (await state(p)).district.prestige;
    const id = await idAt(p, cellAt(1, 1));
    await sql(`UPDATE buildings SET last_collect_at = now() - interval '5 hours' WHERE id=$1`, [
      id,
    ]);
    await call(app, 'POST', `/buildings/${id}/collect`, p.token, { operationId: op() });
    await grant(app, admin.token, p.id, 'authority', 5000);
    expect((await state(p)).district.prestige).toBe(before);
  });

  // ---------- 2. пересчёт уровня ----------
  it('2. уровень района растёт по порогам и пишет событие; nextLevelAt верный', async () => {
    const p = await onboarded(app, n++);
    await rich(p);
    let st = await state(p);
    expect(st.district).toMatchObject({ level: 1, nextLevelAt: DISTRICT_LEVEL_THRESHOLDS[1] });

    await buildNow(app, p, 'kiosk', cellAt(1, 1));
    await buildNow(app, p, 'garage', cellAt(1, 2));
    st = await buildNow(app, p, 'hq', cellAt(1, 3)); // 14
    expect(st.district.prestige).toBe(14);
    expect(st.district).toMatchObject({ level: 2, nextLevelAt: DISTRICT_LEVEL_THRESHOLDS[2] });
    const ev = await sql(`SELECT props FROM events WHERE user_id=$1 AND name='district_level_up'`, [
      p.id,
    ]);
    expect(ev.map((e) => e.props)).toEqual([expect.objectContaining({ from: 1, to: 2 })]);
  });

  it('2. границы порогов: ровно порог — новый уровень, на единицу меньше — старый', () => {
    DISTRICT_LEVEL_THRESHOLDS.forEach((t, i) => {
      expect(districtLevelFromPrestige(t)).toBe(i + 1);
      if (t > 0) expect(districtLevelFromPrestige(t - 1)).toBe(i);
    });
  });

  // ---------- 3. открытие клеток ----------
  it('3. уровень района клетки не открывает: на 3-м уровне закрытая клетка по-прежнему закрыта', async () => {
    const p = await onboarded(app, n++);
    await rich(p);
    const closed = await build(p, 'kiosk', cellAt(0, 3));
    expect(closed.body.error).toBe('cell_locked');

    const st = await playToLevel3(p);
    expect(st.district.level).toBe(3);
    const stillClosed = await build(p, 'kiosk', cellAt(0, 3));
    expect(stillClosed.body.error).toBe('cell_locked');
    const edge = await build(p, 'garage', cellAt(0, 4));
    expect(edge.body.error).toBe('cell_locked');
    // а клетка на объекте окружения не откроется никогда: другой отказ
    expect((await build(p, 'kiosk', 0)).body.error).toBe('cell_excluded');
  });

  // ---------- 4. запрет на закрытых клетках ----------
  it('4. на каждой закрытой клетке строить нельзя: нет списания, нет здания, нет записи в ledger', async () => {
    const p = await onboarded(app, n++);
    await rich(p);
    const before = (await sql(`SELECT rubles, materials FROM wallets WHERE user_id=$1`, [p.id]))[0];
    const ledgerBefore = (
      await sql(`SELECT count(*)::int n FROM ledger WHERE user_id=$1`, [p.id])
    )[0].n;
    const locked = Array.from({ length: 64 }, (_, c) => c).filter((c) => !cellUnlocked(c, []));
    expect(locked.length).toBe(48);
    expect(locked.filter((c) => !isBuildableCell(c)).length).toBe(EXCLUDED_CELLS.length);
    for (const cell of locked) {
      (await import('../src/ratelimit')).resetRateLimits(); // 48 запросов подряд упёрлись бы в лимит частоты
      const r = await build(p, 'kiosk', cell);
      expect(r.status, `клетка ${cell}`).toBe(400);
      // строительная закрытая — «закрыта»; на объекте окружения — «исключена»
      expect(r.body.error, `клетка ${cell}`).toBe(isBuildableCell(cell) ? 'cell_locked' : 'cell_excluded');
    }
    expect((await sql(`SELECT count(*)::int n FROM buildings`))[0].n).toBe(0);
    expect(
      (await sql(`SELECT rubles, materials FROM wallets WHERE user_id=$1`, [p.id]))[0],
    ).toEqual(before);
    expect((await sql(`SELECT count(*)::int n FROM ledger WHERE user_id=$1`, [p.id]))[0].n).toBe(
      ledgerBefore,
    );
  });

  it('4. клетки вне поля и неверные номера отклоняются', async () => {
    const p = await onboarded(app, n++);
    for (const cell of [-1, 64, 999, 1.5, '7', null]) {
      const r = await call(app, 'POST', '/buildings/build', p.token, {
        cell,
        type: 'kiosk',
        operationId: op(),
      });
      expect(r.status, String(cell)).toBe(400);
    }
  });

  it('4. повтор запроса с тем же operationId по закрытой клетке тоже отклоняется (не «проскакивает» как повтор)', async () => {
    const p = await onboarded(app, n++);
    const operationId = op();
    for (let i = 0; i < 2; i++) {
      const r = await call(app, 'POST', '/buildings/build', p.token, {
        cell: cellAt(0, 3),
        type: 'kiosk',
        operationId,
      });
      expect(r.body.error).toBe('cell_locked');
    }
  });

  // ---------- 5. улучшения ----------
  it('5. улучшение: престиж и уровень меняются только после завершения; клетки не закрываются', async () => {
    const p = await onboarded(app, n++);
    await rich(p);
    await buildNow(app, p, 'kiosk', cellAt(1, 1));
    const id = await idAt(p, cellAt(1, 1));
    const p1 = (await state(p)).district.prestige;

    // район 2 нужен для улучшения ларька до 2 уровня
    const early = await call(app, 'POST', `/buildings/${id}/upgrade`, p.token, {
      operationId: op(),
    });
    expect(early.body.error).toBe('level_required');

    await buildNow(app, p, 'garage', cellAt(1, 2));
    await buildNow(app, p, 'hq', cellAt(1, 3));
    const base = (await state(p)).district.prestige;
    const up = await call(app, 'POST', `/buildings/${id}/upgrade`, p.token, { operationId: op() });
    expect(up.status).toBe(200);
    expect(up.body.district.prestige).toBe(base); // пока строится — без изменений
    const b = up.body.district.buildings.find((x: any) => x.id === id);
    expect(b).toMatchObject({ level: 1, buildTargetLevel: 2 });

    await finishBuilds(p.id);
    const st = await state(p);
    expect(st.district.prestige).toBe(base + buildingPrestige(BUILDING_BY_ID.kiosk, 2) - p1);
    expect(st.district.buildings.find((x: any) => x.id === id)).toMatchObject({
      level: 2,
      buildFinishAt: null,
    });
    // клетки двора на месте
    expect(st.district.buildings.map((x: any) => x.cell)).toEqual(
      expect.arrayContaining([cellAt(1, 1), cellAt(1, 2), cellAt(1, 3)]),
    );
  });

  it('5. улучшения доводят район до следующего уровня (двор при этом не расширяется)', async () => {
    const p = await onboarded(app, n++);
    await rich(p);
    const st = await playToLevel3(p);
    expect(st.district.prestige).toBe(47);
    expect(st.district.level).toBe(3);
    // уровень района двор не расширяет: открыт только стартовый центр
    expect(st.district.purchasedCells).toEqual([]);
    expect(cellUnlocked(0, st.district.purchasedCells)).toBe(false);
    expect(START_CELLS.every((c) => cellUnlocked(c, st.district.purchasedCells))).toBe(true);
  });

  it('5. нельзя улучшать здание, которое уже улучшается; параллельные улучшения списывают один раз', async () => {
    const p = await onboarded(app, n++);
    await rich(p);
    await buildNow(app, p, 'kiosk', cellAt(1, 1));
    await buildNow(app, p, 'garage', cellAt(1, 2));
    await buildNow(app, p, 'hq', cellAt(1, 3));
    const id = await idAt(p, cellAt(1, 1));
    const w0 = (await sql(`SELECT rubles FROM wallets WHERE user_id=$1`, [p.id]))[0].rubles;
    const rs = await Promise.all(
      Array.from({ length: 8 }, () =>
        call(app, 'POST', `/buildings/${id}/upgrade`, p.token, { operationId: op() }),
      ),
    );
    expect(rs.filter((r) => r.status === 200).length).toBe(1);
    expect(rs.filter((r) => r.body.error === 'under_construction').length).toBe(7);
    const w1 = (await sql(`SELECT rubles FROM wallets WHERE user_id=$1`, [p.id]))[0].rubles;
    expect(w0 - w1).toBe(BUILDING_BY_ID.kiosk.levels[1].cost.rubles);
  });

  // ---------- 6. сохранение после перезапуска ----------
  it('6. после перезапуска сервера район, престиж, здания, ресурсы и таймеры строек те же', async () => {
    const p = await onboarded(app, n++);
    await rich(p);
    await playToLevel3(p);
    await build(p, 'market', cellAt(3, 3)); // стройка идёт
    const before = await state(p);
    const finishAt = before.district.buildings.find(
      (b: any) => b.cell === cellAt(3, 3),
    ).buildFinishAt;
    expect(finishAt).not.toBeNull();

    // «перезапуск»: новый экземпляр сервера на той же базе, старый токен продолжает работать
    const { buildApp } = await import('../src/app');
    const app2 = await buildApp();
    await app2.ready();
    try {
      const after = (await call(app2, 'GET', '/me/state', p.token)).body;
      expect(after.district.prestige).toBe(before.district.prestige);
      expect(after.district.level).toBe(before.district.level);
      expect(after.district.buildings.map(({ pending: _p, ...b }: any) => b)).toEqual(
        before.district.buildings.map(({ pending: _p, ...b }: any) => b),
      );
      expect(after.wallet ?? after.resources).toEqual(before.wallet ?? before.resources);
      expect(after.gang).toEqual(before.gang);
      // таймер стройки не сбросился
      expect(after.district.buildings.find((b: any) => b.cell === cellAt(3, 3)).buildFinishAt).toBe(
        finishAt,
      );

      // пока сервер был «выключен», стройка завершилась — после старта она засчитана и престиж вырос
      await finishBuilds(p.id);
      const done = (await call(app2, 'GET', '/me/state', p.token)).body;
      expect(done.district.prestige).toBe(
        before.district.prestige + buildingPrestige(BUILDING_BY_ID.market, 1),
      );
      expect(done.district.buildings.find((b: any) => b.cell === cellAt(3, 3))).toMatchObject({
        level: 1,
        buildFinishAt: null,
      });
    } finally {
      await app2.close();
    }
  });

  it('6. рейтинг видит достроенное здание офлайн-игрока без его входа в игру', async () => {
    const a = await onboarded(app, n++, 'Наблюдатель');
    const b = await onboarded(app, n++, 'Офлайн');
    await rich(b);
    await build(b, 'kiosk', cellAt(1, 1));
    await finishBuilds(b.id); // игрок b не заходил
    const lb = (await call(app, 'GET', '/leaderboard?type=districts', a.token)).body;
    expect(lb.top[0]).toMatchObject({ name: 'Офлайн', score: 3 });
  });

  // ---------- 7. защита от накрутки ----------
  it('7. лишние поля в запросах (prestige, level, finishAt…) отклоняются и ничего не меняют', async () => {
    const p = await onboarded(app, n++);
    await rich(p);
    await buildNow(app, p, 'kiosk', cellAt(1, 1));
    const id = await idAt(p, cellAt(1, 1));
    const evil = {
      prestige: 999,
      level: 3,
      districtLevel: 5,
      buildFinishAt: '2000-01-01',
      cost: {},
    };
    for (const [url, body] of [
      ['/buildings/build', { cell: cellAt(1, 2), type: 'garage', operationId: op(), ...evil }],
      [`/buildings/${id}/upgrade`, { operationId: op(), ...evil }],
      [`/buildings/${id}/collect`, { operationId: op(), ...evil }],
    ] as const) {
      const r = await call(app, 'POST', url, p.token, body);
      expect(r.status, url).toBe(400);
    }
    const st = await state(p);
    expect(st.district.prestige).toBe(3);
    expect(st.district.buildings.length).toBe(1);
  });

  it('7. создание района и правка профиля не принимают престиж', async () => {
    const p = await login(app, n++);
    const r = await call(app, 'POST', '/district', p.token, {
      name: 'Хитрый',
      emblem: '🦅',
      color: '#e74c3c',
      prestige: 999,
      level: 5,
    });
    const st = r.status === 200 ? r.body : await state(p);
    if (r.status === 200) expect(st.district.prestige).toBe(0);
    await call(app, 'PATCH', '/profile', p.token, { prestige: 999, level: 50 });
    const after = await state(p);
    expect(after.district?.prestige ?? 0).toBe(0);
    expect(
      (await sql(`SELECT prestige FROM districts WHERE user_id=$1`, [p.id]))[0]?.prestige ?? 0,
    ).toBe(0);
  });

  it('7. подмена престижа в базе не даёт ни уровня, ни клеток: значение берётся из зданий, колонка исправляется', async () => {
    const p = await onboarded(app, n++);
    await rich(p);
    await buildNow(app, p, 'kiosk', cellAt(1, 1));
    await sql(`UPDATE districts SET prestige=9999 WHERE user_id=$1`, [p.id]);

    // сверка видит расхождение до исправления
    const rec = await call(app, 'GET', '/admin/reconcile', admin.token);
    expect(rec.body.prestigeIssues).toEqual([expect.objectContaining({ stored: 9999, actual: 3 })]);

    const locked = await build(p, 'garage', cellAt(0, 3));
    expect(locked.body.error).toBe('cell_locked');
    const up = await call(
      app,
      'POST',
      `/buildings/${await idAt(p, cellAt(1, 1))}/upgrade`,
      p.token,
      { operationId: op() },
    );
    expect(up.body.error).toBe('level_required');
    const st = await state(p);
    expect(st.district).toMatchObject({ prestige: 3, level: 1 });
    expect((await call(app, 'GET', '/admin/reconcile', admin.token)).body.prestigeIssues).toEqual(
      [],
    );
  });

  it('7. подмена в рейтинге: чужой просмотр показывает престиж из зданий', async () => {
    const a = await onboarded(app, n++, 'Смотрящий');
    const b = await onboarded(app, n++, 'Накрутчик');
    await sql(`UPDATE districts SET prestige=9999 WHERE user_id=$1`, [b.id]);
    const did = (await sql(`SELECT id FROM districts WHERE user_id=$1`, [b.id]))[0].id;
    const r = await call(app, 'GET', `/rivals/${did}`, a.token);
    expect(r.body.district.prestige).toBe(0);
    expect(r.body.district.level).toBe(1);
  });

  it('7. повтор и гонка запросов на постройку: одно здание, одно списание, престиж не удваивается', async () => {
    const p = await onboarded(app, n++);
    await rich(p);
    const operationId = op();
    const rs = await Promise.all(
      Array.from({ length: 10 }, () =>
        call(app, 'POST', '/buildings/build', p.token, {
          cell: cellAt(1, 1),
          type: 'kiosk',
          operationId,
        }),
      ),
    );
    expect(rs.every((r) => r.status === 200)).toBe(true);
    expect((await sql(`SELECT count(*)::int n FROM buildings`))[0].n).toBe(1);
    await finishBuilds(p.id);
    expect((await state(p)).district.prestige).toBe(3);

    // разные operationId на одну клетку: занять её может только один
    const rs2 = await Promise.all(
      Array.from({ length: 6 }, () => build(p, 'garage', cellAt(2, 2))),
    );
    expect(rs2.filter((r) => r.status === 200).length).toBe(1);
    expect(rs2.filter((r) => r.body.error === 'cell_taken').length).toBe(5);
  });

  it('7. сверка престижа в норме после обычной игры', async () => {
    const p = await onboarded(app, n++);
    await rich(p);
    await playToLevel3(p);
    const rec = (await call(app, 'GET', '/admin/reconcile', admin.token)).body;
    expect(rec.issues).toEqual([]);
    expect(rec.prestigeIssues).toEqual([]);
  });
});
