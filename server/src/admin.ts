import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { pool, tx } from './db';
import { applyOperation, reconcile } from './economy';
import { closeUserSockets } from './chat';
import { env } from './env';
import { GameError } from './errors';
import { reconcilePrestige, trackEvent } from './game';

type Auth = (req: FastifyRequest, reply: FastifyReply) => Promise<void>;

export function registerAdmin(app: FastifyInstance, authenticate: Auth) {
  const pre = {
    preHandler: async (req: FastifyRequest, reply: FastifyReply) => {
      await authenticate(req, reply);
      const u = await pool.query(`SELECT tg_id FROM users WHERE id=$1`, [req.uid]);
      if (!env.ADMIN_TG_IDS.includes(u.rows[0]?.tg_id))
        throw new GameError(403, 'forbidden', 'Только для админов');
    },
  };

  app.get('/admin/players', pre, async (req) => {
    const q = z
      .object({
        search: z.string().max(40).default(''),
        limit: z.coerce.number().int().min(1).max(200).default(50),
      })
      .parse(req.query);
    const r = await pool.query(
      `SELECT u.id, u.tg_id, u.name, u.banned, u.created_at, u.last_login_at,
              p.level, w.rubles, w.materials, w.authority, d.name AS district
       FROM users u
       JOIN player_profiles p ON p.user_id=u.id
       JOIN wallets w ON w.user_id=u.id
       LEFT JOIN districts d ON d.user_id=u.id
       WHERE $1::text = '' OR u.name ILIKE '%'||$1::text||'%' OR u.tg_id = $1::text OR d.name ILIKE '%'||$1::text||'%'
       ORDER BY u.id DESC LIMIT $2`,
      [q.search, q.limit],
    );
    return r.rows;
  });

  app.post('/admin/grant', pre, async (req) => {
    const b = z
      .object({
        userId: z.number().int(),
        resource: z.enum(['rubles', 'materials', 'authority']),
        amount: z
          .number()
          .int()
          .min(-100000)
          .max(100000)
          .refine((n) => n !== 0, 'amount != 0'),
      })
      .parse(req.body);
    await tx(async (c) => {
      await applyOperation(c, b.userId, `admin:${randomUUID()}`, `admin_grant:by${req.uid}`, {
        [b.resource]: b.amount,
      });
      await trackEvent(c, b.userId, 'admin_grant', {
        by: req.uid,
        resource: b.resource,
        amount: b.amount,
      });
    });
    return { ok: true };
  });

  app.post('/admin/ban', pre, async (req) => {
    const b = z.object({ userId: z.number().int(), banned: z.boolean() }).parse(req.body);
    const r = await pool.query(`UPDATE users SET banned=$2 WHERE id=$1 RETURNING id`, [
      b.userId,
      b.banned,
    ]);
    if (!r.rowCount) throw new GameError(404, 'no_user', 'Игрок не найден');
    if (b.banned) closeUserSockets(b.userId);
    return { ok: true };
  });

  app.get('/admin/ledger/:userId', pre, async (req) => {
    const { userId } = z.object({ userId: z.coerce.number().int() }).parse(req.params);
    const r = await pool.query(`SELECT * FROM ledger WHERE user_id=$1 ORDER BY id DESC LIMIT 100`, [
      userId,
    ]);
    return r.rows;
  });

  /** Сверка кошельков с ledger: пустой список = экономика сходится */
  app.get('/admin/reconcile', pre, async () => ({
    issues: await reconcile(pool),
    prestigeIssues: await reconcilePrestige(pool),
  }));

  app.get('/admin/metrics', pre, async () => {
    const total = await pool.query(`SELECT count(*)::int n FROM users`);
    const dau = await pool.query(
      `SELECT count(DISTINCT user_id)::int n FROM events WHERE name='login' AND created_at >= date_trunc('day', now())`,
    );
    const names = [
      'signup',
      'onboarding_district_created',
      'onboarding_gang_created',
      'first_build',
      'first_collect',
      'first_quest_claimed',
    ];
    const f = await pool.query(
      `SELECT name, count(DISTINCT user_id)::int n FROM events WHERE name = ANY($1) GROUP BY name`,
      [names],
    );
    const funnel = names.map((name) => ({
      step: name,
      users: f.rows.find((x) => x.name === name)?.n ?? 0,
    }));

    const retention = async (days: number) => {
      const r = await pool.query(
        `WITH cohort AS (SELECT id, created_at::date d0 FROM users WHERE created_at::date <= current_date - $1::int)
         SELECT count(*)::int total,
                count(*) FILTER (WHERE EXISTS (
                  SELECT 1 FROM events e WHERE e.user_id=cohort.id AND e.name='login'
                    AND e.created_at::date = cohort.d0 + $1::int)
                )::int retained
         FROM cohort`,
        [days],
      );
      const { total, retained } = r.rows[0];
      return {
        cohort: total,
        retained,
        rate: total ? Math.round((retained / total) * 1000) / 10 : null,
      };
    };
    return {
      users: total.rows[0].n,
      dau: dau.rows[0].n,
      funnel,
      d1: await retention(1),
      d7: await retention(7),
    };
  });
}
