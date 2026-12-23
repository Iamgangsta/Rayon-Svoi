import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import { env } from '../src/env';
import { HAS_DB, call, closeApp, getApp, login, onboarded, resetDb, sql } from './helpers';

describe.skipIf(!HAS_DB)('WebSocket-чат (интеграционные)', () => {
  let app: Awaited<ReturnType<typeof getApp>>;
  let admin: Awaited<ReturnType<typeof login>>;
  let port: number;

  beforeAll(async () => {
    app = await getApp();
    await app.listen({ port: 0, host: '127.0.0.1' });
    port = (app.server.address() as any).port;
  });
  afterAll(closeApp);
  beforeEach(async () => {
    await resetDb();
    admin = await login(app, 1, 'Админ');
    env.CORS_ORIGIN = '*';
  });

  const ticket = async (token: string) =>
    (await call(app, 'POST', '/chat/ticket', token)).body.ticket as string;
  const url = (t: string) => `ws://127.0.0.1:${port}/ws/chat?ticket=${encodeURIComponent(t)}`;

  interface Conn {
    ws: WebSocket;
    msgs: any[];
    closed: Promise<{ code: number }>;
  }
  const open = (t: string, headers: Record<string, string> = {}): Promise<Conn> =>
    new Promise((resolve) => {
      const ws = new WebSocket(url(t), { headers });
      const msgs: any[] = [];
      const closed = new Promise<{ code: number }>((r) => ws.on('close', (code) => r({ code })));
      ws.on('message', (d) => msgs.push(JSON.parse(d.toString())));
      const done = () => resolve({ ws, msgs, closed });
      ws.on('open', () => setTimeout(done, 150));
      ws.on('error', () => setTimeout(done, 150));
      ws.on('unexpected-response', () => setTimeout(done, 150));
    });
  const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

  it('с тикетом: подключается, получает историю, сообщение доходит всем', async () => {
    const a = await login(app, 80, 'Ася');
    const b = await login(app, 81, 'Боря');
    const ca = await open(await ticket(a.token));
    const cb = await open(await ticket(b.token));
    expect(ca.msgs[0].type).toBe('history');
    ca.ws.send(JSON.stringify({ text: 'привет всем' }));
    await wait(300);
    expect(
      cb.msgs.some(
        (m) =>
          m.type === 'message' && m.message.text === 'привет всем' && m.message.author === 'Ася',
      ),
    ).toBe(true);
    ca.ws.close();
    cb.ws.close();
  });

  it('без тикета, с токеном сессии вместо тикета и с мусором — закрывается', async () => {
    const a = await login(app, 82);
    for (const t of ['', 'garbage', a.token]) {
      const c = await open(t);
      expect((await c.closed).code).toBe(4001);
    }
  });

  it('тикет одноразовый', async () => {
    const a = await login(app, 83);
    const t = await ticket(a.token);
    const c1 = await open(t);
    expect(c1.msgs[0]?.type).toBe('history');
    const c2 = await open(t);
    expect((await c2.closed).code).toBe(4001);
    c1.ws.close();
  });

  it('просроченный тикет не принимается', async () => {
    const a = await login(app, 84);
    const old = app.jwt.sign({ uid: a.id, ws: true }, { expiresIn: '1s', jti: 'x1' } as any);
    await wait(2100);
    const c = await open(old);
    expect((await c.closed).code).toBe(4001);
  });

  it('чужой origin отклоняется, когда задан CORS_ORIGIN', async () => {
    env.CORS_ORIGIN = 'https://game.example.com';
    const a = await login(app, 85);
    const bad = await open(await ticket(a.token), { Origin: 'https://evil.example.com' });
    expect((await bad.closed).code).toBe(1008);
    const good = await open(await ticket(a.token), { Origin: 'https://game.example.com' });
    expect(good.msgs[0]?.type).toBe('history');
    good.ws.close();
  });

  it('слишком большое сообщение разрывает соединение', async () => {
    const a = await login(app, 86);
    const c = await open(await ticket(a.token));
    c.ws.send('x'.repeat(5000));
    expect((await c.closed).code).toBe(1009);
  });

  it('спам и запрещённые слова блокируются, сообщение длиннее лимита отклоняется', async () => {
    const a = await login(app, 87);
    const c = await open(await ticket(a.token));
    c.ws.send(JSON.stringify({ text: 'ты сука' }));
    c.ws.send(JSON.stringify({ text: 'y'.repeat(201) }));
    for (let i = 0; i < 8; i++) c.ws.send(JSON.stringify({ text: 'спам ' + i }));
    await wait(700);
    const codes = c.msgs.filter((m) => m.type === 'error').map((m) => m.code);
    expect(codes).toContain('banned_word');
    expect(codes).toContain('too_long');
    expect(codes).toContain('rate_limited');
    expect(c.msgs.filter((m) => m.type === 'message').length).toBeLessThanOrEqual(5);
    c.ws.close();
  });

  it('HTML в сообщении сохраняется как текст (экранирует клиент через textContent)', async () => {
    const a = await login(app, 88);
    const c = await open(await ticket(a.token));
    c.ws.send(JSON.stringify({ text: '<img src=x onerror=alert(1)>' }));
    await wait(300);
    expect(c.msgs.find((m) => m.type === 'message').message.text).toBe(
      '<img src=x onerror=alert(1)>',
    );
    c.ws.close();
  });

  it('бан закрывает уже открытый сокет', async () => {
    const a = await onboarded(app, 89);
    const c = await open(await ticket(a.token));
    await call(app, 'POST', '/admin/ban', admin.token, { userId: a.id, banned: true });
    expect((await c.closed).code).toBe(4003);
    const again = await open(await ticket(admin.token)); // админ жив
    expect(again.msgs[0]?.type).toBe('history');
    again.ws.close();
  });

  it('не больше 3 соединений на игрока: самое старое закрывается', async () => {
    const a = await login(app, 90);
    const conns = [];
    for (let i = 0; i < 4; i++) conns.push(await open(await ticket(a.token)));
    expect((await conns[0].closed).code).toBe(4009);
    conns.slice(1).forEach((c) => c.ws.close());
  });

  it('сообщение засчитывается в ежедневное задание', async () => {
    const a = await onboarded(app, 91);
    const c = await open(await ticket(a.token));
    c.ws.send(JSON.stringify({ text: 'привет' }));
    await wait(300);
    const q = (await call(app, 'GET', '/quests', a.token)).body.states.find(
      (s: any) => s.id === 'd_chat',
    );
    expect(q.completed).toBe(true);
    c.ws.close();
    void sql;
  });
});
