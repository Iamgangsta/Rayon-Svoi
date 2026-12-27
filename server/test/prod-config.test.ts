import { describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import { corsProblem, isRealBotToken, isWeakSecret, productionProblems } from '../src/config-check';
import { loadEnv } from '../src/env';

const REAL_SECRET = 'f3a9c1d27b6e4058a1c3e9d7b2f6048e5a7c91d3b8e2f4a60c1d9e7b3a5f8c20';
const REAL_TOKEN = '7012345678:AAHdqTcvCH1vGWJxfSeofSAs0K5PALDsaw0';

/** Полностью правильное боевое окружение */
const prod = {
  NODE_ENV: 'production',
  DATABASE_URL: 'postgres://rayon:Zx83kLmq@db.internal:5432/rayon',
  REDIS_URL: 'redis://127.0.0.1:6379',
  JWT_SECRET: REAL_SECRET,
  BOT_TOKEN: REAL_TOKEN,
  CORS_ORIGIN: 'https://game.example.com',
};
const check = (over: Record<string, string | undefined> = {}, base = prod) =>
  productionProblems(loadEnv({ ...base, ...over }));

describe('production: правильная конфигурация', () => {
  it('проходит без замечаний', () => expect(check()).toEqual([]));
  it('несколько доменов через запятую — ок', () =>
    expect(check({ CORS_ORIGIN: 'https://a.example.com, https://b.example.com' })).toEqual([]));
  it('DEV_AUTH=false и пустой DEV_AUTH — ок', () => {
    expect(check({ DEV_AUTH: 'false' })).toEqual([]);
    expect(check({ DEV_AUTH: '' })).toEqual([]);
  });
});

describe('production: DEV_AUTH', () => {
  for (const v of ['true', '1', 'yes', 'TRUE', 'on'])
    it(`DEV_AUTH=${v} отклоняется`, () =>
      expect(check({ DEV_AUTH: v }).join()).toMatch(/DEV_AUTH/));
  it('непонятное значение DEV_AUTH считается включённым и отклоняется', () => {
    const p = check({ DEV_AUTH: 'maybe' });
    expect(p.join()).toMatch(/DEV_AUTH/);
    expect(p.length).toBeGreaterThanOrEqual(2);
  });
});

describe('production: JWT_SECRET', () => {
  const bad: [string, string | undefined][] = [
    ['не задан', undefined],
    ['пустой', ''],
    ['пробелы', '        '],
    ['короткий', 'short'],
    ['31 символ', 'aB3$'.repeat(7) + 'xyz'],
    ['значение по умолчанию', 'dev-secret-change-me'],
    ['пример из .env.example (старый)', 'change-me-to-a-long-random-string'],
    ['секрет из тестов', 'test-secret-test-secret-test-secret-123'],
    ['один символ ×40', 'a'.repeat(40)],
    ['«changeme» с хвостом', 'changeme-changeme-changeme-changeme'],
    ['шаблон с replace', 'replace-me-replace-me-replace-me-replace-me'],
  ];
  for (const [name, v] of bad)
    it(`${name} — отклоняется`, () =>
      expect(check({ JWT_SECRET: v }).join()).toMatch(/JWT_SECRET/));
  it('секрет с пробелами по краям обрезается и проходит, если сам хорош', () =>
    expect(check({ JWT_SECRET: `  ${REAL_SECRET}  ` })).toEqual([]));
  it('isWeakSecret: настоящий случайный — не слабый', () =>
    expect(isWeakSecret(REAL_SECRET)).toBe(false));
});

describe('production: CORS', () => {
  const bad: [string, string | undefined][] = [
    ['*', '*'],
    ['не задан', undefined],
    ['пустой', ''],
    ['* среди доменов', 'https://a.example.com,*'],
    ['маска поддомена', 'https://*.example.com'],
    ['http вместо https', 'http://game.example.com'],
    ['слэш на конце', 'https://game.example.com/'],
    ['с путём', 'https://game.example.com/app'],
    ['не адрес', 'game.example.com'],
    ['null', 'null'],
  ];
  for (const [name, v] of bad)
    it(`${name} — отклоняется`, () =>
      expect(check({ CORS_ORIGIN: v }).join()).toMatch(/CORS_ORIGIN/));
  it('corsProblem: нормальный список проходит', () =>
    expect(corsProblem('https://a.example.com,https://b.example.com:8443')).toBeNull());
});

describe('production: BOT_TOKEN', () => {
  const bad: [string, string | undefined][] = [
    ['не задан', undefined],
    ['пустой', ''],
    ['заглушка из примера (старая)', '123456:replace-with-real-token'],
    ['заглушка «real-looking»', '7000000000:AAAA-real-looking-token'],
    ['без двоеточия', 'AAHdqTcvCH1vGWJxfSeofSAs0K5PALDsaw0'],
    ['слишком короткая часть после «:»', '7012345678:short'],
    ['нечисловой id', 'bot:AAHdqTcvCH1vGWJxfSeofSAs0K5PALDsaw0'],
  ];
  for (const [name, v] of bad)
    it(`${name} — отклоняется`, () => expect(check({ BOT_TOKEN: v }).join()).toMatch(/BOT_TOKEN/));
  it('isRealBotToken: настоящий формат проходит', () =>
    expect(isRealBotToken(REAL_TOKEN)).toBe(true));
});

describe('production: прочее', () => {
  it('DATABASE_URL обязателен: «тихого» localhost по умолчанию в проде нет', () => {
    const e = loadEnv({ ...prod, DATABASE_URL: undefined });
    expect(e.DATABASE_URL).toBe('');
    expect(productionProblems(e).join()).toMatch(/DATABASE_URL/);
  });
  it('в проде нет значений по умолчанию для секрета и CORS', () => {
    const e = loadEnv({ NODE_ENV: 'production' });
    expect(e.JWT_SECRET).toBe('');
    expect(e.CORS_ORIGIN).toBe('');
    expect(productionProblems(e).length).toBeGreaterThanOrEqual(4);
  });
  it('все проблемы показываются сразу, а не по одной', () => {
    const p = check({
      DEV_AUTH: 'true',
      JWT_SECRET: 'x',
      BOT_TOKEN: '',
      CORS_ORIGIN: '*',
      DATABASE_URL: undefined,
    });
    expect(p).toHaveLength(5);
  });
  it('мусорный PORT / INITDATA_MAX_AGE_SEC: понятная ошибка, а не NaN', () => {
    const e = loadEnv({ ...prod, PORT: 'abc', INITDATA_MAX_AGE_SEC: '-5' });
    expect(Number.isNaN(e.PORT)).toBe(false);
    expect(e.PORT).toBe(3000);
    expect(e.INITDATA_MAX_AGE_SEC).toBe(86400);
    const p = productionProblems(e).join();
    expect(p).toMatch(/PORT/);
    expect(p).toMatch(/INITDATA_MAX_AGE_SEC/);
  });
});

describe('NODE_ENV: отсутствие или опечатка не отключают защиту', () => {
  const noEnv = { ...prod, NODE_ENV: undefined };
  it('NODE_ENV не задан + плохая конфигурация → отклоняется', () => {
    const p = productionProblems(
      loadEnv({ DEV_AUTH: 'true', JWT_SECRET: 'dev-secret-change-me', CORS_ORIGIN: '*' }),
    );
    expect(p.join()).toMatch(/DEV_AUTH/);
    expect(p.join()).toMatch(/JWT_SECRET/);
    expect(p.join()).toMatch(/BOT_TOKEN/);
    expect(p.join()).toMatch(/CORS_ORIGIN/);
  });
  it('NODE_ENV не задан + хорошая конфигурация → запуск разрешён', () =>
    expect(productionProblems(loadEnv(noEnv))).toEqual([]));
  it('NODE_ENV пустой — как не задан', () =>
    expect(productionProblems(loadEnv({ DEV_AUTH: 'true', NODE_ENV: '' })).join()).toMatch(
      /DEV_AUTH/,
    ));
  for (const v of ['prod', 'Prod ', 'stage', 'devel', 'developmnt']) {
    it(`NODE_ENV="${v}" не отключает проверки и даёт предупреждение`, () => {
      const p = productionProblems(loadEnv({ NODE_ENV: v, DEV_AUTH: 'true' })).join();
      expect(p).toMatch(/NODE_ENV/);
      expect(p).toMatch(/DEV_AUTH/);
    });
  }
  it('регистр и пробелы: " Production " — это production', () => {
    const e = loadEnv({ ...prod, NODE_ENV: ' Production ', DEV_AUTH: 'true' });
    expect(e.MODE).toBe('strict');
    expect(productionProblems(e).join()).toMatch(/DEV_AUTH/);
  });
});

describe('локальная разработка продолжает работать', () => {
  it('development: DEV_AUTH, секрет по умолчанию и CORS * разрешены', () => {
    const e = loadEnv({ NODE_ENV: 'development', DEV_AUTH: 'true' });
    expect(e.MODE).toBe('development');
    expect(e.JWT_SECRET).toBe('dev-secret-change-me');
    expect(e.CORS_ORIGIN).toBe('*');
    expect(e.DATABASE_URL).toMatch(/localhost/);
    expect(productionProblems(e)).toEqual([]);
  });
  it('test режим тоже локальный', () =>
    expect(productionProblems(loadEnv({ NODE_ENV: 'test', DEV_AUTH: 'true' }))).toEqual([]));
  it('development без BOT_TOKEN — нормально', () =>
    expect(productionProblems(loadEnv({ NODE_ENV: 'development' }))).toEqual([]));
  it('даже локально мусор в числах и DEV_AUTH — это сообщение об ошибке', () => {
    expect(productionProblems(loadEnv({ NODE_ENV: 'development', PORT: 'x' })).join()).toMatch(
      /PORT/,
    );
    expect(
      productionProblems(loadEnv({ NODE_ENV: 'development', DEV_AUTH: 'maybe' })).join(),
    ).toMatch(/DEV_AUTH/);
  });
  it('шаблон .env.example сам по себе — локальный и проходит', async () => {
    const fs = await import('node:fs');
    const { parse } = await import('dotenv');
    const txt = fs.readFileSync(new URL('../../.env.example', import.meta.url), 'utf8');
    expect(productionProblems(loadEnv(parse(txt)))).toEqual([]);
  });
  it('но тот же шаблон с NODE_ENV=production отклоняется целиком', async () => {
    const fs = await import('node:fs');
    const { parse } = await import('dotenv');
    const txt = fs.readFileSync(new URL('../../.env.example', import.meta.url), 'utf8');
    const p = productionProblems(loadEnv({ ...parse(txt), NODE_ENV: 'production' })).join();
    expect(p).toMatch(/DEV_AUTH/);
    expect(p).toMatch(/JWT_SECRET/);
    expect(p).toMatch(/BOT_TOKEN/);
    expect(p).toMatch(/CORS_ORIGIN/);
  });
});

describe('production: dev-вход закрыт и на уровне маршрутов', () => {
  // отдельный процесс: env.ts читается один раз при импорте
  const authStatus = (nodeEnv: string) => {
    const code = `
      process.env.NODE_ENV='${nodeEnv}'; process.env.DEV_AUTH='true';
      process.env.JWT_SECRET='${REAL_SECRET}'; process.env.BOT_TOKEN='${REAL_TOKEN}';
      process.env.CORS_ORIGIN='https://game.example.com'; process.env.REDIS_URL='redis://127.0.0.1:6379'; process.env.LOG_LEVEL='silent';
      const { buildApp } = require('./src/app'); const { env } = require('./src/env');
      (async()=>{ const app=await buildApp(); await app.ready();
        const r=await app.inject({method:'POST',url:'/auth/telegram',payload:{dev:{id:'77',name:'x'}}});
        console.log(JSON.stringify({mode:env.MODE,status:r.statusCode})); process.exit(0)})();`;
    const out = spawnSync('npx', ['tsx', '-e', code], {
      cwd: new URL('..', import.meta.url).pathname,
      encoding: 'utf8',
    });
    return JSON.parse(out.stdout.trim().split('\n').pop() ?? '{}');
  };
  it.skipIf(!process.env.TEST_DATABASE_URL)(
    'контроль: в development тот же запрос пускает (проверка не «глухая»)',
    () => expect(authStatus('development')).toEqual({ mode: 'development', status: 200 }),
    60_000,
  );
  it(
    'в строгом режиме dev-вход даёт 401, даже если проверку конфигурации обошли',
    () => expect(authStatus('production')).toEqual({ mode: 'strict', status: 401 }),
    60_000,
  );
});

describe('запуск процесса: небезопасная конфигурация не стартует', () => {
  const run = (envv: Record<string, string>) =>
    spawnSync('npx', ['tsx', 'src/index.ts'], {
      cwd: new URL('..', import.meta.url).pathname,
      encoding: 'utf8',
      timeout: 40_000,
      env: { PATH: process.env.PATH ?? '', HOME: process.env.HOME ?? '', ...envv },
    });
  it('production + DEV_AUTH + слабый секрет → код 78 и объяснение, порт не открывается', () => {
    const r = run({ NODE_ENV: 'production', DEV_AUTH: 'true', JWT_SECRET: 'x', PORT: '39871' });
    expect(r.status).toBe(78);
    expect(r.stderr).toMatch(/НЕ запущен/);
    expect(r.stderr).toMatch(/DEV_AUTH/);
    expect(r.stderr).toMatch(/JWT_SECRET/);
  }, 60_000);
  it('NODE_ENV не задан + пустое окружение → код 78', () => {
    const r = run({ PORT: '39872' });
    expect(r.status).toBe(78);
    expect(r.stderr).toMatch(/BOT_TOKEN/);
  }, 60_000);
});
