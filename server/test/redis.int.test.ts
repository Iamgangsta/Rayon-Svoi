import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  acquireSocketLease,
  allow,
  closeRedis,
  initRedis,
  onChatMessage,
  publishChat,
  redisReady,
  releaseSocketLease,
} from '../src/ratelimit';

const HAS_REDIS = !!process.env.REDIS_URL;
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe.skipIf(!HAS_REDIS)('Redis coordination (integration)', () => {
  beforeAll(async () => {
    await initRedis(process.env.REDIS_URL!, false);
    if (!redisReady()) throw new Error('Redis integration service did not become ready');
  });

  afterAll(async () => {
    await closeRedis();
  });

  it('uses one shared atomic rate-limit counter', async () => {
    const key = `test:${Date.now()}:${Math.random()}`;
    const results = await Promise.all(
      Array.from({ length: 12 }, () => allow(key, 30, 5)),
    );
    expect(results.filter(Boolean)).toHaveLength(5);
  });

  it('consumes a WebSocket ticket only once', async () => {
    const { consumeWebSocketTicket } = await import('../src/ratelimit');
    const jti = `test-${Date.now()}-${Math.random()}`;
    const exp = Math.floor(Date.now() / 1000) + 30;
    expect(await consumeWebSocketTicket(jti, exp)).toBe(true);
    expect(await consumeWebSocketTicket(jti, exp)).toBe(false);
  });

  it('enforces per-player socket leases across concurrent acquisitions', async () => {
    const uid = Math.floor(Math.random() * 1_000_000_000) + 1;
    const ids = ['a', 'b', 'c', 'd'].map((suffix) => `test-${uid}-${suffix}`);
    const results = await Promise.all(ids.map((id) => acquireSocketLease(uid, id)));
    expect(results.filter((x) => x === 'ok')).toHaveLength(3);
    expect(results.filter((x) => x === 'user')).toHaveLength(1);
    await Promise.all(ids.map((id) => releaseSocketLease(uid, id)));
  });

  it('delivers published chat events to the local subscriber', async () => {
    const payload = JSON.stringify({ type: 'test', id: `test-${Date.now()}` });
    let received = '';
    const unsubscribe = onChatMessage((message) => {
      if (message === payload) received = message;
    });
    try {
      await publishChat(payload);
      for (let i = 0; i < 20 && !received; i++) await pause(25);
      expect(received).toBe(payload);
    } finally {
      unsubscribe();
    }
  });
});
