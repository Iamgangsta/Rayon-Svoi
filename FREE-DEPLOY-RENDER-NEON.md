# Бесплатный тестовый деплой «РАЙОН: СВОИ»

Добавлена конфигурация Render Blueprint (`render.yaml`) для двух сервисов:
- `rayon-svoi-api` — Fastify API, Render Free;
- `rayon-svoi-client` — Vite/Phaser статический клиент, Render Free.

## Что понадобится
1. GitHub-репозиторий с распакованными исходниками проекта (Render Blueprint удобнее подключать к GitHub; ZIP напрямую как источник автодеплоя не используется).
2. Render аккаунт с доступным Free планом.
3. Neon PostgreSQL Free база.
4. Telegram бот, созданный через @BotFather — его токен нужен только в Render Environment.

## Как запустить
1. Распаковать этот архив и загрузить его содержимое в отдельный GitHub-репозиторий/ветку, не публикуя `.env`, секреты, дампы и `node_modules`.
2. В Render выбрать **New → Blueprint**, подключить репозиторий, где лежит `render.yaml`, и создать оба сервиса.
3. В Neon создать PostgreSQL базу и скопировать connection string (с SSL-параметром, если Neon его выдаёт) в `DATABASE_URL` у `rayon-svoi-api`.
4. В `rayon-svoi-api` задать `BOT_TOKEN`, `CORS_ORIGIN` (полный HTTPS URL клиентского Render Static Site, без завершающего `/`) и `ADMIN_TG_IDS` (Telegram numeric ID админа). `JWT_SECRET` Blueprint генерирует сам. Не включать `DEV_AUTH` в проде.
5. В `rayon-svoi-client` задать `VITE_API_URL` как URL API-сервиса Render с суффиксом `/api`, например `https://rayon-svoi-api.onrender.com/api` — подставить фактический домен сервиса.
6. После настройки переменных запустить/перезапустить деплой обоих сервисов. Проверить API: `https://<API-DOMAIN>/health` должен вернуть `{"ok":true}`.
7. В @BotFather настроить Mini App на HTTPS URL клиентского статического сайта.

## Ограничения бесплатного теста
- Render Free web service может засыпать после бездействия; первый запрос после сна медленный.
- Бесплатный сервис не предназначен для постоянного production и имеет лимиты/ограничения Render.
- Neon Free тоже имеет квоты и может приостанавливать неактивные вычисления.
- Redis обязателен для production-конфигурации: создайте Redis instance (например, Redis-compatible managed service) и укажите его private connection URL в `REDIS_URL` у `rayon-svoi-api`. Без Redis production API откажется запускаться. Локальная разработка в `NODE_ENV=development` может работать с in-memory fallback только на одном экземпляре.
- Telegram вход работает только с корректным `BOT_TOKEN` и `initData` из Mini App. DEV_AUTH остаётся выключенным.

## Проверки
Исходный ZIP прошёл проверку целостности архива. В этой конфигурационной версии build, Render deployment и вход внутри Telegram ещё не запускались; успешный запуск нельзя считать подтверждённым до проверки по URL.
