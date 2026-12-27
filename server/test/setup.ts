// Интеграционные тесты идут только в БД, имя которой содержит "test" (TEST_DATABASE_URL).
// Без неё интеграционные наборы пропускаются, юнит-тесты работают как обычно.
if (process.env.TEST_DATABASE_URL) {
  process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
}
process.env.NODE_ENV = 'test';
process.env.DEV_AUTH = 'true';
process.env.JWT_SECRET = 'test-secret-test-secret-test-secret-123';
process.env.ADMIN_TG_IDS = 'dev:1';
process.env.CORS_ORIGIN = '*';
// Preserve REDIS_URL supplied by CI so Redis integration tests can run.
process.env.LOG_LEVEL = 'silent';
