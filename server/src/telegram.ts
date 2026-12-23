import { createHmac, timingSafeEqual } from 'node:crypto';
import { GameError } from './errors';

export interface TgUser {
  id: number;
  first_name?: string;
  last_name?: string;
  username?: string;
}

export function validateInitData(
  initData: string,
  botToken: string,
  maxAgeSec: number,
  nowMs = Date.now(),
): TgUser {
  const params = new URLSearchParams(initData);
  const hash = params.get('hash');
  if (!hash) throw new GameError(401, 'bad_init_data', 'Нет подписи initData');
  params.delete('hash');

  const dcs = [...params.entries()]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([k, v]) => `${k}=${v}`)
    .join('\n');
  const secret = createHmac('sha256', 'WebAppData').update(botToken).digest();
  const calc = createHmac('sha256', secret).update(dcs).digest('hex');

  const a = Buffer.from(calc, 'hex');
  const b = Buffer.from(hash, 'hex');
  if (a.length !== b.length || !timingSafeEqual(a, b)) {
    throw new GameError(401, 'bad_init_data', 'Подпись initData неверна');
  }

  const authDate = Number(params.get('auth_date'));
  if (!authDate || nowMs / 1000 - authDate > maxAgeSec) {
    throw new GameError(401, 'init_data_expired', 'initData устарел, перезапустите игру');
  }
  if (authDate - nowMs / 1000 > 60) {
    throw new GameError(401, 'bad_init_data', 'auth_date из будущего');
  }

  try {
    const user = JSON.parse(params.get('user') ?? '') as TgUser;
    if (!user?.id) throw new Error();
    return user;
  } catch {
    throw new GameError(401, 'bad_init_data', 'В initData нет пользователя');
  }
}
