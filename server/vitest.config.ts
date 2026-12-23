import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    fileParallelism: false, // интеграционные тесты делят одну тестовую БД
    setupFiles: ['test/setup.ts'],
    testTimeout: 30_000,
    hookTimeout: 30_000,
  },
});
