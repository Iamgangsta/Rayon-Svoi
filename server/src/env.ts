import 'dotenv/config';
import { config } from 'dotenv';
// при запуске через pnpm --filter cwd = server/, .env лежит в корне монорепо
config({ path: '../.env' });

type Source = Record<string, string | undefined>;

/** Режим работы. «Строгий» = всё, что не объявлено локальным, считается продом. */
export type Mode = 'development' | 'test' | 'strict';

const LOCAL_MODES = new Set(['development', 'test']);

/** Пустая строка считается «не задано» (так бывает в .env: `KEY=`). */
const raw = (s: Source, k: string): string | undefined => {
  const v = s[k]?.trim();
  return v === undefined || v === '' ? undefined : v;
};

export interface Env {
  /** Нормализованное NODE_ENV как задано (или '' если не задано) */
  NODE_ENV: string;
  /** development/test — только если это явно указано; иначе 'strict' (как прод) */
  MODE: Mode;
  PORT: number;
  DATABASE_URL: string;
  REDIS_URL: string;
  JWT_SECRET: string;
  BOT_TOKEN: string;
  INITDATA_MAX_AGE_SEC: number;
  ADMIN_TG_IDS: string[];
  DEV_AUTH: boolean;
  CORS_ORIGIN: string;
  /** Что не удалось разобрать (мусор вместо числа/булева, неизвестный NODE_ENV и т.п.) */
  parseIssues: string[];
  /** Какие переменные реально были заданы (нужно, чтобы в проде не работали «молчаливые» значения по умолчанию) */
  provided: Record<'DATABASE_URL' | 'JWT_SECRET' | 'BOT_TOKEN' | 'CORS_ORIGIN', boolean>;
}

/**
 * Безопасный разбор окружения. Ничего не бросает: проблемы складывает в parseIssues,
 * а в значениях оставляет «самый безопасный» вариант (мусорный DEV_AUTH — это true,
 * чтобы проверка конфигурации его заметила, а не молча выключила).
 */
export function loadEnv(src: Source): Env {
  const issues: string[] = [];

  const nodeEnvRaw = raw(src, 'NODE_ENV');
  const nodeEnv = (nodeEnvRaw ?? '').toLowerCase();
  let mode: Mode = 'strict';
  if (LOCAL_MODES.has(nodeEnv)) mode = nodeEnv as Mode;
  else if (nodeEnvRaw !== undefined && nodeEnv !== 'production')
    issues.push(
      `NODE_ENV="${nodeEnvRaw}" не распознан (допустимо: production, development, test) — действуют правила прода`,
    );

  const bool = (key: string, def: boolean): boolean => {
    const v = raw(src, key)?.toLowerCase();
    if (v === undefined) return def;
    if (['true', '1', 'yes', 'on'].includes(v)) return true;
    if (['false', '0', 'no', 'off'].includes(v)) return false;
    issues.push(`${key}="${src[key]}" — ожидалось true/false`);
    return true; // «не поняли» = считаем включённым, чтобы проверка сработала
  };

  const int = (key: string, def: number, min: number, max: number): number => {
    const v = raw(src, key);
    if (v === undefined) return def;
    const n = Number(v);
    if (!Number.isInteger(n) || n < min || n > max) {
      issues.push(`${key}="${v}" — ожидалось целое число от ${min} до ${max}`);
      return def;
    }
    return n;
  };

  const local = mode !== 'strict';
  const jwt = raw(src, 'JWT_SECRET');
  const db = raw(src, 'DATABASE_URL');
  const bot = raw(src, 'BOT_TOKEN');
  const cors = raw(src, 'CORS_ORIGIN');

  return {
    NODE_ENV: nodeEnv,
    MODE: mode,
    PORT: int('PORT', 3000, 1, 65535),
    // значения по умолчанию подставляются только локально; в строгом режиме их нет вовсе
    DATABASE_URL: db ?? (local ? 'postgres://rayon:rayon@localhost:5432/rayon' : ''),
    REDIS_URL: raw(src, 'REDIS_URL') ?? '',
    JWT_SECRET: jwt ?? (local ? 'dev-secret-change-me' : ''),
    BOT_TOKEN: bot ?? '',
    INITDATA_MAX_AGE_SEC: int('INITDATA_MAX_AGE_SEC', 86400, 1, 31 * 86400),
    ADMIN_TG_IDS: (raw(src, 'ADMIN_TG_IDS') ?? '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean),
    DEV_AUTH: bool('DEV_AUTH', false),
    CORS_ORIGIN: cors ?? (local ? '*' : ''),
    parseIssues: issues,
    provided: {
      DATABASE_URL: db !== undefined,
      JWT_SECRET: jwt !== undefined,
      BOT_TOKEN: bot !== undefined,
      CORS_ORIGIN: cors !== undefined,
    },
  };
}

export const env: Env = loadEnv(process.env);
