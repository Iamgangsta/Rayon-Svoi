import type { Env } from './env';

/** Достаточно полей, чтобы проверять и настоящий env, и тестовые объекты */
export type CheckedEnv = Pick<
  Env,
  'MODE' | 'DEV_AUTH' | 'JWT_SECRET' | 'BOT_TOKEN' | 'CORS_ORIGIN' | 'DATABASE_URL'
> &
  Partial<Pick<Env, 'parseIssues' | 'REDIS_URL'>>;

/** Секреты из примеров, документации и тестов — боевыми быть не могут */
const KNOWN_SECRETS = [
  'dev-secret-change-me',
  'change-me-to-a-long-random-string',
  'change-me',
  'changeme',
  'secret',
  'password',
  'test-secret-test-secret-test-secret-123',
  'replace-me',
  'your-secret-here',
];

export function isWeakSecret(secret: string): boolean {
  const s = secret.trim();
  if (s.length < 32) return true;
  const lower = s.toLowerCase();
  if (KNOWN_SECRETS.some((k) => lower === k || lower.startsWith(k))) return true;
  if (/(change|replace|example|your|secret|password|test)/.test(lower) && new Set(lower).size < 20)
    return true;
  if (new Set(s).size < 8) return true; // «aaaa…», «abababab…»
  return false;
}

/** Настоящий токен бота: «<числовой id>:<~35 символов>». Заглушки из примеров не проходят. */
export function isRealBotToken(t: string): boolean {
  if (!/^\d{6,}:[A-Za-z0-9_-]{30,}$/.test(t)) return false;
  if (t.startsWith('123456:')) return false;
  return !/(replace|example|token|your|real-looking)/i.test(t);
}

/** Список origin'ов: только https, без '*', без путей. Возвращает описание ошибки или null. */
export function corsProblem(value: string): string | null {
  const items = value
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  if (!items.length)
    return 'CORS_ORIGIN не задан — укажите домен игры, например https://game.example.com';
  for (const o of items) {
    if (o.includes('*')) return `CORS_ORIGIN содержит "*" ("${o}") — укажите конкретный домен игры`;
    let u: URL;
    try {
      u = new URL(o);
    } catch {
      return `CORS_ORIGIN: "${o}" — не адрес вида https://домен`;
    }
    if (u.protocol !== 'https:') return `CORS_ORIGIN: "${o}" — в проде нужен https`;
    if (u.origin !== o)
      return `CORS_ORIGIN: "${o}" — нужен чистый origin без пути и слэша на конце (${u.origin})`;
  }
  return null;
}

/**
 * Что не так с конфигурацией. Пустой список = можно запускать.
 * Локальные режимы (development/test) проверяются мягко; всё остальное — включая
 * ситуацию, когда NODE_ENV вообще не задан, — как прод.
 */
export function productionProblems(e: CheckedEnv): string[] {
  const problems: string[] = [...(e.parseIssues ?? [])];
  if (e.MODE !== 'strict') return problems;

  if (e.DEV_AUTH) problems.push('DEV_AUTH включён — вход без Telegram в проде запрещён');
  if (!e.JWT_SECRET) problems.push('JWT_SECRET не задан');
  else if (isWeakSecret(e.JWT_SECRET))
    problems.push(
      'JWT_SECRET слабый: короче 32 символов, шаблонный или из примера (сгенерируйте: openssl rand -hex 48)',
    );
  if (!e.BOT_TOKEN) problems.push('BOT_TOKEN не задан (нужен токен бота от @BotFather)');
  else if (!isRealBotToken(e.BOT_TOKEN))
    problems.push(
      'BOT_TOKEN похож на заглушку или имеет неверный формат (ожидается 123456789:AA…)',
    );
  const c = corsProblem(e.CORS_ORIGIN);
  if (c) problems.push(c);
  if (!e.DATABASE_URL) problems.push('DATABASE_URL не задан');\n  if (!e.REDIS_URL) problems.push('REDIS_URL не задан — Redis обязателен для распределённых лимитов и WebSocket в production');
  return problems;
}
