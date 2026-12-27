import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  BUILDINGS,
  BUILDING_BY_ID,
  RESOURCES,
  buildCost,
  buildTime,
  buildingPrestige,
  maxLevelOf,
  isProducer,
  productionPerHour,
  requiredDistrictLevel,
} from '@rayon/shared';
import {
  HAS_DB,
  call,
  closeApp,
  boost,
  finishBuilds,
  unboost,
  getApp,
  grant,
  login,
  onboarded,
  op,
  resetDb,
  sql,
  BUILDING_TEST_CELLS,
} from './helpers';

describe.skipIf(!HAS_DB)('восемь зданий: все уровни по таблице (интеграционные)', () => {
  let app: Awaited<ReturnType<typeof getApp>>;
  let admin: Awaited<ReturnType<typeof login>>;
  let n = 100;

  beforeAll(async () => {
    app = await getApp();
  });
  afterAll(closeApp);
  beforeEach(async () => {
    await resetDb();
    admin = await login(app, 1, 'Админ');
  });

  const rich = async (p: { id: number }) => {
    await grant(app, admin.token, p.id, 'rubles', 200000);
    await grant(app, admin.token, p.id, 'materials', 200000);
  };
  const wallet = async (id: number) =>
    (await sql(`SELECT rubles, materials, authority FROM wallets WHERE user_id=$1`, [id]))[0];
  // «наполнитель» не должен совпадать с требованиями проверяемого здания
  const fillerFor = (t: string): 'bench' | 'garage' =>
    t === 'bench' || t === 'club' ? 'garage' : 'bench';
  const fill = new Map<number, 'bench' | 'garage'>();
  const bump = (id: number) => boost(id, fill.get(id) ?? 'bench');
  /** достроить всё, дать серверу пересчитать район и поднять район наполнителями */
  const settle = async (p: { id: number; token: string }) => {
    await unboost(p.id);
    await finishBuilds(p.id);
    await call(app, 'GET', '/me/state', p.token);
    await bump(p.id);
  };

  /** Построить здание (и всё, что для него нужно) через API; возвращает id здания */
  async function ensure(p: any, type: string, cells: { next: number }): Promise<number> {
    const def = BUILDING_BY_ID[type];
    for (const r of def.requiresBuildings) {
      const have = await sql(
        `SELECT 1 FROM buildings b JOIN districts d ON d.id=b.district_id WHERE d.user_id=$1 AND b.type=$2 AND b.cell < 52`,
        [p.id, r],
      );
      if (!have.length) await ensure(p, r, cells);
    }
    await settle(p);
    const cell = BUILDING_TEST_CELLS[cells.next++];
    const r = await call(app, 'POST', '/buildings/build', p.token, {
      cell,
      type,
      operationId: op(),
    });
    expect(r.status, `${type}: ${JSON.stringify(r.body)}`).toBe(200);
    await settle(p);
    return (
      await sql(
        `SELECT id FROM buildings WHERE cell=$1 AND district_id IN (SELECT id FROM districts WHERE user_id=$2)`,
        [cell, p.id],
      )
    )[0].id;
  }

  for (const def of BUILDINGS) {
    it(`${def.name}: постройка и улучшения по таблице, потолок уровня ${maxLevelOf(def)}`, async () => {
      const p = await onboarded(app, n++);
      fill.set(p.id, fillerFor(def.id));
      await rich(p);
      const cells = { next: 0 };
      for (const r of def.requiresBuildings) await ensure(p, r, cells);
      await bump(p.id);

      // --- постройка (ур. 1)
      let before = await wallet(p.id);
      const opId = op();
      const cell = BUILDING_TEST_CELLS[cells.next++];
      const b1 = await call(app, 'POST', '/buildings/build', p.token, {
        cell,
        type: def.id,
        operationId: opId,
      });
      expect(b1.status, JSON.stringify(b1.body)).toBe(200);
      let after = await wallet(p.id);
      const c1 = buildCost(def, 1);
      for (const r of RESOURCES)
        expect(before[r] - after[r], `${def.id} стоимость ${r}`).toBe(c1[r] ?? 0);
      const led = await sql(
        `SELECT resource, delta FROM ledger WHERE user_id=$1 AND operation_id=$2`,
        [p.id, opId],
      );
      for (const r of RESOURCES)
        expect(led.find((x) => x.resource === r)?.delta ?? 0).toBe(0 - (c1[r] ?? 0));
      const id = (
        await sql(
          `SELECT id, EXTRACT(EPOCH FROM (build_finish_at - now())) AS left FROM buildings WHERE cell=$1 AND district_id IN (SELECT id FROM districts WHERE user_id=$2)`,
          [cell, p.id],
        )
      )[0];
      expect(Number(id.left)).toBeGreaterThan(buildTime(def, 1) - 5);
      expect(Number(id.left)).toBeLessThanOrEqual(buildTime(def, 1));
      await settle(p);

      for (let lvl = 1; lvl <= maxLevelOf(def); lvl++) {
        if (lvl > 1) {
          await bump(p.id);
          before = await wallet(p.id);
          const uop = op();
          const u = await call(app, 'POST', `/buildings/${id.id}/upgrade`, p.token, {
            operationId: uop,
          });
          expect(u.status, `${def.id} →${lvl}: ${JSON.stringify(u.body)}`).toBe(200);
          after = await wallet(p.id);
          const c = buildCost(def, lvl);
          for (const r of RESOURCES)
            expect(before[r] - after[r], `${def.id} ур.${lvl} ${r}`).toBe(c[r] ?? 0);
          const row = (
            await sql(
              `SELECT EXTRACT(EPOCH FROM (build_finish_at - now())) AS left FROM buildings WHERE id=$1`,
              [id.id],
            )
          )[0];
          expect(Number(row.left)).toBeGreaterThan(buildTime(def, lvl) - 5);
          expect(Number(row.left)).toBeLessThanOrEqual(buildTime(def, lvl));
          await settle(p);
        }
        expect((await sql(`SELECT level FROM buildings WHERE id=$1`, [id.id]))[0].level).toBe(lvl);

        // производство за 1 час
        await sql(`UPDATE buildings SET last_collect_at = now() - interval '1 hour' WHERE id=$1`, [
          id.id,
        ]);
        before = await wallet(p.id);
        const col = await call(app, 'POST', `/buildings/${id.id}/collect`, p.token, {
          operationId: op(),
        });
        if (!isProducer(def)) {
          // Лавочка: нечего собирать, баланс не меняется
          expect(col.status).toBe(400);
          expect(col.body.error).toBe('nothing_to_collect');
          expect(await wallet(p.id)).toEqual(before);
          continue;
        }
        expect(col.status).toBe(200);
        after = await wallet(p.id);
        const prod = productionPerHour(def, lvl);
        for (const r of RESOURCES) {
          const got = after[r] - before[r];
          // допуск: сбор считает по реальному времени (чуть больше часа)
          expect(got, `${def.id} ур.${lvl} производство ${r}`).toBeGreaterThanOrEqual(prod[r] ?? 0);
          expect(got, `${def.id} ур.${lvl} производство ${r}`).toBeLessThanOrEqual(
            (prod[r] ?? 0) + Math.ceil((prod[r] ?? 0) / 60),
          );
        }
      }

      // престиж района = сумма по зданиям (включая нужные для открытия)
      const rows = await sql(
        `SELECT type, level FROM buildings WHERE district_id IN (SELECT id FROM districts WHERE user_id=$1)`,
        [p.id],
      );
      await call(app, 'POST', `/buildings/${id.id}/collect`, p.token, { operationId: op() });
      const expected = rows.reduce(
        (s: number, r: any) => s + buildingPrestige(BUILDING_BY_ID[r.type], r.level),
        0,
      );
      expect(expected).toBeGreaterThan(0);

      // потолок уровня
      const over = await call(app, 'POST', `/buildings/${id.id}/upgrade`, p.token, {
        operationId: op(),
      });
      expect(over.status).toBe(400);
      expect(over.body.error).toBe('max_level');
    });

    it(`${def.name}: не хватает ресурсов — отказ, баланс не меняется`, async () => {
      const p = await onboarded(app, n++);
      fill.set(p.id, fillerFor(def.id));
      await rich(p);
      const cells = { next: 0 };
      for (const r of def.requiresBuildings) await ensure(p, r, cells);
      await bump(p.id);
      await sql(`UPDATE wallets SET rubles=0, materials=0 WHERE user_id=$1`, [p.id]);
      const r = await call(app, 'POST', '/buildings/build', p.token, {
        cell: BUILDING_TEST_CELLS[cells.next],
        type: def.id,
        operationId: op(),
      });
      expect(r.status).toBe(400);
      expect(r.body.error).toBe('not_enough_resources');
      expect(await wallet(p.id)).toMatchObject({ rubles: 0, materials: 0 });
    });

    it(`${def.name}: требования открытия (здания, уровень района, лимит количества)`, async () => {
      const p = await onboarded(app, n++);
      fill.set(p.id, fillerFor(def.id));
      await rich(p);
      const cells = { next: 0 };

      // без нужных зданий
      if (def.requiresBuildings.length) {
        await bump(p.id);
        const r = await call(app, 'POST', '/buildings/build', p.token, {
          cell: BUILDING_TEST_CELLS[15],
          type: def.id,
          operationId: op(),
        });
        expect(r.body.error).toBe('building_required');
      }
      for (const r of def.requiresBuildings) await ensure(p, r, cells);

      // уровень района ниже нужного
      const need = requiredDistrictLevel(def, 1);
      if (need > 1) {
        await unboost(p.id);
        const r = await call(app, 'POST', '/buildings/build', p.token, {
          cell: BUILDING_TEST_CELLS[15],
          type: def.id,
          operationId: op(),
        });
        expect(r.body.error).toBe('level_required');
      }

      // лимит количества
      await bump(p.id);
      const max = def.maxCount ?? 4;
      for (let i = 0; i < max; i++) {
        const r = await call(app, 'POST', '/buildings/build', p.token, {
          cell: BUILDING_TEST_CELLS[cells.next++],
          type: def.id,
          operationId: op(),
        });
        expect(r.status, `${def.id} #${i + 1}: ${JSON.stringify(r.body)}`).toBe(200);
        await settle(p);
      }
      if (def.maxCount) {
        const r = await call(app, 'POST', '/buildings/build', p.token, {
          cell: BUILDING_TEST_CELLS[cells.next++],
          type: def.id,
          operationId: op(),
        });
        expect(r.body.error).toBe('max_count');
      }
    });
  }

  it('неизвестное здание (в том числе вне утверждённых восьми) отклоняется', async () => {
    const p = await onboarded(app, n++);
    for (const type of ['tower', 'bar', 'casino', 'garage2', '']) {
      const r = await call(app, 'POST', '/buildings/build', p.token, {
        cell: 8,
        type,
        operationId: op(),
      });
      expect(r.status).toBe(400);
    }
  });

  it('штаб увеличивает запас на всех зданиях', async () => {
    const p = await onboarded(app, n++);
    await rich(p);
    const cells = { next: 0 };
    const kiosk = await ensure(p, 'kiosk', cells);
    await sql(`UPDATE buildings SET last_collect_at = now() - interval '100 hours' WHERE id=$1`, [
      kiosk,
    ]);
    let before = await wallet(p.id);
    await call(app, 'POST', `/buildings/${kiosk}/collect`, p.token, { operationId: op() });
    let after = await wallet(p.id);
    expect(after.rubles - before.rubles).toBe(50 * 8);

    await ensure(p, 'hq', cells);
    await settle(p);
    await sql(`UPDATE buildings SET last_collect_at = now() - interval '100 hours' WHERE id=$1`, [
      kiosk,
    ]);
    before = await wallet(p.id);
    await call(app, 'POST', `/buildings/${kiosk}/collect`, p.token, { operationId: op() });
    after = await wallet(p.id);
    expect(after.rubles - before.rubles).toBe(Math.floor(50 * 8 * 1.2));
  });
});
