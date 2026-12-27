import {
  ACHIEVEMENTS,
  BUILDING_BY_ID,
  DISTRICT_LEVEL_THRESHOLDS,
  TUTORIAL_DONE,
  TUTORIAL_STAGES,
  TUTORIAL_TOTAL,
  cellPrice,
  isStartCell,
  GANG_LEVEL_THRESHOLDS,
  LIMITS,
  QUESTS,
  districtLevelFromPrestige,
  gangLevelFromAuthority,
  pendingProduction,
  productionPerHour,
  storageCapacity,
  fullAtMs,
  prestigeOf,
  storageMultiplier,
  type BuildingDTO,
  type Cost,
  type DistrictDTO,
  type GangDTO,
  type QuestMetric,
  type QuestStateDTO,
  type ResourceId,
  type StateDTO,
  type TutorialDTO,
} from '@rayon/shared';
import type { Db } from './db';
import { applyOperation } from './economy';
import { env } from './env';
import { GameError } from './errors';

// ---------- аналитика ----------
export async function trackEvent(c: Db, userId: number, name: string, props: object = {}) {
  await c.query(`INSERT INTO events(user_id, name, props) VALUES ($1,$2,$3)`, [
    userId,
    name,
    JSON.stringify(props),
  ]);
}
/** событие воронки — только первый раз у игрока */
export async function trackOnce(c: Db, userId: number, name: string, props: object = {}) {
  // Уникальный частичный индекс на (user_id, once_key) атомарно защищает
  // одноразовые события от двух параллельных транзакций.
  await c.query(
    `INSERT INTO events(user_id, name, props, once_key)
     VALUES ($1,$2,$3,$2)
     ON CONFLICT (user_id, once_key) WHERE once_key IS NOT NULL DO NOTHING`,
    [userId, name, JSON.stringify(props)],
  );
}

// ---------- задания ----------
const todayUtc = () => new Date().toISOString().slice(0, 10);
const periodOf = (kind: string) => (kind === 'daily' ? todayUtc() : 'once');

export async function trackQuest(c: Db, userId: number, metric: QuestMetric, n = 1) {
  for (const q of QUESTS.filter((x) => x.metric === metric)) {
    await c.query(
      `INSERT INTO quest_progress(user_id, quest_id, period, progress) VALUES ($1,$2,$3,LEAST($4::int,$5::int))
       ON CONFLICT (user_id, quest_id, period)
       DO UPDATE SET progress = LEAST(quest_progress.progress + $4::int, $5::int)`,
      [userId, q.id, periodOf(q.kind), n, q.target],
    );
  }
}

export async function getQuestStates(c: Db, userId: number): Promise<QuestStateDTO[]> {
  const r = await c.query(
    `SELECT quest_id, period, progress, claimed FROM quest_progress WHERE user_id=$1`,
    [userId],
  );
  return QUESTS.map((q) => {
    const row = r.rows.find((x) => x.quest_id === q.id && x.period === periodOf(q.kind));
    const progress = row?.progress ?? 0;
    return { id: q.id, progress, completed: progress >= q.target, claimed: !!row?.claimed };
  });
}

export async function claimQuest(c: Db, userId: number, questId: string, operationId: string) {
  const q = QUESTS.find((x) => x.id === questId);
  if (!q) throw new GameError(404, 'no_quest', 'Задание не найдено');
  const period = periodOf(q.kind);
  const upd = await c.query(
    `UPDATE quest_progress SET claimed=true
     WHERE user_id=$1 AND quest_id=$2 AND period=$3 AND claimed=false AND progress >= $4
     RETURNING 1`,
    [userId, questId, period, q.target],
  );
  if (upd.rowCount === 0) throw new GameError(400, 'cannot_claim', 'Награду нельзя забрать');
  await applyOperation(c, userId, operationId, `quest:${questId}:${period}`, q.reward);
  await addXp(c, userId, q.xp);
  await trackEvent(c, userId, 'quest_claimed', { quest: questId });
  await trackOnce(c, userId, 'first_quest_claimed');
}

// ---------- обучение ----------
/** Этап обучения игрока (1..5 — текущий, 6 — пройдено) */
export async function tutorialStageOf(c: Db, userId: number): Promise<number> {
  const r = await c.query(`SELECT tutorial_stage FROM player_profiles WHERE user_id=$1`, [userId]);
  return r.rows[0]?.tutorial_stage ?? TUTORIAL_DONE;
}

/**
 * Проверяет текущий этап обучения по серверным фактам и, если он выполнен, засчитывает его, выдаёт награду
 * (один раз) и открывает следующий. Клиент ничего не отмечает: здание должно быть реально построено и
 * достроено, материалы Гаража — реально собраны. Вызывается при каждой загрузке состояния.
 */
export async function syncTutorial(c: Db, userId: number): Promise<void> {
  const p = await c.query(
    `SELECT tutorial_stage, tutorial_collected FROM player_profiles WHERE user_id=$1 FOR UPDATE`,
    [userId],
  );
  if (!p.rows[0]) return;
  const start: number = p.rows[0].tutorial_stage;
  if (start >= TUTORIAL_DONE) return;
  const dist = await c.query(`SELECT id FROM districts WHERE user_id=$1`, [userId]);
  if (!dist.rows[0]) return; // обучение начинается после создания района
  let stage = start;
  while (stage <= TUTORIAL_TOTAL) {
    const def = TUTORIAL_STAGES[stage - 1];
    let ok: boolean;
    if (def.kind === 'build') {
      const r = await c.query(
        `SELECT 1 FROM buildings WHERE district_id=$1 AND type=$2 AND level>=1 LIMIT 1`,
        [dist.rows[0].id, def.building],
      );
      ok = !!r.rowCount;
    } else {
      ok = !!p.rows[0].tutorial_collected;
    }
    if (!ok) break;
    await completeTutorialQuest(c, userId, def.questId);
    await trackEvent(c, userId, 'tutorial_stage_done', { stage });
    stage++;
  }
  if (stage !== start) {
    await c.query(`UPDATE player_profiles SET tutorial_stage=$2 WHERE user_id=$1`, [userId, stage]);
    if (stage >= TUTORIAL_DONE) await trackOnce(c, userId, 'tutorial_completed');
  }
}

/** Засчитывает обучающее задание и выдаёт награду ровно один раз (повтор ничего не даёт) */
async function completeTutorialQuest(c: Db, userId: number, questId: string) {
  const q = QUESTS.find((x) => x.id === questId)!;
  await c.query(
    `INSERT INTO quest_progress(user_id, quest_id, period, progress) VALUES ($1,$2,'once',$3)
     ON CONFLICT (user_id, quest_id, period) DO UPDATE SET progress = GREATEST(quest_progress.progress, $3)`,
    [userId, questId, q.target],
  );
  const upd = await c.query(
    `UPDATE quest_progress SET claimed=true
     WHERE user_id=$1 AND quest_id=$2 AND period='once' AND claimed=false RETURNING 1`,
    [userId, questId],
  );
  if (!upd.rowCount) return; // награда уже была выдана
  await applyOperation(c, userId, `tutorial:${questId}`, `quest:${questId}:once`, q.reward);
  await addXp(c, userId, q.xp);
  await trackEvent(c, userId, 'quest_claimed', { quest: questId, auto: true });
}

/** Сервер видел, что материалы Гаража собраны: это и есть условие этапа 3 */
export async function markGarageCollected(c: Db, userId: number) {
  await c.query(
    `UPDATE player_profiles SET tutorial_collected=true WHERE user_id=$1 AND tutorial_collected=false`,
    [userId],
  );
}

// ---------- профиль ----------
export async function addXp(c: Db, userId: number, xp: number) {
  await c.query(
    `UPDATE player_profiles SET xp = xp + $2, level = (xp + $2) / $3 + 1 WHERE user_id=$1`,
    [userId, xp, LIMITS.XP_PER_LEVEL],
  );
}

export async function checkAchievements(c: Db, userId: number) {
  const earned = new Set<string>();

  const b = await c.query(
    `SELECT b.type, b.level FROM buildings b JOIN districts d ON d.id=b.district_id WHERE d.user_id=$1`,
    [userId],
  );
  if (b.rowCount) earned.add('first_build');
  if (b.rows.some((x) => x.type === 'hq' && x.level >= 1)) earned.add('hq_built');
  if (b.rows.some((x) => x.level >= 3)) earned.add('max_level');
  const g = await c.query(`SELECT 1 FROM gangs WHERE user_id=$1`, [userId]);
  if (g.rowCount) earned.add('gang_leader');
  const d = await c.query(`SELECT id FROM districts WHERE user_id=$1`, [userId]);
  if (d.rows[0] && districtLevelFromPrestige(prestigeOf(b.rows)) >= 3) earned.add('level_3');
  const w = await c.query(`SELECT rubles FROM wallets WHERE user_id=$1`, [userId]);
  if (w.rows[0]?.rubles >= 1000) earned.add('rich');

  const valid = ACHIEVEMENTS.map((a) => a.id);
  const newlyEarned = [...earned].filter((id) => valid.includes(id));
  // UPDATE сам блокирует строку профиля. Объединяем с актуальным массивом в БД,
  // а не заменяем его снимком из SELECT: так параллельные проверки не теряют
  // достижение, записанное другой транзакцией. Сравнение по составу также
  // корректно убирает устаревшие идентификаторы.
  await c.query(
    `UPDATE player_profiles
     SET achievements = ARRAY(
       SELECT DISTINCT achievement
       FROM unnest(player_profiles.achievements || $2::text[]) AS achievement
       WHERE achievement = ANY($3::text[])
       ORDER BY achievement
     )
     WHERE user_id=$1`,
    [userId, newlyEarned, valid],
  );
}

// ---------- здания ----------
/** Уровень штаба района → множитель ёмкости хранилищ */
export function storageMultOf(buildings: { type: string; level: number }[]): number {
  const hq = buildings.find((b) => b.type === 'hq');
  return storageMultiplier(hq?.level ?? 0);
}

/** Производительность, лимит и время заполнения здания — всегда считаются на сервере */
export function productionInfo(
  b: {
    type: string;
    level: number;
    last_collect_at: Date | string;
    build_finish_at: Date | string | null;
  },
  mult: number,
): Pick<BuildingDTO, 'perHour' | 'capacity' | 'fullAt'> {
  const def = BUILDING_BY_ID[b.type];
  if (!def || b.level < 1) return { perHour: {}, capacity: {}, fullAt: null };
  const full = b.build_finish_at
    ? null
    : fullAtMs(def, b.level, new Date(b.last_collect_at).getTime(), mult);
  return {
    perHour: productionPerHour(def, b.level),
    capacity: storageCapacity(def, b.level, mult),
    fullAt: full === null ? null : new Date(full).toISOString(),
  };
}

/** Что реально зачислено операцией (по журналу), для уведомления игроку */
export async function collectedBy(c: Db, userId: number, operationId: string): Promise<Cost> {
  const r = await c.query(
    `SELECT resource, delta FROM ledger WHERE user_id=$1 AND operation_id=$2 AND delta > 0`,
    [userId, operationId],
  );
  const out: Cost = {};
  for (const row of r.rows) out[row.resource as ResourceId] = row.delta;
  return out;
}

export function pendingOf(
  type: string,
  level: number,
  lastCollectAt: Date,
  buildFinishAt: Date | null,
  now = new Date(),
  storageMult = 1,
): Cost {
  const def = BUILDING_BY_ID[type];
  if (!def || buildFinishAt) return {};
  return pendingProduction(def, level, lastCollectAt.getTime(), now.getTime(), storageMult);
}

/**
 * Престиж района — производная величина: сумма престижа достроенных зданий (по их текущему уровню;
 * стройка и улучшение «в процессе» ничего не дают). Колонка districts.prestige — только кэш для рейтинга.
 * Все проверки (уровень района, открытые клетки, требования зданий) берут значение отсюда,
 * а не из колонки, поэтому подмена колонки ничего не даёт: она тут же исправляется.
 * Возвращает актуальный престиж; при смене уровня района пишет событие district_level_up.
 */
export async function syncPrestige(c: Db, districtId: number, userId?: number): Promise<number> {
  const b = await c.query(`SELECT type, level FROM buildings WHERE district_id=$1`, [districtId]);
  const prestige = prestigeOf(b.rows);
  const old = await c.query(`SELECT user_id, prestige FROM districts WHERE id=$1 FOR UPDATE`, [
    districtId,
  ]);
  if (!old.rows[0]) return prestige;
  if (old.rows[0].prestige !== prestige) {
    await c.query(`UPDATE districts SET prestige=$2 WHERE id=$1`, [districtId, prestige]);
    const from = districtLevelFromPrestige(old.rows[0].prestige);
    const to = districtLevelFromPrestige(prestige);
    if (to > from) {
      // Расширение территории при достижении уровня. Новые клетки открываются бесплатно
      // один раз и сохраняются в district_cells; купленные ранее клетки/здания не трогаем.
      // Уровень 2: квадрат 6x6 в центре поля 8x8. Уровень 3+: всё поле 8x8.
      const side = to >= 3 ? 8 : to >= 2 ? 6 : 4;
      const start = (LIMITS.GRID_SIZE - side) / 2;
      const cells: number[] = [];
      for (let row = start; row < start + side; row++) {
        for (let col = start; col < start + side; col++) {
          const cell = row * LIMITS.GRID_SIZE + col;
          if (!isStartCell(cell)) cells.push(cell);
        }
      }
      for (const cell of cells) {
        await c.query(
          `INSERT INTO district_cells(district_id, cell, source) VALUES ($1,$2,'level_unlock') ON CONFLICT (district_id, cell) DO NOTHING`,
          [districtId, cell],
        );
      }
      await trackEvent(c, userId ?? old.rows[0].user_id, 'district_level_up', {
        from,
        to,
        prestige,
        unlockedCells: cells.length,
      });
    }
  }
  return prestige;
}
export const recomputePrestige = (c: Db, districtId: number) => syncPrestige(c, districtId);

/** Сверка: престиж в колонке должен совпадать с суммой по зданиям. Пустой список = всё сходится */
export async function reconcilePrestige(c: { query: Db['query'] }) {
  const d = await c.query(`SELECT id, user_id, prestige FROM districts`);
  const issues: { districtId: number; userId: number; stored: number; actual: number }[] = [];
  for (const row of d.rows) {
    const b = await c.query(`SELECT type, level FROM buildings WHERE district_id=$1`, [row.id]);
    const actual = prestigeOf(b.rows);
    if (actual !== row.prestige)
      issues.push({ districtId: row.id, userId: row.user_id, stored: row.prestige, actual });
  }
  return issues;
}

/** Засчитать все стройки, время которых вышло, у всех игроков (чтобы рейтинг не отставал от офлайн-игроков) */
export async function finalizeAllDue(c: Db, limit = 100) {
  const r = await c.query(
    `SELECT DISTINCT d.user_id FROM buildings b JOIN districts d ON d.id=b.district_id
     WHERE b.build_finish_at IS NOT NULL AND b.build_finish_at <= now() LIMIT $1`,
    [limit],
  );
  for (const row of r.rows) await finalizeBuildings(c, row.user_id);
}

/** Завершает стройки, время которых вышло, и обновляет престиж района. */
export async function finalizeBuildings(c: Db, userId: number) {
  // Единый порядок блокировок для игровых операций: сначала район, затем его здания.
  // loadState() тоже вызывает эту функцию, поэтому без этого FOR UPDATE параллельная
  // загрузка состояния могла бы взять здание раньше района и создать deadlock с игровым запросом.
  const district = await c.query(
    `SELECT id FROM districts WHERE user_id=$1 FOR UPDATE`,
    [userId],
  );
  if (!district.rows[0]) return;

  const r = await c.query(
    `SELECT id, district_id, build_target_level, build_finish_at
     FROM buildings
     WHERE district_id=$1 AND build_finish_at IS NOT NULL AND build_finish_at <= now()
     ORDER BY id FOR UPDATE`,
    [district.rows[0].id],
  );
  for (const b of r.rows) {
    await c.query(
      `UPDATE buildings SET level=build_target_level, build_target_level=NULL,
         build_finish_at=NULL, last_collect_at=$2 WHERE id=$1`,
      [b.id, b.build_finish_at],
    );
    await addXp(c, userId, 10 * b.build_target_level);
  }
  if (r.rowCount) {
    await syncPrestige(c, r.rows[0].district_id, userId);
    await checkAchievements(c, userId);
  }
}

function nextThreshold(thresholds: number[], value: number): number | null {
  return thresholds.find((t) => t > value) ?? null;
}

// ---------- клетки двора ----------
/** Купленные закрытые клетки района и сколько из них оплачено игроком (от этого зависит цена следующей) */
export async function loadCells(
  c: Db,
  districtId: number,
): Promise<{ cells: number[]; paid: number }> {
  const r = await c.query(
    `SELECT cell, source FROM district_cells WHERE district_id=$1 ORDER BY cell`,
    [districtId],
  );
  return {
    cells: r.rows.map((x) => x.cell as number),
    paid: r.rows.filter((x) => x.source === 'purchase').length,
  };
}

// ---------- состояние ----------
export async function loadState(c: Db, userId: number): Promise<StateDTO> {
  await finalizeBuildings(c, userId);
  await syncTutorial(c, userId); // этап обучения и награда — до чтения кошелька

  const u = await c.query(
    `SELECT u.id, u.tg_id, u.name, p.level, p.xp, p.achievements
     FROM users u JOIN player_profiles p ON p.user_id=u.id WHERE u.id=$1`,
    [userId],
  );
  const user = u.rows[0];
  const w = await c.query(
    `SELECT rubles, materials, authority, authority_earned FROM wallets WHERE user_id=$1`,
    [userId],
  );
  const { authority_earned: authorityEarned, ...resources } = w.rows[0];

  let district: DistrictDTO | null = null;
  const own = await c.query(`SELECT id FROM districts WHERE user_id=$1`, [userId]);
  if (own.rows[0]) await syncPrestige(c, own.rows[0].id, userId); // престиж — всегда из зданий
  const d = await c.query(`SELECT * FROM districts WHERE user_id=$1`, [userId]);
  if (d.rows[0]) {
    const row = d.rows[0];
    const bs = await c.query(`SELECT * FROM buildings WHERE district_id=$1 ORDER BY cell`, [
      row.id,
    ]);
    const mult = storageMultOf(bs.rows);
    const buildings: BuildingDTO[] = bs.rows.map((b) => ({
      id: b.id,
      cell: b.cell,
      type: b.type,
      level: b.level,
      buildFinishAt: b.build_finish_at ? new Date(b.build_finish_at).toISOString() : null,
      buildTargetLevel: b.build_target_level,
      lastCollectAt: new Date(b.last_collect_at).toISOString(),
      pending: pendingOf(
        b.type,
        b.level,
        new Date(b.last_collect_at),
        b.build_finish_at ? new Date(b.build_finish_at) : null,
        new Date(),
        mult,
      ),
      ...productionInfo(b, mult),
    }));
    const cl = await loadCells(c, row.id);
    district = {
      id: row.id,
      name: row.name,
      emblem: row.emblem,
      color: row.color,
      level: districtLevelFromPrestige(row.prestige),
      prestige: row.prestige,
      nextLevelAt: nextThreshold(DISTRICT_LEVEL_THRESHOLDS, row.prestige),
      buildings,
      purchasedCells: cl.cells,
      nextCellPrice: cellPrice(cl.paid),
    };
  }

  let gang: GangDTO | null = null;
  const g = await c.query(`SELECT * FROM gangs WHERE user_id=$1`, [userId]);
  if (g.rows[0]) {
    gang = {
      id: g.rows[0].id,
      name: g.rows[0].name,
      emblem: g.rows[0].emblem,
      motto: g.rows[0].motto,
      level: gangLevelFromAuthority(authorityEarned),
      authority: authorityEarned,
      nextLevelAt: nextThreshold(GANG_LEVEL_THRESHOLDS, authorityEarned),
    };
  }

  return {
    player: {
      id: user.id,
      tgId: user.tg_id,
      name: user.name,
      level: user.level,
      xp: user.xp,
      achievements: user.achievements,
      isAdmin: env.ADMIN_TG_IDS.includes(user.tg_id),
    },
    resources: resources as Record<ResourceId, number>,
    district,
    gang,
    tutorial: await loadTutorial(c, userId),
    serverTime: new Date().toISOString(),
  };
}

async function loadTutorial(c: Db, userId: number): Promise<TutorialDTO> {
  const stage = await tutorialStageOf(c, userId);
  return { stage, total: TUTORIAL_TOTAL, done: stage >= TUTORIAL_DONE };
}
