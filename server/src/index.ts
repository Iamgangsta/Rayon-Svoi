import { validateBuildingConfig, validateProductionConfig } from '@rayon/shared';
import { buildApp } from './app';
import { pool, migrate } from './db';
import { env } from './env';
import { productionProblems } from './config-check';
import { closeRedis, initRedis } from './ratelimit';
import { configureBotMenu } from './bot-menu';

async function main() {
  const cfgErrors = [...validateBuildingConfig(), ...validateProductionConfig()];
  if (cfgErrors.length) {
    console.error(
      'Ошибка в конфигурации зданий (shared/src/buildings.ts, shared/src/production.ts):\n - ' +
        cfgErrors.join('\n - '),
    );
    process.exit(78);
  }
  const problems = productionProblems(env);
  if (problems.length) {
    console.error(
      `Сервер НЕ запущен: небезопасная или неполная конфигурация (режим: ${env.MODE === 'strict' ? 'production' : env.MODE}).\n - ` +
        problems.join('\n - ') +
        '\nЛокально задайте NODE_ENV=development (или запускайте pnpm dev:server). Подробности — .env.example.',
    );
    process.exit(78);
  }
  await migrate();
  await initRedis(env.REDIS_URL, env.MODE === 'strict');
  const app = await buildApp();
  await app.listen({ port: env.PORT, host: '0.0.0.0' });

  // Do not block game startup if Telegram's menu-button API is temporarily unavailable.
  void configureBotMenu(env.BOT_TOKEN).catch((error) => {
    app.log.error({ err: error }, 'Не удалось настроить кнопку запуска Mini App в Telegram');
  });

  const stop = async () => {
    await app.close();
    await closeRedis();
    await pool.end();
    process.exit(0);
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
