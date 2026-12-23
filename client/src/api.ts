import type {
  ApiError,
  ChatMessageDTO,
  LeaderboardDTO,
  LeaderboardRow,
  RivalDTO,
  QuestDef,
  QuestStateDTO,
  StateDTO,
} from '@rayon/shared';

/**
 * Адрес API.
 * - в продакшене по умолчанию '/api' (тот же домен, Caddy/nginx проксирует на сервер);
 * - VITE_API_URL можно задать явно, но localhost в прод-сборке игнорируется:
 *   иначе забытая строка из .env навсегда "запекается" в сборку и игра не видит сервер.
 */
export function resolveApiBase(
  explicit: string | undefined,
  isDev: boolean,
  pageHost: string,
): string {
  const url = explicit?.trim().replace(/\/+$/, '');
  const isLocalUrl = !!url && /^(https?:\/\/)?(localhost|127\.0\.0\.1|\[::1\])(:|\/|$)/.test(url);
  if (url && (!isLocalUrl || isDev || pageHost === 'localhost' || pageHost === '127.0.0.1'))
    return url;
  return isDev ? 'http://localhost:3000' : '/api';
}

export const API_BASE: string = resolveApiBase(
  import.meta.env.VITE_API_URL as string | undefined,
  import.meta.env.DEV,
  typeof location !== 'undefined' ? location.hostname : '',
);

let token = '';
export const setToken = (t: string) => (token = t);
export const getToken = () => token;

export class ApiFail extends Error {
  constructor(
    public code: string,
    message: string,
    public status = 0,
  ) {
    super(message);
  }
}

async function req<T>(method: string, path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(API_BASE + path, {
      method,
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: body === undefined ? (method === 'GET' ? undefined : '{}') : JSON.stringify(body),
    });
  } catch {
    throw new ApiFail('network', 'Нет связи с сервером');
  }
  const data = (await res.json().catch(() => ({}))) as T & Partial<ApiError>;
  if (!res.ok) throw new ApiFail(data.error ?? 'error', data.message ?? 'Ошибка', res.status);
  return data;
}

export const uid = (): string =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`;

export const api = {
  auth: (initData: string | null, dev: { id: string; name: string } | null) =>
    req<{ token: string; state: StateDTO }>(
      'POST',
      '/auth/telegram',
      initData ? { initData } : { dev },
    ),
  state: () => req<StateDTO>('GET', '/me/state'),
  createDistrict: (name: string, emblem: string, color: string) =>
    req<StateDTO>('POST', '/district', { name, emblem, color }),
  createGang: (name: string, emblem: string, motto: string) =>
    req<StateDTO>('POST', '/gang', { name, emblem, motto }),
  build: (cell: number, type: string, operationId: string) =>
    req<StateDTO>('POST', '/buildings/build', { cell, type, operationId }),
  unlockCell: (cell: number, operationId: string) =>
    req<StateDTO>('POST', '/cells/unlock', { cell, operationId }),
  upgrade: (id: number, operationId: string) =>
    req<StateDTO>('POST', `/buildings/${id}/upgrade`, { operationId }),
  collect: (id: number, operationId: string) =>
    req<StateDTO>('POST', `/buildings/${id}/collect`, { operationId }),
  collectAll: (operationId: string) =>
    req<StateDTO>('POST', '/buildings/collect-all', { operationId }),
  quests: () => req<{ defs: QuestDef[]; states: QuestStateDTO[] }>('GET', '/quests'),
  claim: (id: string, operationId: string) =>
    req<{ state: StateDTO; states: QuestStateDTO[] }>('POST', `/quests/${id}/claim`, {
      operationId,
    }),
  leaderboard: (type: 'districts' | 'gangs') =>
    req<LeaderboardDTO>('GET', `/leaderboard?type=${type}`),
  rival: (districtId: number) => req<RivalDTO>('GET', `/rivals/${districtId}`),
  searchRivals: (q: string) =>
    req<LeaderboardRow[]>('GET', `/rivals/search?q=${encodeURIComponent(q)}`),
  rename: (name: string) => req<StateDTO>('PATCH', '/profile', { name }),
  chatHistory: () => req<ChatMessageDTO[]>('GET', '/chat/history'),
  admin: {
    metrics: () => req<any>('GET', '/admin/metrics'),
    reconcile: () => req<{ issues: any[] }>('GET', '/admin/reconcile'),
    players: (search: string) =>
      req<any[]>('GET', `/admin/players?search=${encodeURIComponent(search)}`),
    grant: (userId: number, resource: string, amount: number) =>
      req<{ ok: true }>('POST', '/admin/grant', { userId, resource, amount }),
    ban: (userId: number, banned: boolean) =>
      req<{ ok: true }>('POST', '/admin/ban', { userId, banned }),
  },
};

/** Адрес WebSocket с одноразовым тикетом (токен сессии в адрес не кладём) */
export async function chatSocketUrl(): Promise<string> {
  const { ticket } = await req<{ ticket: string }>('POST', '/chat/ticket');
  let base = API_BASE;
  if (base.startsWith('/')) base = location.origin + base;
  return `${base.replace(/^http/, 'ws')}/ws/chat?ticket=${encodeURIComponent(ticket)}`;
}
