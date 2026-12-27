import Fastify, { type FastifyReply, type FastifyRequest } from 'fastify';
import cors from '@fastify/cors';
import jwt from '@fastify/jwt';
import websocket from '@fastify/websocket';
import { ZodError } from 'zod';
import { pool } from './db';
import { env } from './env';
import { GameError } from './errors';
import { allow, redisReady } from './ratelimit';
import { registerRoutes } from './routes';
import { registerAdmin } from './admin';
import { registerRivals } from './rivals';
import { registerChat } from './chat';

declare module '@fastify/jwt' {
  interface FastifyJWT {
    payload: { uid: number; ws?: boolean };
    user: { uid: number; ws?: boolean };
  }
}
declare module 'fastify' {
  interface FastifyRequest {
    uid: number;
  }
}

export async function buildApp() {
  const app = Fastify({ logger: { level: process.env.LOG_LEVEL ?? 'info' }, trustProxy: true });

  await app.register(cors, {
    origin:
      env.CORS_ORIGIN === '*' && env.MODE !== 'strict'
        ? true
        : env.CORS_ORIGIN.split(',').map((s) => s.trim()),
  });
  await app.register(jwt, { secret: env.JWT_SECRET });
  await app.register(websocket, { options: { maxPayload: 2048 } });

  app.setErrorHandler((err: any, _req, reply) => {
    if (err instanceof GameError) {
      return reply.status(err.status).send({ error: err.code, message: err.message });
    }
    if (err instanceof ZodError) {
      return reply
        .status(400)
        .send({ error: 'bad_request', message: err.issues.map((i) => i.message).join('; ') });
    }
    if (err?.code === '23505') {
      return reply.status(409).send({ error: 'conflict', message: 'Такое значение уже занято' });
    }
    if (err?.statusCode && err.statusCode < 500) {
      return reply.status(err.statusCode).send({ error: 'bad_request', message: err.message });
    }
    app.log.error(err);
    return reply.status(500).send({ error: 'internal', message: 'Внутренняя ошибка сервера' });
  });

  /** Проверка JWT + бан + общий лимит запросов */
  async function authenticate(req: FastifyRequest, _reply: FastifyReply) {
    try {
      await req.jwtVerify();
    } catch {
      throw new GameError(401, 'unauthorized', 'Нужна авторизация');
    }
    if (req.user.ws) throw new GameError(401, 'unauthorized', 'Нужна авторизация');
    req.uid = req.user.uid;
    const u = await pool.query(`SELECT banned FROM users WHERE id=$1`, [req.uid]);
    if (!u.rows[0]) throw new GameError(401, 'unauthorized', 'Игрок не найден');
    if (u.rows[0].banned) throw new GameError(403, 'banned', 'Аккаунт заблокирован');
    if (!(await allow(`api:${req.uid}`, 10, 40))) {
      throw new GameError(429, 'rate_limited', 'Слишком много запросов');
    }
  }

  app.get('/health', async (_req, reply) => {
    await pool.query('SELECT 1');
    if (env.MODE === 'strict' && !redisReady()) {
      return reply.status(503).send({ ok: false, dependencies: { postgres: true, redis: false } });
    }
    return { ok: true, dependencies: { postgres: true, redis: redisReady() } };
  });

  registerRoutes(app, authenticate);
  registerAdmin(app, authenticate);
  registerRivals(app, authenticate);
  registerChat(app, authenticate);

  return app;
}
