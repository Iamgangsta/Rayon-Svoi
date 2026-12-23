import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import {
  prestigeOf,
  LIMITS,
  districtLevelFromPrestige,
  gangLevelFromAuthority,
  type LeaderboardDTO,
  type LeaderboardRow,
  type RivalDTO,
} from '@rayon/shared';
import { pool } from './db';
import { GameError } from './errors';
import { finalizeAllDue, finalizeBuildings } from './game';

type Auth = (req: FastifyRequest, reply: FastifyReply) => Promise<void>;

/** Рейтинги. Забаненные игроки в них не попадают. */
const RANK_SQL = {
  districts: `
    SELECT d.id AS district_id, d.user_id, d.name, d.emblem, d.prestige AS score,
           ROW_NUMBER() OVER (ORDER BY d.prestige DESC, d.id ASC)::int AS rank
    FROM districts d JOIN users u ON u.id = d.user_id AND NOT u.banned`,
  gangs: `
    SELECT d.id AS district_id, g.user_id, g.name, g.emblem, w.authority_earned AS score,
           ROW_NUMBER() OVER (ORDER BY w.authority_earned DESC, g.id ASC)::int AS rank
    FROM gangs g
    JOIN districts d ON d.id = g.district_id
    JOIN wallets w ON w.user_id = g.user_id
    JOIN users u ON u.id = g.user_id AND NOT u.banned`,
};

const toRow = (x: any, me: number): LeaderboardRow => ({
  rank: x.rank,
  districtId: x.district_id,
  name: x.name,
  emblem: x.emblem,
  score: x.score,
  isMe: x.user_id === me,
});

export function registerRivals(app: FastifyInstance, authenticate: Auth) {
  const pre = { preHandler: authenticate };

  app.get('/leaderboard', pre, async (req): Promise<LeaderboardDTO> => {
    const { type } = z
      .object({ type: z.enum(['districts', 'gangs']).default('districts') })
      .parse(req.query);
    // засчитываем стройки офлайн-игроков, время которых вышло, — иначе рейтинг отстаёт
    const cl = await pool.connect();
    try {
      await cl.query('BEGIN');
      await finalizeAllDue(cl as any);
      await cl.query('COMMIT');
    } catch {
      await cl.query('ROLLBACK').catch(() => {});
    } finally {
      cl.release();
    }
    const r = await pool.query(
      `WITH r AS (${RANK_SQL[type]})
       SELECT * FROM r WHERE rank <= $1 OR user_id = $2 ORDER BY rank`,
      [LIMITS.LEADERBOARD_SIZE, req.uid],
    );
    const rows = r.rows.map((x) => toRow(x, req.uid));
    return {
      metric: type === 'gangs' ? 'authority' : 'prestige',
      top: rows.filter((x) => x.rank <= LIMITS.LEADERBOARD_SIZE),
      me: rows.find((x) => x.isMe) ?? null,
    };
  });

  /** Поиск соперников по названию района или банды */
  app.get('/rivals/search', pre, async (req) => {
    const { q } = z.object({ q: z.string().trim().min(2).max(30) }).parse(req.query);
    const like = `%${q.replace(/[\\%_]/g, (m) => '\\' + m)}%`;
    const r = await pool.query(
      `WITH r AS (${RANK_SQL.districts}),
            gn AS (SELECT g.district_id, g.name AS gang_name FROM gangs g)
       SELECT r.* FROM r LEFT JOIN gn ON gn.district_id = r.district_id
       WHERE r.name ILIKE $1 OR gn.gang_name ILIKE $1
       ORDER BY r.rank LIMIT 20`,
      [like],
    );
    return r.rows.map((x) => toRow(x, req.uid));
  });

  /** Публичный профиль: район, здания, банда, достижения. Никаких ресурсов и личных данных. */
  app.get('/rivals/:districtId', pre, async (req): Promise<RivalDTO> => {
    const { districtId } = z.object({ districtId: z.coerce.number().int() }).parse(req.params);
    const d = await pool.query(
      `SELECT d.id, d.user_id, d.name, d.emblem, d.color, d.prestige, u.name AS player_name,
              p.level AS player_level, p.achievements
       FROM districts d
       JOIN users u ON u.id = d.user_id AND NOT u.banned
       JOIN player_profiles p ON p.user_id = d.user_id
       WHERE d.id = $1`,
      [districtId],
    );
    const row = d.rows[0];
    if (!row) throw new GameError(404, 'no_rival', 'Район не найден');

    // стройки соперника, время которых вышло, засчитываем перед показом
    const c = await pool.connect();
    try {
      await c.query('BEGIN');
      await finalizeBuildings(c as any, row.user_id);
      await c.query('COMMIT');
    } catch {
      await c.query('ROLLBACK').catch(() => {});
    } finally {
      c.release();
    }

    const bs = await pool.query(
      `SELECT cell, type, level, build_finish_at, build_target_level FROM buildings WHERE district_id=$1 ORDER BY cell`,
      [districtId],
    );
    const pc = await pool.query(
      `SELECT cell FROM district_cells WHERE district_id=$1 ORDER BY cell`,
      [districtId],
    );
    const prestige = prestigeOf(bs.rows as { type: string; level: number }[]);
    const dr = await pool.query(
      `WITH r AS (${RANK_SQL.districts}) SELECT rank FROM r WHERE district_id=$1`,
      [districtId],
    );
    const g = await pool.query(
      `WITH r AS (${RANK_SQL.gangs})
       SELECT g.name, g.emblem, g.motto, w.authority_earned, r.rank
       FROM gangs g
       JOIN wallets w ON w.user_id = g.user_id
       JOIN r ON r.district_id = g.district_id
       WHERE g.district_id = $1`,
      [districtId],
    );
    const gr = g.rows[0];
    return {
      player: { name: row.player_name, level: row.player_level, achievements: row.achievements },
      district: {
        id: row.id,
        name: row.name,
        emblem: row.emblem,
        color: row.color,
        level: districtLevelFromPrestige(prestige),
        prestige,
        rank: dr.rows[0]?.rank ?? 0,
        purchasedCells: pc.rows.map((x) => x.cell as number),
        buildings: bs.rows.map((b) => ({
          cell: b.cell,
          type: b.type,
          level: b.level,
          underConstruction: !!b.build_finish_at,
          targetLevel: b.build_target_level,
        })),
      },
      gang: gr
        ? {
            name: gr.name,
            emblem: gr.emblem,
            motto: gr.motto,
            level: gangLevelFromAuthority(gr.authority_earned),
            authority: gr.authority_earned,
            rank: gr.rank,
          }
        : null,
    };
  });
}
