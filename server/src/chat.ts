import { randomUUID } from 'node:crypto';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { WebSocket } from 'ws';
import { LIMITS, type ChatMessageDTO } from '@rayon/shared';
import { pool, tx } from './db';
import { env } from './env';
import { acquireSocketLease, allow, consumeWebSocketTicket, onChatMessage, publishChat, redisReady, refreshSocketLease, releaseSocketLease } from './ratelimit';
import { trackQuest } from './game';
import { containsBanned } from './validation';

type Auth = (req: FastifyRequest, reply: FastifyReply) => Promise<void>;

const MAX_SOCKETS_PER_USER = 3;
const MAX_SOCKETS_TOTAL = 2000;
const TICKET_TTL_SEC = 30;
const HEARTBEAT_MS = 30_000;

const byUser = new Map<number, Set<WebSocket>>();
const all = new Set<WebSocket>();
/** Использованные тикеты (jti → время истечения): тикет одноразовый */


export function closeUserSockets(uid: number, code = 4003, reason = 'banned') {
  for (const s of byUser.get(uid) ?? []) s.close(code, reason);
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
  return env.CORS_ORIGIN.split(',')
    .map((s) => s.trim())
    .includes(origin);
}

export function registerChat(app: FastifyInstance, authenticate: Auth) {
  const pre = { preHandler: authenticate };

  /**
   * Токен сессии нельзя класть в адрес WebSocket (адреса попадают в логи прокси).
   * Вместо него — одноразовый тикет на 30 секунд, годный только для чата.
   */
  app.post('/chat/ticket', pre, async (req) => ({
    ticket: app.jwt.sign({ uid: req.uid, ws: true }, {
      expiresIn: `${TICKET_TTL_SEC}s`,
      jti: randomUUID(),
    } as any),
  }));

  app.get('/chat/history', pre, async () => {
    const r = await pool.query(`SELECT * FROM chat_messages ORDER BY id DESC LIMIT 50`);
    return r.rows.reverse().map(rowToDto);
  });

  const unsubscribe = onChatMessage((payload) => {\n    for (const s of all) if (s.readyState === 1) s.send(payload);\n  });\n\n  const hb = setInterval(() => {
    for (const s of all) {
      const sock = s as WebSocket & { alive?: boolean };
      if (sock.alive === false) {
        sock.terminate();
        continue;
      }
      sock.alive = false;
      sock.ping();
    }
    const now = Date.now();
    for (const [k, exp] of usedTickets) if (exp < now) usedTickets.delete(k);
  }, HEARTBEAT_MS);
  hb.unref();
  app.addHook('onClose', async () => {
    clearInterval(hb);\n    unsubscribe();
  });

  app.get('/ws/chat', { websocket: true }, async (socket: WebSocket, req) => {
    const sock = socket as WebSocket & { alive?: boolean };
    const fail = (code: string, message: string, wsCode = 1008) => {
      if (socket.readyState === 1) socket.send(JSON.stringify({ type: 'error', code, message }));
      socket.close(wsCode, code);
    };
    const send = (o: object) => socket.readyState === 1 && socket.send(JSON.stringify(o));

    if (!originAllowed(req.headers.origin)) return fail('bad_origin', 'Недопустимый источник');
    if (all.size >= MAX_SOCKETS_TOTAL) return fail('busy', 'Сервер перегружен', 1013);

    let uid: number;
    try {
      const ticket = (req.query as any)?.ticket as string;
      const p = app.jwt.verify<{ uid: number; ws?: boolean; jti?: string; exp?: number }>(ticket);
      if (!p.ws || !p.jti) throw new Error('not a ws ticket');
      if (usedTickets.has(p.jti)) throw new Error('ticket reused');
      usedTickets.set(p.jti, (p.exp ?? 0) * 1000 + 1000);
      uid = p.uid;
      const u = await pool.query(`SELECT banned FROM users WHERE id=$1`, [uid]);
      if (!u.rows[0] || u.rows[0].banned) throw new Error('banned');
    } catch {
      return fail('unauthorized', 'Нужна авторизация', 4001);
    }

    let mine = byUser.get(uid);
    if (!mine) byUser.set(uid, (mine = new Set()));
    if (mine.size >= MAX_SOCKETS_PER_USER) {
      const oldest = mine.values().next().value as WebSocket;
      oldest.close(4009, 'too_many_connections');
    }
    mine.add(socket);
    all.add(socket);
    sock.alive = true;
    socket.on('pong', () => (sock.alive = true));
    socket.on('close', () => {
      all.delete(socket);
      byUser.get(uid)?.delete(socket);
      if (byUser.get(uid)?.size === 0) byUser.delete(uid);
    });

    const hist = await pool.query(`SELECT * FROM chat_messages ORDER BY id DESC LIMIT 50`);
    send({ type: 'history', messages: hist.rows.reverse().map(rowToDto) });

    socket.on('message', async (raw: Buffer, isBinary: boolean) => {
      try {
        if (isBinary) return;
        const msg = JSON.parse(raw.toString());
        const text = String(msg?.text ?? '')
          .trim()
          .replace(/\s+/g, ' ');
        if (!text) return;
        if (text.length > LIMITS.CHAT_MSG_MAX) {
          return send({
            type: 'error',
            code: 'too_long',
            message: `Максимум ${LIMITS.CHAT_MSG_MAX} символов`,
          });
        }
        const u = await pool.query(`SELECT name, banned FROM users WHERE id=$1`, [uid]);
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
          const r = await c.query(
            `INSERT INTO chat_messages(user_id, author, text) VALUES ($1,$2,$3) RETURNING *`,
            [uid, u.rows[0].name, text],
          );
          await trackQuest(c, uid, 'chat_messages');
          return r.rows[0];
        });
        const out = JSON.stringify({ type: 'message', message: rowToDto(saved) });
        for (const s of all) if (s.readyState === 1) s.send(out);
      } catch (e) {
        app.log.warn(e);
        send({ type: 'error', code: 'bad_message', message: 'Некорректное сообщение' });
      }
    });
  });
}
