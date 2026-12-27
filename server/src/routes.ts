import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import {
  BUILDING_BY_ID,
  COLORS,
  EMBLEMS,
  LIMITS,
  START_RESOURCES,
  RESOURCES,
  type Cost,
  QUESTS,
  buildCost,
  buildTime,
  canBuyCell,
  buildingFootprintCells,
  cellPrice,
  isBuildableCell,
  canPlaceBuildingAt,
  cellUnlocked,
  districtLevelFromPrestige,
  tutorialAllowsBuild,
  maxLevelOf,
  requiredDistrictLevel,
} from '@rayon/shared';
import { tx, type Db } from './db';
import { applyOperation, negate, operationDone } from './economy';
import { env } from './env';
import { bad, GameError } from './errors';
import {
  checkAchievements,
  claimQuest,
  collectedBy,
  finalizeBuildings,
  syncPrestige,
  getQuestStates,
  loadCells,
  loadState,
  markGarageCollected,
  syncTutorial,
  tutorialStageOf,
  pendingOf,
  storageMultOf,
  trackEvent,
  trackOnce,
  trackQuest,
} from './game';
import { validateInitData } from './telegram';
import { cleanName, containsBanned } from './validation';

type Auth = (req: FastifyRequest, reply: FastifyReply) => Promise<void>;
const opId = z.string().min(8).max(64);

export function registerRoutes(app: FastifyInstance, authenticate: Auth) {
  const pre = { preHandler: authenticate };

  // ---------- Этап 2: авторизация ----------
  app.post('/auth/telegram', async (req) => {
    const body = z
      .object({
        initData: z.string().max(4096).optional(),
        dev: z
          .object({ id: z.union([z.string(), z.number()]), name: z.string().max(40) })
          .optional(),
      })
      .parse(req.body);

    let tgId: string;
    let name: string;
    if (body.initData) {
      if (!env.BOT_TOKEN) throw new GameError(500, 'no_bot_token', 'На сервере не задан BOT_TOKEN');
      const u = validateInitData(body.initData, env.BOT_TOKEN, env.INITDATA_MAX_AGE_SEC);
      tgId = String(u.id);
      name = [u.first_name, u.last_name].filter(Boolean).join(' ') || u.username || `Игрок${u.id}`;
    } else if (body.dev && env.DEV_AUTH && env.MODE !== 'strict') {
      tgId = `dev:${body.dev.id}`;
      name = body.dev.name || `Dev${body.dev.id}`;
    } else {
      throw new GameError(401, 'bad_init_data', 'Откройте игру из Telegram');
    }
    name = name.trim().slice(0, 24) || 'Игрок';

    const token = await tx(async (c) => {
      const r = await c.query(
        `INSERT INTO users(tg_id, name) VALUES ($1,$2)
         ON CONFLICT (tg_id) DO UPDATE SET last_login_at = now()
         RETURNING id, banned, (xmax = 0) AS inserted`,
        [tgId, name],
      );
      const { id, banned, inserted } = r.rows[0];
      if (banned) throw new GameError(403, 'banned', 'Аккаунт заблокирован');
      if (inserted) {
        if (containsBanned(name))
          await c.query(`UPDATE users SET name=$2 WHERE id=$1`, [id, `Игрок${id}`]);
        await c.query(`INSERT INTO player_profiles(user_id) VALUES ($1)`, [id]);
        await c.query(`INSERT INTO wallets(user_id) VALUES ($1)`, [id]);
        await applyOperation(c, id, 'start', 'start_bonus', START_RESOURCES);
        await trackOnce(c, id, 'signup');
      }
      await trackEvent(c, id, 'login');
      await trackQuest(c, id, 'login');
      return app.jwt.sign({ uid: id }, { expiresIn: '7d' });
    });
    const state = await tx(async (c) => {
      const id = (app.jwt.decode(token) as { uid: number }).uid;
      return loadState(c, id);
    });
    return { token, state };
  });

  app.get('/me/state', pre, async (req) => tx((c) => loadState(c, req.uid)));

  // ---------- Этап 10: профиль ----------
  app.patch('/profile', pre, async (req) => {
    const body = z.object({ name: z.string() }).parse(req.body);
    const name = cleanName(body.name, 2, 24, 'Имя');
    return tx(async (c) => {
      await c.query(`UPDATE users SET name=$2 WHERE id=$1`, [req.uid, name]);
      return loadState(c, req.uid);
    });
  });

  // ---------- Этап 3: район ----------
  app.post('/district', pre, async (req) => {
    const body = z
      .object({ name: z.string(), emblem: z.string(), color: z.string() })
      .parse(req.body);
    const name = cleanName(
      body.name,
      LIMITS.DISTRICT_NAME_MIN,
      LIMITS.DISTRICT_NAME_MAX,
      'Название района',
    );
    if (!EMBLEMS.includes(body.emblem)) throw bad('bad_emblem', 'Неизвестная эмблема');
    if (!COLORS.includes(body.color)) throw bad('bad_color', 'Неизвестный цвет');

    return tx(async (c) => {
      const has = await c.query(`SELECT 1 FROM districts WHERE user_id=$1`, [req.uid]);
      if (has.rowCount) throw bad('district_exists', 'У вас уже есть район');
      const dup = await c.query(`SELECT 1 FROM districts WHERE name_lower=$1`, [
        name.toLowerCase(),
      ]);
      if (dup.rowCount) throw new GameError(409, 'name_taken', 'Район с таким названием уже есть');
      await c.query(
        `INSERT INTO districts(user_id, name, name_lower, emblem, color) VALUES ($1,$2,$3,$4,$5)`,
        [req.uid, name, name.toLowerCase(), body.emblem, body.color],
      );
      await trackQuest(c, req.uid, 'district_created');
      await trackOnce(c, req.uid, 'onboarding_district_created');
      return loadState(c, req.uid);
    });
  });

  // ---------- Этап 5: здания ----------
  async function lockDistrict(c: Db, uid: number) {
    const d = await c.query(`SELECT * FROM districts WHERE user_id=$1 FOR UPDATE`, [uid]);
    if (!d.rows[0]) throw bad('no_district', 'Сначала создайте район');
    return d.rows[0] as { id: number; prestige: number };
  }

  // Единый порядок блокировок для транзакций игрока:
  // district -> player_profiles -> wallets. syncTutorial() выдаёт награды
  // после блокировки профиля, поэтому профиль должен быть захвачен до любого кошелька.
  async function lockPlayerProfile(c: Db, uid: number) {
    await c.query(`SELECT user_id FROM player_profiles WHERE user_id=$1 FOR UPDATE`, [uid]);
  }

  async function checkRequirements(
    c: Db,
    district: { id: number; prestige: number },
    type: string,
    targetLevel: number,
  ) {
    const def = BUILDING_BY_ID[type];
    const lvl = districtLevelFromPrestige(district.prestige);
    const needLvl = requiredDistrictLevel(def, targetLevel);
    if (lvl < needLvl) throw bad('level_required', `Нужен уровень района ${needLvl}`);
    for (const req of def.requiresBuildings) {
      const r = await c.query(
        `SELECT 1 FROM buildings WHERE district_id=$1 AND type=$2 AND level>=1`,
        [district.id, req],
      );
      if (!r.rowCount)
        throw bad('building_required', `Сначала постройте: ${BUILDING_BY_ID[req].name}`);
    }
  }

  app.post('/buildings/build', pre, async (req) => {
    const body = z
      .object({
        cell: z
          .number()
          .int()
          .min(0)
          .max(LIMITS.GRID_SIZE ** 2 - 1),
        type: z.string(),
        operationId: opId,
      })
      .strict() // лишние поля (prestige, level, finishAt…) — отказ, а не молчаливый пропуск
      .parse(req.body);
    const def = BUILDING_BY_ID[body.type];
    if (!def) throw bad('bad_building', 'Неизвестное здание');

    return tx(async (c) => {
      const d = await lockDistrict(c, req.uid);
      await lockPlayerProfile(c, req.uid);
      if (await operationDone(c, req.uid, body.operationId)) return loadState(c, req.uid);
      await finalizeBuildings(c, req.uid);
      d.prestige = await syncPrestige(c, d.id, req.uid); // из зданий, колонке не верим

      // обучение: нельзя перескочить этап — «будущие» здания закрыты, пока не выполнено текущее задание
      await syncTutorial(c, req.uid);
      if (!tutorialAllowsBuild(body.type, await tutorialStageOf(c, req.uid))) {
        throw bad('tutorial_locked', 'Сначала выполните текущее обучающее задание');
      }

      // клетки на объектах окружения (дом, кусты, ограда, лавочки, тренажёры) исключены из строительной сетки
      if (!isBuildableCell(body.cell)) {
        throw bad('cell_excluded', 'На этой клетке нельзя строить: здесь объект двора');
      }
      const owned = await loadCells(c, d.id); // открытые клетки — только из базы, клиенту не верим
      if (!cellUnlocked(body.cell, owned.cells)) {
        throw bad('cell_locked', 'Эта клетка закрыта: сначала купите её');
      }
      if (def.maxCount) {
        const cnt = await c.query(
          `SELECT count(*)::int n FROM buildings WHERE district_id=$1 AND type=$2`,
          [d.id, body.type],
        );
        if (cnt.rows[0].n >= def.maxCount) {
          throw bad('max_count', `Можно иметь не больше ${def.maxCount}: ${def.name}`);
        }
      }
      const existing = await c.query(`SELECT cell FROM buildings WHERE district_id=$1`, [d.id]);
      const existingAnchors = existing.rows.map((row) => Number(row.cell));
      if (existingAnchors.includes(body.cell)) {
        throw bad('cell_taken', 'Эта клетка уже занята другим зданием');
      }
      // Некорректные старые записи вне строительной зоны не должны блокировать весь двор.
      const validAnchors = existingAnchors.filter((anchor) => {
        const footprint = buildingFootprintCells(anchor);
        return !!footprint && footprint.every(isBuildableCell);
      });
      if (!canPlaceBuildingAt(body.cell, owned.cells, validAnchors)) {
        throw bad('building_footprint', 'Здание занимает 2×2 клетки. Выберите свободную площадку внутри двора');
      }
      await checkRequirements(c, d, body.type, 1);

      const pay = await applyOperation(
        c,
        req.uid,
        body.operationId,
        `build:${body.type}`,
        negate(buildCost(def, 1)),
      );
      if (pay.applied) {
        await c.query(
          `INSERT INTO buildings(district_id, cell, type, level, build_target_level, build_finish_at)
           VALUES ($1,$2,$3,0,1, now() + ($4 || ' seconds')::interval)`,
          [d.id, body.cell, body.type, String(buildTime(def, 1))],
        );
        await trackQuest(c, req.uid, 'buildings_built');
        await trackOnce(c, req.uid, 'first_build');
        await checkAchievements(c, req.uid);
      }
      return loadState(c, req.uid);
    });
  });

  // ---------- Двор: покупка закрытой клетки ----------
  app.post('/cells/unlock', pre, async (req) => {
    const body = z
      .object({
        cell: z
          .number()
          .int()
          .min(0)
          .max(LIMITS.GRID_SIZE ** 2 - 1),
        operationId: opId,
      })
      .strict() // цену, список клеток и прочее сервер считает сам: лишнее поле — отказ
      .parse(req.body);

    return tx(async (c) => {
      const d = await lockDistrict(c, req.uid);
      await lockPlayerProfile(c, req.uid);
      if (await operationDone(c, req.uid, body.operationId)) return loadState(c, req.uid);

      if (!isBuildableCell(body.cell)) {
        throw bad('cell_excluded', 'Эту клетку нельзя купить: на ней объект двора');
      }
      const owned = await loadCells(c, d.id);
      if (cellUnlocked(body.cell, owned.cells)) {
        throw bad('cell_already_open', 'Эта клетка уже открыта');
      }
      if (!canBuyCell(body.cell, owned.cells)) {
        throw bad('cell_not_adjacent', 'Можно купить только клетку рядом с уже открытой');
      }
      const price = cellPrice(owned.paid);
      if (!price) throw bad('no_cells_left', 'Все клетки двора уже открыты');

      const pay = await applyOperation(
        c,
        req.uid,
        body.operationId,
        `cell:${body.cell}`,
        negate(price),
      );
      if (pay.applied) {
        await c.query(`INSERT INTO district_cells(district_id, cell) VALUES ($1,$2)`, [
          d.id,
          body.cell,
        ]);
        await trackEvent(c, req.uid, 'cell_unlocked', { cell: body.cell, n: owned.paid + 1 });
      }
      return loadState(c, req.uid);
    });
  });

  app.post('/buildings/:id/upgrade', pre, async (req) => {
    const { id } = z.object({ id: z.coerce.number().int() }).parse(req.params);
    const body = z.object({ operationId: opId }).strict().parse(req.body);

    return tx(async (c) => {
      const d = await lockDistrict(c, req.uid);
      await lockPlayerProfile(c, req.uid);
      if (await operationDone(c, req.uid, body.operationId)) return loadState(c, req.uid);
      await finalizeBuildings(c, req.uid);
      d.prestige = await syncPrestige(c, d.id, req.uid); // из зданий, колонке не верим

      const r = await c.query(
        `SELECT *, now() AS db_now FROM buildings WHERE id=$1 AND district_id=$2 FOR UPDATE`,
        [id, d.id],
      );
      const b = r.rows[0];
      if (!b) throw new GameError(404, 'no_building', 'Здание не найдено');
      if (b.build_finish_at || b.level < 1) throw bad('under_construction', 'Здание ещё строится');
      const def = BUILDING_BY_ID[b.type];
      if (b.level >= maxLevelOf(def)) throw bad('max_level', 'Максимальный уровень');
      const target = b.level + 1;
      await checkRequirements(c, d, b.type, target);

      const pay = await applyOperation(
        c,
        req.uid,
        body.operationId,
        `upgrade:${b.type}:${target}`,
        negate(buildCost(def, target)),
      );
      if (pay.applied) {
        // накопленное до улучшения забираем автоматически
        const all = await c.query(`SELECT type, level FROM buildings WHERE district_id=$1`, [d.id]);
        const pend = pendingOf(
          b.type,
          b.level,
          new Date(b.last_collect_at),
          null,
          new Date(b.db_now),
          storageMultOf(all.rows),
        );
        if (Object.keys(pend).length) {
          await applyOperation(
            c,
            req.uid,
            `${body.operationId}:pc`,
            'collect_before_upgrade',
            pend,
          );
        }
        await c.query(
          `UPDATE buildings SET build_target_level=$2, build_finish_at = now() + ($3 || ' seconds')::interval WHERE id=$1`,
          [id, target, String(buildTime(def, target))],
        );
        await trackQuest(c, req.uid, 'buildings_built');
        await trackQuest(c, req.uid, 'upgrades');
      }
      return loadState(c, req.uid);
    });
  });

  app.post('/buildings/:id/collect', pre, async (req) => {
    const { id } = z.object({ id: z.coerce.number().int() }).parse(req.params);
    const body = z.object({ operationId: opId }).strict().parse(req.body);

    return tx(async (c) => {
      const d = await lockDistrict(c, req.uid);
      await lockPlayerProfile(c, req.uid);
      // повтор того же запроса — ничего не зачисляем второй раз, просто отдаём текущее состояние
      if (await operationDone(c, req.uid, body.operationId)) return loadState(c, req.uid);
      await finalizeBuildings(c, req.uid);
      const r = await c.query(
        `SELECT *, now() AS db_now FROM buildings WHERE id=$1 AND district_id=$2 FOR UPDATE`,
        [id, d.id],
      );
      const b = r.rows[0];
      if (!b) throw new GameError(404, 'no_building', 'Здание не найдено');
      if (b.build_finish_at) throw bad('under_construction', 'Здание ещё строится');
      const all = await c.query(`SELECT type, level FROM buildings WHERE district_id=$1`, [d.id]);
      const pend = pendingOf(
        b.type,
        b.level,
        new Date(b.last_collect_at),
        null,
        new Date(b.db_now), // время — только серверное
        storageMultOf(all.rows),
      );
      if (!Object.keys(pend).length) throw bad('nothing_to_collect', 'Пока нечего собирать');

      const res = await applyOperation(c, req.uid, body.operationId, `collect:${b.type}`, pend);
      if (res.applied) {
        await c.query(`UPDATE buildings SET last_collect_at=$2 WHERE id=$1`, [id, b.db_now]);
        if (b.type === 'garage' && (pend.materials ?? 0) > 0) await markGarageCollected(c, req.uid);
        await trackQuest(c, req.uid, 'collects');
        await trackOnce(c, req.uid, 'first_collect');
        await checkAchievements(c, req.uid);
      }
      return {
        ...(await loadState(c, req.uid)),
        collected: await collectedBy(c, req.uid, body.operationId),
      };
    });
  });

  /** Собрать всё накопленное со всех зданий района одной операцией */
  app.post('/buildings/collect-all', pre, async (req) => {
    const body = z.object({ operationId: opId }).strict().parse(req.body);

    return tx(async (c) => {
      const d = await lockDistrict(c, req.uid);
      await lockPlayerProfile(c, req.uid);
      if (await operationDone(c, req.uid, body.operationId)) return loadState(c, req.uid);
      await finalizeBuildings(c, req.uid);
      const r = await c.query(
        `SELECT *, now() AS db_now FROM buildings WHERE district_id=$1 ORDER BY cell FOR UPDATE`,
        [d.id],
      );
      const mult = storageMultOf(r.rows);
      const total: Cost = {};
      const ids: number[] = [];
      let garageCollected = false;
      for (const b of r.rows) {
        const pend = pendingOf(
          b.type,
          b.level,
          new Date(b.last_collect_at),
          b.build_finish_at ? new Date(b.build_finish_at) : null,
          new Date(b.db_now),
          mult,
        );
        if (!Object.keys(pend).length) continue;
        ids.push(b.id);
        if (b.type === 'garage' && (pend.materials ?? 0) > 0) garageCollected = true;
        for (const k of RESOURCES) if (pend[k]) total[k] = (total[k] ?? 0) + (pend[k] as number);
      }
      if (!ids.length) throw bad('nothing_to_collect', 'Пока нечего собирать');

      const res = await applyOperation(c, req.uid, body.operationId, 'collect_all', total);
      if (res.applied) {
        await c.query(`UPDATE buildings SET last_collect_at=now() WHERE id = ANY($1::int[])`, [
          ids,
        ]);
        if (garageCollected) await markGarageCollected(c, req.uid);
        await trackQuest(c, req.uid, 'collects', ids.length);
        await trackOnce(c, req.uid, 'first_collect');
        await trackEvent(c, req.uid, 'collect_all', { buildings: ids.length });
        await checkAchievements(c, req.uid);
      }
      return {
        ...(await loadState(c, req.uid)),
        collected: await collectedBy(c, req.uid, body.operationId),
      };
    });
  });

  // ---------- Этап 7: задания ----------
  app.get('/quests', pre, async (req) =>
    tx(async (c) => ({ defs: QUESTS, states: await getQuestStates(c, req.uid) })),
  );

  app.post('/quests/:id/claim', pre, async (req) => {
    const { id } = z.object({ id: z.string() }).parse(req.params);
    const body = z.object({ operationId: opId }).strict().parse(req.body);
    return tx(async (c) => {
      // Квестовая награда меняет кошелёк и XP. Сначала берём район (если он уже создан),
      // затем профиль и только после этого кошелёк внутри claimQuest().
      await c.query(`SELECT id FROM districts WHERE user_id=$1 FOR UPDATE`, [req.uid]);
      await lockPlayerProfile(c, req.uid);
      if (!(await operationDone(c, req.uid, body.operationId))) {
        await claimQuest(c, req.uid, id, body.operationId);
      }
      await checkAchievements(c, req.uid);
      return { state: await loadState(c, req.uid), states: await getQuestStates(c, req.uid) };
    });
  });

  // ---------- Этап 8: банда ----------
  app.post('/gang', pre, async (req) => {
    const body = z
      .object({ name: z.string(), emblem: z.string(), motto: z.string().max(200).default('') })
      .parse(req.body);
    const name = cleanName(body.name, LIMITS.GANG_NAME_MIN, LIMITS.GANG_NAME_MAX, 'Название банды');
    const motto = body.motto.trim().replace(/\s+/g, ' ');
    if (motto.length > LIMITS.MOTTO_MAX)
      throw bad('bad_motto', `Девиз: до ${LIMITS.MOTTO_MAX} символов`);
    if (motto && containsBanned(motto)) throw bad('banned_word', 'Девиз: недопустимое слово');
    if (!EMBLEMS.includes(body.emblem)) throw bad('bad_emblem', 'Неизвестная эмблема');

    return tx(async (c) => {
      const d = await lockDistrict(c, req.uid);
      await lockPlayerProfile(c, req.uid);
      const has = await c.query(`SELECT 1 FROM gangs WHERE user_id=$1`, [req.uid]);
      if (has.rowCount) throw bad('gang_exists', 'У вас уже есть банда');
      const dup = await c.query(`SELECT 1 FROM gangs WHERE name_lower=$1`, [name.toLowerCase()]);
      if (dup.rowCount) throw new GameError(409, 'name_taken', 'Банда с таким названием уже есть');
      await c.query(
        `INSERT INTO gangs(user_id, district_id, name, name_lower, emblem, motto) VALUES ($1,$2,$3,$4,$5,$6)`,
        [req.uid, d.id, name, name.toLowerCase(), body.emblem, motto],
      );
      await trackQuest(c, req.uid, 'gang_created');
      await trackOnce(c, req.uid, 'onboarding_gang_created');
      await checkAchievements(c, req.uid);
      return loadState(c, req.uid);
    });
  });
}
