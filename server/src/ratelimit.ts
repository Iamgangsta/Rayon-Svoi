import { randomUUID } from 'node:crypto';
import { Redis } from 'ioredis';

const mem = new Map<string, number[]>();
let redis: Redis | null = null;
let subscriber: Redis | null = null;
let redisRequired = false;
const CHANNEL = 'rayon:chat:v1';
const LEASE_TTL_MS = 90_000;

export function redisReady(): boolean {
  return redis?.status === 'ready';
}

export async function initRedis(url: string, required = false) {
  redisRequired = required;
  if (!url) {
    if (required) throw new Error('REDIS_URL обязателен для production: Redis координирует лимиты, WebSocket и чат');
    return;
  }
  redis = new Redis(url, { lazyConnect: true, enableOfflineQueue: false, maxRetriesPerRequest: 1, connectTimeout: 5000 });
  redis.on('error', () => {});
  try {
    await redis.connect();
    await redis.ping();
    subscriber = redis.duplicate({ lazyConnect: true, enableOfflineQueue: false, maxRetriesPerRequest: 1 });
    subscriber.on('error', () => {});
    await subscriber.connect();
    await subscriber.subscribe(CHANNEL);
  } catch (error) {
    await subscriber?.quit().catch(() => {});
    subscriber = null;
    await redis.quit().catch(() => {});
    redis = null;
    if (required) throw new Error('Redis недоступен — production сервер не запущен', { cause: error });
  }
}

export function onChatMessage(handler: (payload: string) => void): () => void {
  if (!subscriber) return () => {};
  const listener = (channel: string, message: string) => {
    if (channel === CHANNEL) handler(message);
  };
  subscriber.on('message', listener);
  return () => subscriber?.off('message', listener);
}

export async function publishChat(payload: string): Promise<void> {
  if (!redisReady() || !redis) throw new Error('Redis недоступен: сообщение не может быть разослано всем серверам');
  await redis.publish(CHANNEL, payload);
}

const RATE_LIMIT_LUA = `
local n = redis.call('INCR', KEYS[1])
if n == 1 then redis.call('PEXPIRE', KEYS[1], ARGV[1]) end
return n
`;

export async function allow(key: string, windowSec: number, max: number): Promise<boolean> {
  if (redisReady() && redis) {
    try {
      const n = Number(await redis.eval(RATE_LIMIT_LUA, 1, `rl:${key}`, windowSec * 1000));
      return n <= max;
    } catch {
      // Fail closed in production; local fallback is only for a single development process.
      if (redisRequired) return false;
    }
  } else if (process.env.NODE_ENV === 'production') {
    return false;
  }
  const now = Date.now();
  const arr = (mem.get(key) ?? []).filter((t) => now - t < windowSec * 1000);
  if (arr.length >= max) {
    mem.set(key, arr);
    return false;
  }
  arr.push(now);
  mem.set(key, arr);
  return true;
}

const TICKET_TTL_SEC = 30;
export async function consumeWebSocketTicket(jti: string, exp: number): Promise<boolean> {
  if (redisReady() && redis) {
    try {
      return (await redis.set(`ws:ticket:${jti}`, '1', 'EX', Math.max(1, exp - Math.floor(Date.now() / 1000)), 'NX')) === 'OK';
    } catch {
      return false;
    }
  }
  if (redisRequired) return false;
  const now = Date.now();
  for (const [k, values] of mem) if (k.startsWith('ticket:') && values[0] <= now) mem.delete(k);
  const key = `ticket:${jti}`;
  if (mem.has(key)) return false;
  mem.set(key, [Date.now() + TICKET_TTL_SEC * 1000]);
  return true;
}

const ACQUIRE_SOCKET_LUA = `
local now = tonumber(ARGV[1])
local expiry = now - tonumber(ARGV[2])
redis.call('ZREMRANGEBYSCORE', KEYS[1], '-inf', expiry)
redis.call('ZREMRANGEBYSCORE', KEYS[2], '-inf', expiry)
if redis.call('ZCARD', KEYS[1]) >= tonumber(ARGV[3]) then return -1 end
if redis.call('ZCARD', KEYS[2]) >= tonumber(ARGV[4]) then return -2 end
redis.call('ZADD', KEYS[1], now, ARGV[5])
redis.call('ZADD', KEYS[2], now, ARGV[5])
redis.call('PEXPIRE', KEYS[1], tonumber(ARGV[2]) * 2)
redis.call('PEXPIRE', KEYS[2], tonumber(ARGV[2]) * 2)
return 1
`;
export async function acquireSocketLease(uid: number, socketId = randomUUID()): Promise<'ok' | 'total' | 'user' | 'unavailable'> {
  if (!redisReady() || !redis) return redisRequired ? 'unavailable' : 'ok';
  try {
    const n = Number(await redis.eval(ACQUIRE_SOCKET_LUA, 2, 'ws:connections:all', `ws:connections:user:${uid}`, Date.now(), LEASE_TTL_MS, 2000, 3, socketId));
    return n === 1 ? 'ok' : n === -1 ? 'total' : 'user';
  } catch {
    return 'unavailable';
  }
}
export async function refreshSocketLease(uid: number, socketId: string): Promise<void> {
  if (!redisReady() || !redis) return;
  const now = Date.now();
  await redis
    .multi()
    .zadd('ws:connections:all', now, socketId)
    .zadd(`ws:connections:user:${uid}`, now, socketId)
    .pexpire('ws:connections:all', LEASE_TTL_MS * 2)
    .pexpire(`ws:connections:user:${uid}`, LEASE_TTL_MS * 2)
    .exec();
}
export async function releaseSocketLease(uid: number, socketId: string): Promise<void> {
  if (!redisReady() || !redis) return;
  await redis.multi().zrem('ws:connections:all', socketId).zrem(`ws:connections:user:${uid}`, socketId).exec();
}

export async function closeRedis() {
  await subscriber?.quit().catch(() => {});
  subscriber = null;
  await redis?.quit().catch(() => {});
  redis = null;
}

/** Только для тестов: сбросить счётчики лимитов в памяти */
export function resetRateLimits() {
  mem.clear();
}
