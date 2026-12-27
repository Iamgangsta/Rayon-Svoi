import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { LIMITS, buildCost, BUILDING_BY_ID } from '@rayon/shared';
import { tx } from '../src/db';
import { applyOperation } from '../src/economy';
import {
  HAS_DB,
  buildNow,
  call,
  cellAt,
  BUILDING_TEST_CELLS,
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

describe.skipIf(!HAS_DB)('экономика (интеграционные)', () => {
  let app: Awaited<ReturnType<typeof getApp>>;
  let admin: Awaited<ReturnType<typeof login>>;

  beforeAll(async () => {
    app = await getApp();
  });
  afterAll(closeApp);
  beforeEach(async () => {
    await resetDb();
    admin = await login(app, 1, 'Админ');
  });

  const reconcileOk = async () => {
    const r = await call(app, 'GET', '/admin/reconcile', admin.token);
    expect(r.status).toBe(200);
    expect(r.body.issues).toEqual([]);
  };

  it('стартовый бонус записан в ledger, баланс сходится', async () => {
    const p = await login(app, 10);
    expect(p.state.resources).toMatchObject({ rubles: 500, materials: 200, authority: 0 });
    const led = await sql(`SELECT resource, delta FROM ledger WHERE user_id=$1 ORDER BY resource`, [
      p.id,
    ]);
    expect(led).toEqual([
      { resource: 'materials', delta: 200 },
      { resource: 'rubles', delta: 500 },
    ]);
    await reconcileOk();
  });

  it('откат транзакции после частичного изменения позволяет безопасно повторить операцию', async () => {
    const p = await login(app, 9);
    const operationId = op();

    await expect(
      tx(async (c) => {
        await applyOperation(c, p.id, operationId, 'recovery_test', { rubles: 125 });
        throw new Error('simulated process failure before commit');
      }),
    ).rejects.toThrow('simulated process failure before commit');

    expect((await sql(`SELECT rubles FROM wallets WHERE user_id=$1`, [p.id]))[0].rubles).toBe(500);
    expect(
      (await sql(`SELECT count(*)::int n FROM operations WHERE user_id=$1 AND operation_id=$2`, [
        p.id,
        operationId,
      ]))[0].n,
    ).toBe(0);
    expect(
      (await sql(`SELECT count(*)::int n FROM ledger WHERE user_id=$1 AND operation_id=$2`, [
        p.id,
        operationId,
      ]))[0].n,
    ).toBe(0);

    await tx((c) => applyOperation(c, p.id, operationId, 'recovery_test', { rubles: 125 }));
    await tx((c) => applyOperation(c, p.id, operationId, 'recovery_test', { rubles: 125 }));

    expect((await sql(`SELECT rubles FROM wallets WHERE user_id=$1`, [p.id]))[0].rubles).toBe(625);
    expect(
      (await sql(`SELECT count(*)::int n FROM ledger WHERE user_id=$1 AND operation_id=$2`, [
        p.id,
        operationId,
      ]))[0].n,
    ).toBe(1);
  });

  it('повтор запроса с тем же operationId не списывает дважды и не строит дважды', async () => {
    const p = await onboarded(app, 11);
    const id = op();
    const body = { cell: cellAt(1, 1), type: 'kiosk', operationId: id };
    const a = await call(app, 'POST', '/buildings/build', p.token, body);
    const b = await call(app, 'POST', '/buildings/build', p.token, body);
    expect(a.status).toBe(200);
    expect(b.status).toBe(200);
    expect(b.body.resources.rubles).toBe(400);
    expect((await sql(`SELECT count(*)::int n FROM buildings`))[0].n).toBe(1);
    await reconcileOk();
  });

  it('10 одинаковых параллельных запросов (один operationId) списывают ровно один раз', async () => {
    const p = await onboarded(app, 12);
    const id = op();
    const rs = await Promise.all(
      Array.from({ length: 10 }, () =>
        call(app, 'POST', '/buildings/build', p.token, {
          cell: cellAt(1, 1),
          type: 'kiosk',
          operationId: id,
        }),
      ),
    );
    expect(rs.filter((r) => r.status === 200).length).toBeGreaterThanOrEqual(1);
    expect((await sql(`SELECT rubles FROM wallets WHERE user_id=$1`, [p.id]))[0].rubles).toBe(400);
    expect((await sql(`SELECT count(*)::int n FROM buildings`))[0].n).toBe(1);
    await reconcileOk();
  });

  it('нехватка ресурсов: ошибка, баланс и ledger не меняются', async () => {
    const p = await onboarded(app, 13);
    const before = (await sql(`SELECT count(*)::int n FROM ledger WHERE user_id=$1`, [p.id]))[0].n;
    const r = await call(app, 'POST', '/buildings/build', p.token, {
      cell: cellAt(1, 1),
      type: 'club',
      operationId: op(),
    });
    expect(r.status).toBe(400);
    expect(
      (await sql(`SELECT rubles, materials FROM wallets WHERE user_id=$1`, [p.id]))[0],
    ).toEqual({ rubles: 500, materials: 200 });
    expect((await sql(`SELECT count(*)::int n FROM ledger WHERE user_id=$1`, [p.id]))[0].n).toBe(
      before,
    );
    expect(
      (await sql(`SELECT count(*)::int n FROM operations WHERE user_id=$1`, [p.id]))[0].n,
    ).toBe(before / 2);
  });

  it('гонка: параллельные постройки на ограниченный бюджет — баланс не уходит в минус', async () => {
    const p = await onboarded(app, 14);
    const cells = [...BUILDING_TEST_CELLS];
    const rs = await Promise.all(
      cells.slice(0, 20).map((cell) =>
        call(app, 'POST', '/buildings/build', p.token, {
          cell,
          type: 'garage',
          operationId: op(),
        }),
      ),
    );
    const ok = rs.filter((r) => r.status === 200).length;
    const cost = buildCost(BUILDING_BY_ID.garage, 1);
    expect(ok).toBe(Math.min(Math.floor(500 / cost.rubles!), Math.floor(200 / cost.materials!)));
    const w = (await sql(`SELECT rubles, materials FROM wallets WHERE user_id=$1`, [p.id]))[0];
    expect(w.rubles).toBe(500 - ok * cost.rubles!);
    expect(w.materials).toBe(200 - ok * cost.materials!);
    expect((await sql(`SELECT count(*)::int n FROM buildings`))[0].n).toBe(ok);
    await reconcileOk();
  });

  it('ledger нельзя изменить или удалить', async () => {
    const p = await login(app, 15);
    await expect(sql(`UPDATE ledger SET delta=999999 WHERE user_id=$1`, [p.id])).rejects.toThrow(
      /append-only/,
    );
    await expect(sql(`DELETE FROM ledger WHERE user_id=$1`, [p.id])).rejects.toThrow(/append-only/);
  });

  it('лимит хранилища: в ledger пишется фактически начисленное, сверка сходится', async () => {
    const p = await login(app, 16);
    await sql(`UPDATE wallets SET rubles=$2 WHERE user_id=$1`, [p.id, LIMITS.RESOURCE_CAP - 100]);
    // подгоняем ledger под ручную правку баланса: отдельная запись, чтобы сверка осталась честной
    await sql(`ALTER TABLE ledger DISABLE TRIGGER ledger_no_change`);
    await sql(
      `INSERT INTO ledger(user_id, operation_id, resource, delta, balance_after, reason)
       VALUES ($1,'seed','rubles',$2,$3,'test_seed')`,
      [p.id, LIMITS.RESOURCE_CAP - 100 - 500, LIMITS.RESOURCE_CAP - 100],
    );
    await sql(`ALTER TABLE ledger ENABLE TRIGGER ledger_no_change`);
    await grant(app, admin.token, p.id, 'rubles', 5000);
    expect((await sql(`SELECT rubles FROM wallets WHERE user_id=$1`, [p.id]))[0].rubles).toBe(
      LIMITS.RESOURCE_CAP,
    );
    const last = (
      await sql(`SELECT delta FROM ledger WHERE user_id=$1 AND reason LIKE 'admin_grant%'`, [p.id])
    )[0];
    expect(last.delta).toBe(100); // а не 5000
    await reconcileOk();
  });

  it('reconcile находит расхождение, если кошелёк правили вручную', async () => {
    const p = await login(app, 17);
    await sql(`UPDATE wallets SET rubles = rubles + 777 WHERE user_id=$1`, [p.id]);
    const r = await call(app, 'GET', '/admin/reconcile', admin.token);
    expect(r.body.issues).toEqual([
      expect.objectContaining({ userId: p.id, resource: 'rubles', wallet: 1277, ledgerSum: 500 }),
    ]);
  });

  it('сбор: копится по часам, ограничен хранилищем, повторно собрать нечего', async () => {
    const p = await onboarded(app, 18);
    await buildNow(app, p, 'kiosk', cellAt(1, 1)); // 50 💰/ч, хранилище 8 ч
    const id = (await sql(`SELECT id FROM buildings`))[0].id;

    await sql(`UPDATE buildings SET last_collect_at = now() - interval '2 hours' WHERE id=$1`, [
      id,
    ]);
    let before = (await sql(`SELECT rubles FROM wallets WHERE user_id=$1`, [p.id]))[0].rubles;
    const r1 = await call(app, 'POST', `/buildings/${id}/collect`, p.token, { operationId: op() });
    expect(r1.status).toBe(200);
    let after = (await sql(`SELECT rubles FROM wallets WHERE user_id=$1`, [p.id]))[0].rubles;
    expect(after - before).toBe(100);

    const r2 = await call(app, 'POST', `/buildings/${id}/collect`, p.token, { operationId: op() });
    expect(r2.status).toBe(400);
    expect(r2.body.error).toBe('nothing_to_collect');

    await sql(`UPDATE buildings SET last_collect_at = now() - interval '100 hours' WHERE id=$1`, [
      id,
    ]);
    before = (await sql(`SELECT rubles FROM wallets WHERE user_id=$1`, [p.id]))[0].rubles;
    await call(app, 'POST', `/buildings/${id}/collect`, p.token, { operationId: op() });
    after = (await sql(`SELECT rubles FROM wallets WHERE user_id=$1`, [p.id]))[0].rubles;
    expect(after - before).toBe(400); // 8 часов * 50
    await reconcileOk();
  });

  it('10 параллельных сборов (разные operationId) дают прибыль один раз', async () => {
    const p = await onboarded(app, 19);
    await buildNow(app, p, 'kiosk', cellAt(1, 1));
    const id = (await sql(`SELECT id FROM buildings`))[0].id;
    await sql(`UPDATE buildings SET last_collect_at = now() - interval '4 hours' WHERE id=$1`, [
      id,
    ]);
    const before = (await sql(`SELECT rubles FROM wallets WHERE user_id=$1`, [p.id]))[0].rubles;
    const rs = await Promise.all(
      Array.from({ length: 10 }, () =>
        call(app, 'POST', `/buildings/${id}/collect`, p.token, { operationId: op() }),
      ),
    );
    expect(rs.filter((r) => r.status === 200).length).toBe(1);
    const after = (await sql(`SELECT rubles FROM wallets WHERE user_id=$1`, [p.id]))[0].rubles;
    expect(after - before).toBe(200);
    await reconcileOk();
  });

  it('штаб увеличивает запас хранилища всех зданий (+20% за уровень)', async () => {
    const p = await onboarded(app, 20);
    await grant(app, admin.token, p.id, 'rubles', 2000);
    await grant(app, admin.token, p.id, 'materials', 2000);
    await buildNow(app, p, 'kiosk', cellAt(1, 1));
    await buildNow(app, p, 'hq', cellAt(1, 2));
    const id = (await sql(`SELECT id FROM buildings WHERE type='kiosk'`))[0].id;
    await sql(`UPDATE buildings SET last_collect_at = now() - interval '100 hours' WHERE id=$1`, [
      id,
    ]);
    const before = (await sql(`SELECT rubles FROM wallets WHERE user_id=$1`, [p.id]))[0].rubles;
    await call(app, 'POST', `/buildings/${id}/collect`, p.token, { operationId: op() });
    const after = (await sql(`SELECT rubles FROM wallets WHERE user_id=$1`, [p.id]))[0].rubles;
    expect(after - before).toBe(Math.floor(50 * 8 * 1.2)); // 480
    await reconcileOk();
  });

  it('улучшение: списание, автосбор накопленного, новый уровень после таймера', async () => {
    const p = await onboarded(app, 21);
    await grant(app, admin.token, p.id, 'rubles', 3000);
    await grant(app, admin.token, p.id, 'materials', 3000);
    await buildNow(app, p, 'kiosk', cellAt(1, 1));
    await buildNow(app, p, 'bench', cellAt(1, 2));
    await buildNow(app, p, 'garage', cellAt(1, 3));
    const kiosk = (await sql(`SELECT id FROM buildings WHERE type='kiosk'`))[0].id;
    const early = await call(app, 'POST', `/buildings/${kiosk}/upgrade`, p.token, {
      operationId: op(),
    });
    // для уровня 2 здания нужен район 2 уровня: престиж 3+4+3=10 < 12
    expect(early.status).toBe(400);
    expect(early.body.error).toBe('level_required');
    await buildNow(app, p, 'hq', cellAt(2, 1)); // +8 престижа
    const up = await call(app, 'POST', `/buildings/${kiosk}/upgrade`, p.token, {
      operationId: op(),
    });
    expect(up.status).toBe(200);
    await finishBuilds(p.id);
    const st = (await call(app, 'GET', '/me/state', p.token)).body;
    expect(st.district.buildings.find((b: any) => b.type === 'kiosk').level).toBe(2);
    await reconcileOk();
  });

  it('админ не может увести баланс в минус', async () => {
    const p = await login(app, 22);
    const r = await call(app, 'POST', '/admin/grant', admin.token, {
      userId: p.id,
      resource: 'rubles',
      amount: -100000,
    });
    expect(r.status).toBe(400);
    expect((await sql(`SELECT rubles FROM wallets WHERE user_id=$1`, [p.id]))[0].rubles).toBe(500);
  });

  it('награду за задание можно забрать один раз, даже при 10 параллельных запросах', async () => {
    const p = await onboarded(app, 23);
    const rs = await Promise.all(
      Array.from({ length: 10 }, () =>
        call(app, 'POST', '/quests/t_district/claim', p.token, { operationId: op() }),
      ),
    );
    expect(rs.filter((r) => r.status === 200).length).toBe(1);
    expect(
      (
        await sql(
          `SELECT count(*)::int n FROM ledger WHERE user_id=$1 AND reason LIKE 'quest:t_district%'`,
          [p.id],
        )
      )[0].n,
    ).toBe(1);
    await reconcileOk();
  });

  it('чужое здание тронуть нельзя (мультиаккаунт)', async () => {
    const a = await onboarded(app, 30);
    const b = await onboarded(app, 31);
    await buildNow(app, a, 'kiosk', cellAt(1, 1));
    const id = (await sql(`SELECT id FROM buildings`))[0].id;
    await sql(`UPDATE buildings SET last_collect_at = now() - interval '3 hours' WHERE id=$1`, [
      id,
    ]);
    for (const path of ['collect', 'upgrade']) {
      const r = await call(app, 'POST', `/buildings/${id}/${path}`, b.token, { operationId: op() });
      expect(r.status).toBe(404);
    }
    expect((await sql(`SELECT rubles FROM wallets WHERE user_id=$1`, [b.id]))[0].rubles).toBe(500);
  });

  it('30 игроков одновременно играют — ни один баланс не расходится с ledger', async () => {
    const players = await Promise.all(
      Array.from({ length: 30 }, (_, i) => onboarded(app, 100 + i)),
    );
    await Promise.all(
      players.map(async (p, i) => {
        const ops = [
          call(app, 'POST', '/buildings/build', p.token, {
            cell: cellAt(1, 1),
            type: 'kiosk',
            operationId: op(),
          }),
          call(app, 'POST', '/buildings/build', p.token, {
            cell: cellAt(1, 2),
            type: 'garage',
            operationId: op(),
          }),
          call(app, 'POST', '/buildings/build', p.token, {
            cell: cellAt(1, 3),
            type: 'garage',
            operationId: op(),
          }),
          call(app, 'POST', '/quests/t_district/claim', p.token, { operationId: op() }),
          call(app, 'POST', '/quests/t_district/claim', p.token, { operationId: op() }),
          call(app, 'GET', '/leaderboard', p.token),
        ];
        await Promise.all(ops);
        void i;
      }),
    );
    await reconcileOk();
    const neg = await sql(
      `SELECT count(*)::int n FROM wallets WHERE rubles<0 OR materials<0 OR authority<0`,
    );
    expect(neg[0].n).toBe(0);
  });
});
