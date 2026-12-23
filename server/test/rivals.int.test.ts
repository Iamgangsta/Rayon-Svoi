import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  HAS_DB,
  boost,
  buildNow,
  call,
  cellAt,
  closeApp,
  getApp,
  login,
  onboarded,
  op,
  resetDb,
  sql,
} from './helpers';

describe.skipIf(!HAS_DB)('соперники и рейтинги (интеграционные)', () => {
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

  it('публичный профиль: район, здания, банда, достижения — без ресурсов и личных данных', async () => {
    const a = await onboarded(app, 60, 'Первый');
    const b = await onboarded(app, 61, 'Второй');
    await buildNow(app, b, 'kiosk', cellAt(2, 2));
    const did = (await sql(`SELECT id FROM districts WHERE user_id=$1`, [b.id]))[0].id;
    const r = await call(app, 'GET', `/rivals/${did}`, a.token);
    expect(r.status).toBe(200);
    expect(r.body.district).toMatchObject({ name: 'Второй', prestige: 3, level: 1 });
    expect(r.body.district.buildings).toEqual([
      { cell: cellAt(2, 2), type: 'kiosk', level: 1, underConstruction: false, targetLevel: null },
    ]);
    expect(r.body.gang).toMatchObject({ name: 'Банда 61', level: 1, authority: 0 });
    expect(r.body.player.achievements).toEqual(expect.arrayContaining(['first_build']));
    const raw = JSON.stringify(r.body);
    for (const secret of ['tgId', 'tg_id', 'rubles', 'materials', 'dev:61', 'token'])
      expect(raw).not.toContain(secret);
  });

  it('рейтинг районов по престижу, банд — по авторитету; своя позиция', async () => {
    const a = await onboarded(app, 62, 'Слабый');
    const b = await onboarded(app, 63, 'Сильный');
    await boost(b.id, 'bench'); // престиж только из зданий
    await call(app, 'GET', '/me/state', b.token); // сервер пересчитывает кэш рейтинга
    await sql(`UPDATE wallets SET authority_earned=500 WHERE user_id=$1`, [a.id]);
    const d = (await call(app, 'GET', '/leaderboard?type=districts', a.token)).body;
    expect(d.metric).toBe('prestige');
    expect(d.top.map((x: any) => x.name)).toEqual(['Сильный', 'Слабый']);
    expect(d.me).toMatchObject({ name: 'Слабый', rank: 2, isMe: true });
    const g = (await call(app, 'GET', '/leaderboard?type=gangs', a.token)).body;
    expect(g.metric).toBe('authority');
    expect(g.top[0]).toMatchObject({ name: 'Банда 62', score: 500, rank: 1 });
  });

  it('забаненные не видны ни в рейтинге, ни в просмотре, ни в поиске', async () => {
    const a = await onboarded(app, 64, 'Честный');
    const b = await onboarded(app, 65, 'Нарушитель');
    const did = (await sql(`SELECT id FROM districts WHERE user_id=$1`, [b.id]))[0].id;
    await call(app, 'POST', '/admin/ban', admin.token, { userId: b.id, banned: true });
    expect((await call(app, 'GET', `/rivals/${did}`, a.token)).status).toBe(404);
    const lb = (await call(app, 'GET', '/leaderboard', a.token)).body;
    expect(lb.top.map((x: any) => x.name)).toEqual(['Честный']);
    expect((await call(app, 'GET', '/rivals/search?q=Наруш', a.token)).body).toEqual([]);
  });

  it('поиск по району и по банде, спецсимволы не ломают запрос', async () => {
    const a = await onboarded(app, 66, 'Заречный');
    await onboarded(app, 67, 'Северный');
    const byDistrict = (
      await call(app, 'GET', '/rivals/search?q=' + encodeURIComponent('речн'), a.token)
    ).body;
    expect(byDistrict.map((x: any) => x.name)).toEqual(['Заречный']);
    const byGang = (
      await call(app, 'GET', '/rivals/search?q=' + encodeURIComponent('Банда 67'), a.token)
    ).body;
    expect(byGang.map((x: any) => x.name)).toEqual(['Северный']);
    expect(
      (await call(app, 'GET', '/rivals/search?q=' + encodeURIComponent('%%'), a.token)).body,
    ).toEqual([]);
    expect((await call(app, 'GET', '/rivals/search?q=a', a.token)).status).toBe(400);
  });

  it('несуществующий район: 404; без авторизации: 401', async () => {
    const a = await onboarded(app, 68);
    expect((await call(app, 'GET', '/rivals/99999', a.token)).status).toBe(404);
    expect((await call(app, 'GET', '/rivals/1')).status).toBe(401);
  });

  it('просмотр чужой стройки завершает её по времени', async () => {
    const a = await onboarded(app, 69);
    const b = await onboarded(app, 70, 'Стройка');
    await call(app, 'POST', '/buildings/build', b.token, {
      cell: cellAt(1, 1),
      type: 'kiosk',
      operationId: op(),
    });
    const did = (await sql(`SELECT id FROM districts WHERE user_id=$1`, [b.id]))[0].id;
    let r = await call(app, 'GET', `/rivals/${did}`, a.token);
    expect(r.body.district.buildings[0]).toMatchObject({
      level: 0,
      underConstruction: true,
      targetLevel: 1,
    });
    await sql(`UPDATE buildings SET build_finish_at = now() - interval '1 second'`);
    r = await call(app, 'GET', `/rivals/${did}`, a.token);
    expect(r.body.district.buildings[0]).toMatchObject({ level: 1, underConstruction: false });
    expect(r.body.district.prestige).toBe(3);
  });
});
