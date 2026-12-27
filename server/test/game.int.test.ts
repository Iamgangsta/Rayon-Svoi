import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { checkAchievements, trackOnce } from '../src/game';
import { tx } from '../src/db';
import {
  HAS_DB,
  boost,
  buildNow,
  call,
  cellAt,
  closeApp,
  getApp,
  grant,
  login,
  onboarded,
  op,
  resetDb,
  sql,
} from './helpers';

describe.skipIf(!HAS_DB)('игровая логика (интеграционные)', () => {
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

  it('параллельная загрузка состояния и игровое действие не создают deadlock при завершившейся стройке', async () => {
    const p = await onboarded(app, 53);
    const started = await call(app, 'POST', '/buildings/build', p.token, {
      cell: cellAt(1, 1),
      type: 'kiosk',
      operationId: op(),
    });
    expect(started.status).toBe(200);
    const id = (await sql(`SELECT id FROM buildings WHERE district_id=(SELECT id FROM districts WHERE user_id=$1)`, [p.id]))[0].id;
    await sql(`UPDATE buildings SET build_finish_at = now() - interval '1 second' WHERE id=$1`, [id]);

    const results = await Promise.all([
      call(app, 'GET', '/me/state', p.token),
      call(app, 'POST', `/buildings/${id}/collect`, p.token, { operationId: op() }),
    ]);

    expect(results.every((r) => r.status < 500)).toBe(true);
    const state = await call(app, 'GET', '/me/state', p.token);
    expect(state.status).toBe(200);
    expect(state.body.district.buildings.find((b: any) => b.id === id).level).toBe(1);
  });

  it('одноразовое аналитическое событие записывается только один раз при параллельных вызовах', async () => {
    const p = await login(app, 54);
    await Promise.all(
      Array.from({ length: 20 }, () =>
        tx((c) => trackOnce(c, p.id, 'parallel_once_test', { source: 'test' })),
      ),
    );
    const rows = await sql(
      `SELECT count(*)::int AS count FROM events WHERE user_id=$1 AND once_key='parallel_once_test'`,
      [p.id],
    );
    expect(rows[0].count).toBe(1);
  });

  it('достижения обновляются при одинаковом количестве старого и нового идентификаторов', async () => {
    const p = await login(app, 55);
    await call(app, 'POST', '/district', p.token, {
      name: 'Проверочный',
      emblem: '🐺',
      color: '#3498db',
    });
    const district = (await sql(`SELECT id FROM districts WHERE user_id=$1`, [p.id]))[0];
    await sql(
      `INSERT INTO buildings(district_id, cell, type, level) VALUES ($1, $2, 'kiosk', 1)`,
      [district.id, 27],
    );
    await sql(
      `UPDATE player_profiles SET achievements=ARRAY['obsolete_achievement'] WHERE user_id=$1`,
      [p.id],
    );

    await tx((c) => checkAchievements(c, p.id));

    const profile = (await sql(`SELECT achievements FROM player_profiles WHERE user_id=$1`, [p.id]))[0];
    expect(profile.achievements).toContain('first_build');
    expect(profile.achievements).not.toContain('obsolete_achievement');
  });

  it('параллельные проверки достижений сохраняют все заработанные достижения', async () => {
    const p = await login(app, 56);
    await call(app, 'POST', '/district', p.token, {
      name: 'Соседний',
      emblem: '🦅',
      color: '#e74c3c',
    });
    const district = (await sql(`SELECT id FROM districts WHERE user_id=$1`, [p.id]))[0];
    await sql(
      `INSERT INTO buildings(district_id, cell, type, level) VALUES ($1, $2, 'kiosk', 1)`,
      [district.id, 27],
    );
    await sql(
      `INSERT INTO gangs(user_id, district_id, name, name_lower, emblem, motto)
       VALUES ($1, $2, 'Тестовая банда', 'тестовая банда', '🐺', '')`,
      [p.id, district.id],
    );

    await Promise.all(
      Array.from({ length: 12 }, () => tx((c) => checkAchievements(c, p.id))),
    );

    const profile = (await sql(`SELECT achievements FROM player_profiles WHERE user_id=$1`, [p.id]))[0];
    expect(profile.achievements).toEqual(expect.arrayContaining(['first_build', 'gang_leader']));
  });

  it('вход без подписи и без токена отклоняется', async () => {
    expect(
      (await call(app, 'POST', '/auth/telegram', undefined, { initData: 'x=1&hash=00' })).status,
    ).toBeGreaterThanOrEqual(400);
    expect((await call(app, 'GET', '/me/state')).status).toBe(401);
  });

  it('район: валидация названия, дубликаты, одно имя без учёта регистра, один район на игрока', async () => {
    const a = await login(app, 40);
    const bad = async (name: string) =>
      (await call(app, 'POST', '/district', a.token, { name, emblem: '🦅', color: '#e74c3c' }))
        .status;
    expect(await bad('ab')).toBe(400);
    expect(await bad('Админ')).toBe(400);
    expect(await bad('4dm1n')).toBe(400);
    expect(await bad('<b>x</b>')).toBe(400);
    expect(await bad('x'.repeat(21))).toBe(400);
    expect(
      (
        await call(app, 'POST', '/district', a.token, {
          name: 'Заречный',
          emblem: '💣',
          color: '#e74c3c',
        })
      ).status,
    ).toBe(400);
    expect(await bad('Заречный')).toBe(200);
    expect(await bad('Другой')).toBe(400);
    const b = await login(app, 41);
    expect(
      (
        await call(app, 'POST', '/district', b.token, {
          name: 'ЗАРЕЧНЫЙ',
          emblem: '🐺',
          color: '#3498db',
        })
      ).status,
    ).toBe(409);
  });

  it('престиж района считается из зданий, авторитет банды — отдельно из производства', async () => {
    const p = await onboarded(app, 42);
    await grant(app, admin.token, p.id, 'rubles', 3000);
    await grant(app, admin.token, p.id, 'materials', 3000);
    let st = await buildNow(app, p, 'kiosk', cellAt(1, 1));
    expect(st.district!.prestige).toBe(3);
    expect(st.gang!.authority).toBe(0); // постройка авторитета не даёт
    st = await buildNow(app, p, 'hq', cellAt(1, 2));
    expect(st.district!.prestige).toBe(3 + 8);
    expect(st.gang!.authority).toBe(0);

    const bench = (await sql(`SELECT id FROM buildings WHERE type='hq'`))[0].id;
    await sql(`UPDATE buildings SET last_collect_at = now() - interval '5 hours' WHERE id=$1`, [
      bench,
    ]);
    const r = await call(app, 'POST', `/buildings/${bench}/collect`, p.token, {
      operationId: op(),
    });
    expect(r.body.gang.authority).toBe(25); // 5/ч * 5 ч
    expect(r.body.district.prestige).toBe(11); // престиж от сбора не растёт
  });

  it('закрытые клетки двора: углы и края закрыты, уровень района их не открывает', async () => {
    const p = await onboarded(app, 43);
    const corner = await call(app, 'POST', '/buildings/build', p.token, {
      cell: 0,
      type: 'kiosk',
      operationId: op(),
    });
    expect(corner.status).toBe(400);
    expect(corner.body.error).toBe('cell_excluded'); // угол поля лежит на объекте двора
    const edge = await call(app, 'POST', '/buildings/build', p.token, {
      cell: cellAt(0, 3),
      type: 'kiosk',
      operationId: op(),
    });
    expect(edge.body.error).toBe('cell_excluded');
    await boost(p.id, 'garage'); // здания-наполнители дают район 4 — клетки это не открывает
    const still = await call(app, 'POST', '/buildings/build', p.token, {
      cell: cellAt(0, 3),
      type: 'kiosk',
      operationId: op(),
    });
    expect(still.body.error).toBe('cell_excluded'); // строительная, но не куплена: уровень района её не открывает
  });

  it('требования: штаб нужен для спортплощадки, штаб только один', async () => {
    const p = await onboarded(app, 44);
    await grant(app, admin.token, p.id, 'rubles', 5000);
    await grant(app, admin.token, p.id, 'materials', 5000);
    await boost(p.id, 'garage'); // район 4, но штаба и ларька нет
    const noHq = await call(app, 'POST', '/buildings/build', p.token, {
      cell: cellAt(1, 1),
      type: 'sportground',
      operationId: op(),
    });
    expect(noHq.body.error).toBe('building_required');
    const noKiosk = await call(app, 'POST', '/buildings/build', p.token, {
      cell: cellAt(1, 1),
      type: 'hq',
      operationId: op(),
    });
    expect(noKiosk.body.error).toBe('building_required');
    await buildNow(app, p, 'kiosk', cellAt(1, 1));
    await buildNow(app, p, 'hq', cellAt(1, 2));
    const second = await call(app, 'POST', '/buildings/build', p.token, {
      cell: cellAt(1, 3),
      type: 'hq',
      operationId: op(),
    });
    expect(second.body.error).toBe('max_count');
    const sport = await call(app, 'POST', '/buildings/build', p.token, {
      cell: cellAt(1, 3),
      type: 'sportground',
      operationId: op(),
    });
    expect(sport.status).toBe(200);
  });

  it('нельзя собрать или улучшить недостроенное, нельзя занять занятую клетку', async () => {
    const p = await onboarded(app, 45);
    await call(app, 'POST', '/buildings/build', p.token, {
      cell: cellAt(1, 1),
      type: 'kiosk',
      operationId: op(),
    });
    const id = (await sql(`SELECT id FROM buildings`))[0].id;
    expect(
      (await call(app, 'POST', `/buildings/${id}/collect`, p.token, { operationId: op() })).body
        .error,
    ).toBe('under_construction');
    expect(
      (await call(app, 'POST', `/buildings/${id}/upgrade`, p.token, { operationId: op() })).body
        .error,
    ).toBe('under_construction');
    expect(
      (
        await call(app, 'POST', '/buildings/build', p.token, {
          cell: cellAt(1, 1),
          type: 'garage',
          operationId: op(),
        })
      ).body.error,
    ).toBe('cell_taken');
  });

  it('задания: прогресс, награда один раз, невыполненное не забрать', async () => {
    const p = await onboarded(app, 46);
    const q = (await call(app, 'GET', '/quests', p.token)).body;
    const s = Object.fromEntries(q.states.map((x: any) => [x.id, x]));
    expect(s.t_district.completed && s.t_gang.completed && s.d_login.completed).toBe(true);
    expect(s.t_build.completed).toBe(false);
    expect(
      (await call(app, 'POST', '/quests/t_build/claim', p.token, { operationId: op() })).status,
    ).toBe(400);
    expect(
      (await call(app, 'POST', '/quests/t_gang/claim', p.token, { operationId: op() })).status,
    ).toBe(200);
    expect(
      (await call(app, 'POST', '/quests/t_gang/claim', p.token, { operationId: op() })).status,
    ).toBe(400);
  });

  it('банда: одна на игрока, название уникально', async () => {
    const a = await onboarded(app, 47);
    expect(
      (await call(app, 'POST', '/gang', a.token, { name: 'Ещё одна', emblem: '🐺', motto: '' }))
        .status,
    ).toBe(400);
    const b = await login(app, 48);
    await call(app, 'POST', '/district', b.token, {
      name: 'Северный',
      emblem: '🐺',
      color: '#3498db',
    });
    expect(
      (await call(app, 'POST', '/gang', b.token, { name: 'банда 47', emblem: '🐺', motto: '' }))
        .status,
    ).toBe(409);
  });

  it('достижения: штаб и здание 3 уровня', async () => {
    const p = await onboarded(app, 49);
    await grant(app, admin.token, p.id, 'rubles', 3000);
    await grant(app, admin.token, p.id, 'materials', 3000);
    await buildNow(app, p, 'kiosk', cellAt(1, 1));
    const st = await buildNow(app, p, 'hq', cellAt(1, 2));
    expect(st.player.achievements).toEqual(
      expect.arrayContaining(['first_build', 'gang_leader', 'hq_built']),
    );
  });

  it('админка: только для админов, бан не даёт войти', async () => {
    const p = await onboarded(app, 50);
    expect((await call(app, 'GET', '/admin/metrics', p.token)).status).toBe(403);
    expect(
      (await call(app, 'POST', '/admin/ban', admin.token, { userId: p.id, banned: true })).status,
    ).toBe(200);
    expect((await call(app, 'GET', '/me/state', p.token)).status).toBe(403);
    expect(
      (await call(app, 'POST', '/auth/telegram', undefined, { dev: { id: 50, name: 'x' } })).status,
    ).toBe(403);
    const m = (await call(app, 'GET', '/admin/metrics', admin.token)).body;
    expect(m.users).toBe(2);
  });

  it('токен чата не подходит как токен сессии', async () => {
    const p = await login(app, 51);
    const t = (await call(app, 'POST', '/chat/ticket', p.token)).body.ticket as string;
    expect((await call(app, 'GET', '/me/state', t)).status).toBe(401);
  });
});
