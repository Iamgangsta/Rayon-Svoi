# Техническая ревизия — 2026-12-28

## Снимок репозитория
- Рабочая ветка: `feature/game-foundation`.
- HEAD на момент ревизии: `2dc543a842eaf4db81d2de223ca6890a99e18387`.
- Предыдущий коммит с пользовательской заставкой: `dccecb83140adf20767ed2cf3d4983ce8ec278ab`.
- PR #20 (`feature/game-foundation` → `main`) открыт, остаётся Draft. Merge не выполнялся.
- PR #19 (`feature/telegram-bot-start`) не менялся.
- `main` не изменялась.

## Что подтверждено
- GitHub Actions для HEAD `2dc543a`: Client build — success; Server checks — success.
- Client build выполняет `npm install` и `npm run build`.
- Server checks выполняет установку зависимостей и `pytest -q`.
- Render Static Site `rayon-svoi-test-client-v2`: последний deploy `dep-dcpa4b5ckfvc73b47u00`, статус live, commit `dccecb8` (пользовательская заставка). Последующий коммит `2dc543a` содержит документацию, не клиентский код.
- Render API `rayon-svoi-api`: последний deploy `dep-dcp8vrbqlpks73bfl0i0`, статус live, но собран с commit `e9d5d6f`, а не с текущим HEAD. В логах видны успешные ответы GET /health (200).
- Render Telegram bot: deploy `dep-dcp9lik9v7es73eh9g2g`, статус live, commit `c3334e1` (webhook mode).
- Ветка содержит FastAPI endpoints `/health`, `/ready`, `/api/player/bootstrap`, `POST /api/districts`; Telegram initData HMAC-SHA256 validation; asyncpg pool; schema для players/districts; unit tests.
- Клиент использует `VITE_API_BASE_URL` и отправляет raw Telegram initData в `X-Telegram-Init-Data`.

## Ограничения и риски
1. **API deploy отстаёт от Git HEAD.** Render API всё ещё работает на commit `e9d5d6f`; нельзя считать, что весь текущий код ветки уже находится в работающем API.
2. **Readiness не перепроверена в этой ревизии.** Логи подтверждают /health 200, но текущий доступ к /ready и фактическое подключение БД независимо не подтверждены. Вызовы API с настоящим Telegram initData не выполнялись.
3. **End-to-end не подтверждён.** Нет доказательства полного цикла: Telegram → bootstrap → создание района → запись PostgreSQL → повторный вход и восстановление.
4. **Ветка и production Static Site различаются по назначению.** Текущий live deploy клиента подтверждён на commit `dccecb8`; не следует путать это с полным выпуском приложения.
5. **Ориентация после старта.** Код показывает экран поворота при первоначальном portrait-входе, но после перехода в игру отдельного обработчика возврата из landscape в portrait на данный момент нет.
6. **Главный игровой экран ещё не реализован как игровой интерфейс.** Есть утверждённый концепт `concept-main-screen.webp`; текущий клиент после создания/восстановления района ещё не загружает полноценную игровую сцену.
7. **Состояние PostgreSQL и секретных переменных нельзя считать проверенным только по статусу Render.** Не раскрывать и не записывать значения BOT_TOKEN/DATABASE_URL в Git или чат.

## Приоритетные следующие шаги
1. Проверить текущие Render service settings и API deploy source/branch, не меняя сервисы.
2. Проверить /ready и журналы запуска API; подтвердить подключение к PostgreSQL без чтения/изменения пользовательских данных.
3. Сверить API deploy commit с веткой и решить, требуется ли deploy актуального кода. Перед deploy проверить, что сервис настроен на ожидаемую ветку и автодеплой; не менять production-настройки без необходимости.
4. Добавить backend integration tests с тестовой БД: создание района, повторное создание (409), bootstrap существующего района, параллельные запросы.
5. Провести end-to-end тест с владельцем в Telegram на его собственном тестовом аккаунте и без искусственной подделки initData.
6. После доказанного create/restore переходить к игровому двору по утверждённому концепту.

## Разделение статусов
- **Реализовано в коде:** backend bootstrap/create, Telegram HMAC validation, PostgreSQL schema, клиентские запросы.
- **CI проверено:** оба workflow успешны на HEAD `2dc543a`.
- **Развёрнуто:** клиент заставки live на `dccecb8`; API live на `e9d5d6f`; бот live на `c3334e1`.
- **Проверено пользователем:** пользователь подтвердил успешное прохождение заставки и экрана поворота, а также создание района в UI; это не является подтверждением записи в PostgreSQL и восстановления после повторного входа.

## Правила безопасности проекта
- Все работы вести в `feature/game-foundation` или отдельной feature-ветке.
- Не изменять `main`, не сливать Draft PR #20/#19 без отдельного разрешения.
- Не удалять и не переводить Render сервисы на платный тариф без отдельного разрешения.
- Секреты и реальные значения переменных окружения не помещать в Git, логи отчёта или чат.
