import { randomUUID } from 'node:crypto';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { WebSocket } from 'ws';
import { LIMITS, type ChatMessageDTO } from '@rayon/shared';
import { pool, tx } from './db';
import { env } from './env';
import {
  acquireSocketLease,
  allow,
  consumeWebSocketTicket,
  onChatMessage,
  publishChat,
  redisReady,
  refreshSocketLease,
  releaseSocketLease,
} from './ratelimit';
import { trackQuest } from './game';
import { containsBanned } from './validation';

type Auth = (req: FastifyRequest, reply: FastifyReply) => Promise<void>;

const MAX_SOCKETS_PER_USER = 3;
const MAX_SOCKETS_TOTAL = 2000;
const TICKET_TTL_SEC = 30;
const HEARTBEAT_MS = 30_000;

const byUser = new Map<number, Set<WebSocket>>();
const all = new Set<WebSocket>();

function closeLocalUserSockets(uid: number, code = 4003, reason = 'banned') {
  for (const s of byUser.get(uid) ?? []) s.close(code, reason);
}

export function closeUserSockets(uid: number, code = 4003, reason = 'banned') {
  closeLocalUserSockets(uid, code, reason);
  if (redisReady()) {
    void publishChat(JSON.stringify({ type: 'control:close_user', uid, code, reason })).catch(() => {});
  }
}

function rowToDto(r: any): ChatMessageDTO {
  return {
    id: Number(r.id),
    author: r.author,
    text: r.text,
    ts: new Date(r.created_at).toISOString(),
  };
}

function originAllowed(origin: string | undefined): boolean {
  if ((env.CORS_ORIGIN === '*' && env.MODE !== 'strict') || !origin) return true;
  return env.CORS_ORIGIN.split(',').map((s) => s.trim()).includes(origin);
}

export function registerChat(app: FastifyInstance, authenticate: Auth) {
  const pre = { preHandler: authenticate };

  app.post('/chat/ticket', pre, async (req) => ({
    ticket: app.jwt.sign({ uid: req.uid, ws: true }, {
      expiresIn: `${TICKET_TTL_SEC}s`,
      jti: randomUUID(),
    } as any),
  }));

  app.get('/chat/history', pre, async () => {
    const r = await pool.query('SELECT * FROM chat_messages ORDER BY id DESC LIMIT 50');
    return r.rows.reverse().map(rowToDto);
  });

  // Every server subscribes to the same channel; Redis delivers each message once per instance.
  const unsubscribe = onChatMessage((payload) => {
    try {
      const event = JSON.parse(payload);
      if (event.type === 'control:close_user' && Number.isInteger(event.uid)) {
        closeLocalUserSockets(event.uid, event.code ?? 4003, event.reason ?? 'banned');
        return;
      }
    } catch {
      // Chat payloads are expected to be JSON; ignore malformed Redis events.
      return;
    }
    for (const s of all) if (s.readyState === 1) s.send(payload);
  });

  const hb = setInterval(() => {
    if (env.MODE === 'strict' && !redisReady()) {
      for (const s of all) s.terminate();
      return;
    }
    for (const s of all) {
      const sock = s as WebSocket & { alive?: boolean; leaseId?: string };
      if (sock.alive === false) {
        sock.terminate();
        continue;
      }
      sock.alive = false;
      sock.ping();
      const uid = [...byUser.entries()].find(([, sockets]) => sockets.has(s))?.[0];
      if (uid !== undefined && sock.leaseId) {
        void refreshSocketLease(uid, sock.leaseId).catch(() => {
          sock.terminate();
        });
      }
    }
  }, HEARTBEAT_MS);
  hb.unref();
  app.addHook('onClose', async () => {
    clearInterval(hb);
    unsubscribe();
  });

  app.get('/ws/chat', { websocket: true }, async (socket: WebSocket, req) => {
    const sock = socket as WebSocket & { alive?: boolean; leaseId?: string };
    const fail = (code: string, message: string, wsCode = 1008) => {
      if (socket.readyState === 1) socket.send(JSON.stringify({ type: 'error', code, message }));
      socket.close(wsCode, code);
    };
    const send = (o: object) => socket.readyState === 1 && socket.send(JSON.stringify(o));

    if (!originAllowed(req.headers.origin)) return fail('bad_origin', 'Недопустимый источник');
    if (!redisReady() && env.MODE === 'strict') return fail('unavailable', 'Сервис чата временно недоступен', 1013);
    if (!redisReady() && all.size >= MAX_SOCKETS_TOTAL) return fail('busy', 'Сервер перегружен', 1013);

    let uid: number;
    try {
      const ticket = (req.query as any)?.ticket as string;
      const p = app.jwt.verify<{ uid: number; ws?: boolean; jti?: string; exp?: number }>(ticket);
      if (!p.ws || !p.jti || !p.exp) throw new Error('not a ws ticket');
      if (!(await consumeWebSocketTicket(p.jti, p.exp))) throw new Error('ticket reused or Redis unavailable');
      uid = p.uid;
      const u = await pool.query('SELECT banned FROM users WHERE id=$1', [uid]);
      if (!u.rows[0] || u.rows[0].banned) throw new Error('banned');
    } catch {
      return fail('unauthorized', 'Нужна авторизация', 4001);
    }

    const leaseId = randomUUID();
    const lease = await acquireSocketLease(uid, leaseId);
    if (lease !== 'ok') {
      return fail('busy', lease === 'user' ? 'Слишком много подключений' : 'Сервер перегружен', 1013);
    }

    let mine = byUser.get(uid);
    if (!mine) byUser.set(uid, (mine = new Set()));
    if (!redisReady() && mine.size >= MAX_SOCKETS_PER_USER) {
      const oldest = mine.values().next().value as WebSocket;
      oldest.close(4009, 'too_many_connections');
    }
    sock.leaseId = leaseId;
    mine.add(socket);
    all.add(socket);
    sock.alive = true;
    socket.on('pong', () => (sock.alive = true));
    socket.on('close', () => {
      all.delete(socket);
      byUser.get(uid)?.delete(socket);
      if (byUser.get(uid)?.size === 0) byUser.delete(uid);
      void releaseSocketLease(uid, leaseId).catch(() => {});
    });

    const hist = await pool.query('SELECT * FROM chat_messages ORDER BY id DESC LIMIT 50');
    send({ type: 'history', messages: hist.rows.reverse().map(rowToDto) });

    socket.on('message', async (raw: Buffer, isBinary: boolean) => {
      try {
        if (isBinary) return;
        const msg = JSON.parse(raw.toString());
        const text = String(msg?.text ?? '').trim().replace(/\s+/g, ' ');
        if (!text) return;
        if (text.length > LIMITS.CHAT_MSG_MAX) {
          return send({
            type: 'error',
            code: 'too_long',
            message: `Максимум ${LIMITS.CHAT_MSG_MAX} символов`,
          });
        }
        const u = await pool.query('SELECT name, banned FROM users WHERE id=$1', [uid]);
        if (!u.rows[0] || u.rows[0].banned) return socket.close(4003, 'banned');
        if (!(await allow(`chat:${uid}`, LIMITS.CHAT_RATE_WINDOW_SEC, LIMITS.CHAT_RATE_MAX))) {
          return send({
            type: 'error',
            code: 'rate_limited',
            message: 'Не спамь — подожди немного',
          });
        }
        if (containsBanned(text)) {
          return send({
            type: 'error',
            code: 'banned_word',
            message: 'Сообщение содержит запрещённые слова',
          });
        }
        const saved = await tx(async (c) => {
          const result = await c.query(
            'INSERT INTO chat_messages(user_id, author, text) VALUES ($1,$2,$3) RETURNING *',
            [uid, u.rows[0].name, text],
          );
          await trackQuest(c, uid, 'chat_messages');
          return result.rows[0];
        });
        const out = JSON.stringify({ type: 'message', message: rowToDto(saved) });
        if (redisReady()) await publishChat(out);
        else for (const s of all) if (s.readyState === 1) s.send(out);
      } catch (e) {
        app.log.warn(e);
        send({ type: 'error', code: 'bad_message', message: 'Некорректное сообщение' });
      }
    });
  });
}
