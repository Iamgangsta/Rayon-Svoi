import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { validateInitData } from '../src/telegram';
import { containsBanned } from '../src/validation';

const BOT = '123456:TEST';
function sign(fields: Record<string, string>) {
  const dcs = Object.entries(fields)
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([k, v]) => `${k}=${v}`)
    .join('\n');
  const secret = createHmac('sha256', 'WebAppData').update(BOT).digest();
  const hash = createHmac('sha256', secret).update(dcs).digest('hex');
  return new URLSearchParams({ ...fields, hash }).toString();
}

describe('initData', () => {
  const now = Date.now();
  const base = {
    auth_date: String(Math.floor(now / 1000)),
    user: JSON.stringify({ id: 42, first_name: 'Вася' }),
  };

  it('принимает валидную подпись', () => {
    expect(validateInitData(sign(base), BOT, 3600, now).id).toBe(42);
  });
  it('отклоняет подделку', () => {
    const s = sign(base).replace('42', '43');
    expect(() => validateInitData(s, BOT, 3600, now)).toThrow();
  });
  it('отклоняет чужой токен', () => {
    expect(() => validateInitData(sign(base), '999:OTHER', 3600, now)).toThrow();
  });
  it('отклоняет устаревший auth_date', () => {
    const old = { ...base, auth_date: String(Math.floor(now / 1000) - 7200) };
    expect(() => validateInitData(sign(old), BOT, 3600, now)).toThrow();
  });
});

describe('фильтр слов', () => {
  it('ловит варианты', () => {
    expect(containsBanned('Админ')).toBe(true);
    expect(containsBanned('4dm1n')).toBe(true);
    expect(containsBanned('Гаражи')).toBe(false);
  });
});
