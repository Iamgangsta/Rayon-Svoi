import { Redis } from 'ioredis';

const mem = new Map<string, number[]>();
let redis: Redis | null = null;

export function initRedis(url: string) {
  if (!url) return;
  redis = new Redis(url, { lazyConnect: true, enableOfflineQueue: false, maxRetriesPerRequest: 1 });
  redis.on('error', () => {});
  redis.connect().catch(() => {});
}

export async function closeRedis() {
  await redis?.quit().catch(() => {});
}

/** true — действие разрешено. Redis, а если он недоступен — память процесса. */
export async function allow(key: string, windowSec: number, max: number): Promise<boolean> {
  if (redis && redis.status === 'ready') {
    try {
      const k = `rl:${key}`;
      const n = await redis.incr(k);
      if (n === 1) await redis.expire(k, windowSec);
      return n <= max;
    } catch {
      /* fallthrough */
    }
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

/** Только для тестов: сбросить счётчики лимитов в памяти */
export function resetRateLimits() {
  mem.clear();
}
