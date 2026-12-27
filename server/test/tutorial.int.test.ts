import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { BUILDABLE_CELLS, QUEST_BY_ID, TUTORIAL_DONE, TUTORIAL_STAGES, TUTORIAL_TOTAL } from '@rayon/shared';
import {
  HAS_DB,
  call,
  cellRC,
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

/** Задача №8: обучающая цепочка Ларёк → Гараж → сбор материалов → Штаб → Лавочка */
describe.skipIf(!HAS_DB)('обучение: последовательное строительство (интеграционные)', () => {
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

  const tutorialCells = [9, 11, 13, 25, 27, 29, 41, 43, 45]; // девять непересекающихся площадок 2×2 во внутренней зоне 6×6
  const newbie = async () => {
    const p = await onboarded(app, n++, undefined, { tutorial: true });
    await grant(app, admin.token, p.id, 'rubles', 5000);
    await grant(app, admin.token, p.id, 'materials', 5000);
    return p;
  };
  const state = async (p: { token: string }) => (await call(app, 'GET', '/me/state', p.token)).body;
  const stage = async (p: { token: string }) => (await state(p)).tutorial.stage as number;
  const build = (p: any, type: string, cell: number) =>
    call(app, 'POST', '/buildings/build', p.token, { cell, type, operationId: op() });
  const collect = (p: any, id: number) =>
    call(app, 'POST', `/buildings/${id}/collect`, p.token, { operationId: op() });
  const claim = (p: any, id: string) =>
    call(app, 'POST', `/quests/${id}/claim`, p.token, { operationId: op() });
  const idOf = async (p: any, type: string) =>
    (
      await sql(
        `SELECT b.id FROM buildings b JOIN districts d ON d.id=b.district_id WHERE d.user_id=$1 AND b.type=$2`,
        [p.id, type],
      )
    )[0].id as number;
  const ago = (id: number, hours: number) =>
    sql(`UPDATE buildings SET last_collect_at = now() - ($2 || ' hours')::interval WHERE id=$1`, [
      id,
      String(hours),
    ]);
  const rewardRows = async (p: any, questId: string) =>
    await sql(`SELECT resource, delta FROM ledger WHERE user_id=$1 AND reason=$2 ORDER BY resource`, [
      p.id,
      `quest:${questId}:once`,
    ]);
  const wallet = async (p: any) =>
    (await sql(`SELECT rubles, materials, authority FROM wallets WHERE user_id=$1`, [p.id]))[0];

  /** Проходит обучение до конца. Возвращает игрока на этапе 6 */
  async function finishTutorial(p: any) {
    expect((await build(p, 'kiosk', tutorialCells[0])).status).toBe(200);
    await finishBuilds(p.id);
    expect((await build(p, 'garage', tutorialCells[1])).status).toBe(200);
    await finishBuilds(p.id);
    await state(p);
    await ago(await idOf(p, 'garage'), 2);
    expect((await collect(p, await idOf(p, 'garage'))).status).toBe(200);
    expect((await build(p, 'hq', tutorialCells[2])).status).toBe(200);
    await finishBuilds(p.id);
    expect((await build(p, 'bench', tutorialCells[3])).status).toBe(200);
    await finishBuilds(p.id);
    expect(await stage(p)).toBe(TUTORIAL_DONE);
  }

  it('конфигурация: 5 этапов в нужном порядке, у каждого есть задание с наградой', () => {
    expect(TUTORIAL_TOTAL).toBe(5);
    expect(TUTORIAL_STAGES.map((t) => t.building)).toEqual(['kiosk', 'garage', 'garage', 'hq', 'bench']);
    expect(TUTORIAL_STAGES.map((t) => t.kind)).toEqual(['build', 'build', 'collect', 'build', 'build']);
    expect(TUTORIAL_STAGES.map((t) => t.stage)).toEqual([1, 2, 3, 4, 5]);
    for (const t of TUTORIAL_STAGES) {
      const q = QUEST_BY_ID[t.questId];
      expect(q, t.questId).toBeDefined();
      expect(q.metric).toBe('tutorial'); // прогресс ставит только сервер по фактам
      expect(q.kind).toBe('tutorial');
    }
  });

  it('1. новый игрок начинает обучение с Ларька (этап 1 из 5)', async () => {
    const p = await newbie();
    const st = await state(p);
    expect(st.tutorial).toEqual({ stage: 1, total: 5, done: false });
    expect(TUTORIAL_STAGES[0].title).toBe('Построй свой первый Ларёк');
  });

  it('2. нельзя перескочить обязательный этап: «будущие» здания закрыты, ранний забор награды отказан', async () => {
    const p = await newbie();
    for (const type of ['garage', 'hq', 'bench', 'sportground', 'gym', 'market', 'club']) {
      const r = await build(p, type, tutorialCells[3]);
      expect(r.status, type).toBe(400);
      expect(r.body.error, type).toBe('tutorial_locked');
    }
    expect((await sql(`SELECT count(*)::int n FROM buildings`))[0].n).toBe(0);
    // награду нельзя забрать вручную, пока этап не выполнен
    expect((await claim(p, 't_build')).status).toBe(400);
    // Ларёк поставлен, но ещё строится: этап не засчитан, Гараж по-прежнему закрыт
    expect((await build(p, 'kiosk', tutorialCells[0])).status).toBe(200);
    expect(await stage(p)).toBe(1);
    expect((await claim(p, 't_build')).status).toBe(400);
    expect((await build(p, 'garage', tutorialCells[1])).body.error).toBe('tutorial_locked');
    // клиенту не верим: лишнее поле «отметить этап» отвергается
    const cheat = await call(app, 'POST', '/buildings/build', p.token, {
      cell: tutorialCells[2],
      type: 'kiosk',
      operationId: op(),
      tutorialStage: 5,
    });
    expect(cheat.status).toBe(400);
    expect(await stage(p)).toBe(1);
  });

  it('3. после постройки Ларька открывается этап Гаража, награда выдана ровно один раз', async () => {
    const p = await newbie();
    const before = await wallet(p);
    await build(p, 'kiosk', tutorialCells[0]);
    await finishBuilds(p.id);
    expect((await state(p)).tutorial).toEqual({ stage: 2, total: 5, done: false });
    const q = QUEST_BY_ID.t_build;
    expect(await rewardRows(p, 't_build')).toEqual(
      Object.entries(q.reward)
        .map(([resource, delta]) => ({ resource, delta }))
        .sort((a, b) => a.resource.localeCompare(b.resource)),
    );
    const after = await wallet(p);
    expect(after.rubles).toBe(before.rubles - 100 + (q.reward.rubles ?? 0)); // цена Ларька 100 ₽
    // Гараж теперь можно строить, Штаб — ещё нет
    expect((await build(p, 'hq', tutorialCells[3])).body.error).toBe('tutorial_locked');
    expect((await build(p, 'garage', tutorialCells[1])).status).toBe(200);
  });

  it('4. после постройки Гаража открывается сбор материалов; сбор с чужого здания этап не засчитывает', async () => {
    const p = await newbie();
    await build(p, 'kiosk', tutorialCells[0]);
    await finishBuilds(p.id);
    await build(p, 'garage', tutorialCells[1]);
    expect(await stage(p)).toBe(2); // Гараж ещё строится
    await finishBuilds(p.id);
    expect((await state(p)).tutorial.stage).toBe(3);
    // Штаб ещё закрыт
    expect((await build(p, 'hq', tutorialCells[3])).body.error).toBe('tutorial_locked');
    const garage = await idOf(p, 'garage');
    // нечего собирать — этап не двигается
    expect((await collect(p, garage)).body.error).toBe('nothing_to_collect');
    expect(await stage(p)).toBe(3);
    // прибыль Ларька (рубли) — это не материалы Гаража
    await ago(await idOf(p, 'kiosk'), 2);
    expect((await collect(p, await idOf(p, 'kiosk'))).status).toBe(200);
    expect(await stage(p)).toBe(3);
    // материалы Гаража собраны — этап засчитан, в ответе видно, что получено
    await ago(garage, 2);
    const r = await collect(p, garage);
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body.collected.materials).toBeGreaterThan(0);
    expect(r.body.tutorial).toEqual({ stage: 4, total: 5, done: false });
  });

  it('4б. «Собрать всё» тоже засчитывает материалы Гаража', async () => {
    const p = await newbie();
    await build(p, 'kiosk', tutorialCells[0]);
    await finishBuilds(p.id);
    await build(p, 'garage', tutorialCells[1]);
    await finishBuilds(p.id);
    await state(p); // стройка достраивается при загрузке состояния
    await ago(await idOf(p, 'garage'), 2);
    const r = await call(app, 'POST', '/buildings/collect-all', p.token, { operationId: op() });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body.tutorial.stage).toBe(4);
  });

  it('5. после сбора материалов открывается Штаб, после Штаба — Лавочка', async () => {
    const p = await newbie();
    await build(p, 'kiosk', tutorialCells[0]);
    await finishBuilds(p.id);
    await build(p, 'garage', tutorialCells[1]);
    await finishBuilds(p.id);
    await state(p); // стройка достраивается при загрузке состояния
    await ago(await idOf(p, 'garage'), 2);
    await collect(p, await idOf(p, 'garage'));
    expect(await stage(p)).toBe(4);
    expect((await build(p, 'bench', tutorialCells[3])).body.error).toBe('tutorial_locked'); // Лавочка раньше Штаба нельзя
    expect((await build(p, 'hq', tutorialCells[2])).status).toBe(200);
    expect(await stage(p)).toBe(4); // Штаб ещё строится
    await finishBuilds(p.id);
    expect((await state(p)).tutorial.stage).toBe(5);
    // 6. Лавочка
    expect((await build(p, 'bench', tutorialCells[3])).status).toBe(200);
    expect(await stage(p)).toBe(5);
    await finishBuilds(p.id);
    expect((await state(p)).tutorial).toEqual({ stage: 6, total: 5, done: true });
  });

  it('7. после обучения игрок сам выбирает здания: tutorial_locked больше не мешает, действуют обычные требования', async () => {
    const p = await newbie();
    await finishTutorial(p);
    // Качалка: нужен район 2 — это обычное требование, а не обучение
    const gym = await build(p, 'gym', tutorialCells[4]);
    expect(gym.body.error).not.toBe('tutorial_locked');
    // можно строить любые доступные здания в любом порядке
    expect((await build(p, 'kiosk', tutorialCells[5])).status).toBe(200);
    expect((await build(p, 'garage', tutorialCells[6])).status).toBe(200);
    expect((await build(p, 'bench', tutorialCells[7])).status).toBe(200);
    expect(await stage(p)).toBe(TUTORIAL_DONE);
  });

  it('8. прогресс сохраняется после перезапуска и входа с другого устройства', async () => {
    const p = await newbie();
    await build(p, 'kiosk', tutorialCells[0]);
    await finishBuilds(p.id);
    expect(await stage(p)).toBe(2);
    expect((await sql(`SELECT tutorial_stage FROM player_profiles WHERE user_id=$1`, [p.id]))[0].tutorial_stage).toBe(2);
    // «другое устройство»: новый вход тем же Telegram-аккаунтом даёт новый токен
    const again = await login(app, p.tgId ?? (n - 1));
    const st = await state(again);
    expect(st.player.id).toBe(p.id);
    expect(st.tutorial).toEqual({ stage: 2, total: 5, done: false });
    expect(st.district.buildings.some((b: any) => b.type === 'kiosk')).toBe(true);
  });

  it('9. повторное выполнение этапа не выдаёт награду повторно', async () => {
    const p = await newbie();
    await finishTutorial(p);
    const w = await wallet(p);
    const ledger = (await sql(`SELECT count(*)::int n FROM ledger WHERE user_id=$1`, [p.id]))[0].n;
    for (const q of TUTORIAL_STAGES.map((t) => t.questId)) {
      expect((await rewardRows(p, q)).length, q).toBeGreaterThan(0);
      expect((await claim(p, q)).status, q).toBe(400); // вручную второй раз тоже нельзя
    }
    // повторная загрузка состояния ничего не начисляет
    for (let i = 0; i < 3; i++) await state(p);
    // даже если этап откатить в базе (сбой, гонка, ручная правка), факты засчитываются заново без новой награды
    await sql(`UPDATE player_profiles SET tutorial_stage=1 WHERE user_id=$1`, [p.id]);
    expect((await state(p)).tutorial.stage).toBe(TUTORIAL_DONE);
    expect(await wallet(p)).toEqual(w);
    expect((await sql(`SELECT count(*)::int n FROM ledger WHERE user_id=$1`, [p.id]))[0].n).toBe(ledger);
    for (const t of TUTORIAL_STAGES) {
      const rows = await sql(
        `SELECT count(*)::int n FROM operations WHERE user_id=$1 AND reason=$2`,
        [p.id, `quest:${t.questId}:once`],
      );
      expect(rows[0].n, t.questId).toBe(1);
    }
  });

  it('10. два здания не могут занять одну клетку; закрытая клетка недоступна и в обучении', async () => {
    const p = await newbie();
    expect((await build(p, 'kiosk', tutorialCells[0])).status).toBe(200);
    const dup = await build(p, 'kiosk', tutorialCells[0]);
    expect(dup.status).toBe(400);
    expect(dup.body.error).toBe('cell_taken');
    expect((await sql(`SELECT count(*)::int n FROM buildings`))[0].n).toBe(1);
    expect((await build(p, 'kiosk', cellRC(0, 3))).body.error).toBe('cell_excluded'); // внешний край поля исключён
    expect((await build(p, 'kiosk', 0)).body.error).toBe('cell_excluded'); // на объекте двора
    // свободные клетки в HUD считаются по открытым и незанятым: 36 открыто, 1 занята
    const st = await state(p);
    const open = BUILDABLE_CELLS.length;
    expect(open - st.district.buildings.length).toBe(35);
  });

  describe('11. старые аккаунты', () => {
    const migrate = async () => (await import('../src/db')).migrate();
    const dropTutorialColumns = () =>
      sql(`ALTER TABLE player_profiles DROP COLUMN tutorial_stage, DROP COLUMN tutorial_collected`);

    it('у кого уже есть здания, обучение считается пройденным: заново не начинают, награды не получают', async () => {
      // как в старой версии: игрок построил здание и забрал награду прежнего задания
      const legacy = await onboarded(app, n++, undefined, { tutorial: true });
      await grant(app, admin.token, legacy.id, 'rubles', 5000);
      await grant(app, admin.token, legacy.id, 'materials', 5000);
      await build(legacy, 'kiosk', tutorialCells[0]);
      await finishBuilds(legacy.id);
      const fresh = await onboarded(app, n++, undefined, { tutorial: true }); // район без зданий
      const noDistrict = await login(app, n++);

      await dropTutorialColumns(); // база «до обновления»
      await migrate();

      const st = async (p: any) => (await sql(`SELECT tutorial_stage FROM player_profiles WHERE user_id=$1`, [p.id]))[0].tutorial_stage;
      expect(await st(legacy)).toBe(TUTORIAL_DONE);
      expect(await st(fresh)).toBe(1);
      expect(await st(noDistrict)).toBe(1);

      // загрузка состояния у старого игрока: ничего не начисляется, здания на месте
      const ledgerBefore = (await sql(`SELECT count(*)::int n FROM ledger WHERE user_id=$1`, [legacy.id]))[0].n;
      const w = await wallet(legacy);
      const s = await state(legacy);
      expect(s.tutorial).toEqual({ stage: 6, total: 5, done: true });
      expect(s.district.buildings.length).toBe(1);
      expect(await wallet(legacy)).toEqual(w);
      expect((await sql(`SELECT count(*)::int n FROM ledger WHERE user_id=$1`, [legacy.id]))[0].n).toBe(ledgerBefore);
      // и могут строить любое доступное здание сразу
      expect((await build(legacy, 'garage', tutorialCells[1])).status).toBe(200);
      expect((await build(legacy, 'hq', tutorialCells[2])).status).toBe(200);

      // новичок после обновления проходит обучение с первого этапа
      expect((await state(fresh)).tutorial.stage).toBe(1);
    });

    it('повторный запуск миграции не трогает уже выставленные этапы', async () => {
      const p = await newbie();
      await build(p, 'kiosk', tutorialCells[0]);
      await finishBuilds(p.id);
      expect(await stage(p)).toBe(2);
      await migrate();
      await migrate();
      expect(await stage(p)).toBe(2);
    });

    it('игрок со старой наградой за первое здание не получает её второй раз', async () => {
      const legacy = await onboarded(app, n++, undefined, { tutorial: true });
      await grant(app, admin.token, legacy.id, 'rubles', 5000);
      await grant(app, admin.token, legacy.id, 'materials', 5000);
      await build(legacy, 'kiosk', tutorialCells[0]);
      await finishBuilds(legacy.id);
      // старая версия: награда за «первое здание» уже получена (под другим operationId), строка прогресса есть
      await sql(
        `INSERT INTO quest_progress(user_id, quest_id, period, progress, claimed) VALUES ($1,'t_build','once',1,true)
         ON CONFLICT (user_id, quest_id, period) DO UPDATE SET progress=1, claimed=true`,
        [legacy.id],
      );
      const w = await wallet(legacy);
      await sql(`UPDATE player_profiles SET tutorial_stage=1 WHERE user_id=$1`, [legacy.id]);
      await state(legacy);
      expect((await wallet(legacy)).rubles).toBe(w.rubles); // за этап 1 повторной награды нет
      expect((await rewardRows(legacy, 't_build')).length).toBe(0);
    });
  });
});
