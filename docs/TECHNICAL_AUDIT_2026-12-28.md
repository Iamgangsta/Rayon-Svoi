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
- Render API `rayon-svoi-api`: последний deploy `dep-dcp8vrbqlpks73bfl0i0`, статус live, commit `e9d5d6f`. Сравнение этого commit с HEAD показало, что последующие 5 коммитов меняли только документацию и клиентские файлы; файлов `server/**` среди изменений нет. Поэтому API deploy соответствует последнему изменению backend-кода, а не является устаревшим по серверной части. В логах видны успешные ответы GET /health (200).
- Render Telegram bot: deploy `dep-dcp9lik9v7es73eh9g2g`, статус live, commit `c3334e1` (webhook mode).
- Ветка содержит FastAPI endpoints `/health`, `/ready`, `/api/player/bootstrap`, `POST /api/districts`; Telegram initData HMAC-SHA256 validation; asyncpg pool; schema для players/districts; unit tests.
- Клиент использует `VITE_API_BASE_URL` и отправляет raw Telegram initData в `X-Telegram-Init-Data`.

## Ограничения и риски
1. **API deploy не совпадает с общим HEAD, но backend-код не отстаёт.** Сравнение `e9d5d6f...2dc543a` показало, что после API deploy менялись только docs и client. Render API настроен на `feature/game-foundation` с autoDeploy on commit; серверная часть соответствует последнему изменению `server/**`.
2. **Readiness не перепроверена в этой ревизии.** Логи подтверждают /health 200, но текущий доступ к /ready и фактическое подключение БД независимо не подтверждены. Вызовы API с настоящим Telegram initData не выполнялись.
3. **End-to-end не подтверждён.** Нет доказательства полного цикла: Telegram → bootstrap → создание района → запись PostgreSQL → повторный вход и восстановление.
4. **Ветка и production Static Site различаются по назначению.** Текущий live deploy клиента подтверждён на commit `dccecb8`; не следует путать это с полным выпуском приложения.
5. **Ориентация после старта.** Код показывает экран поворота при первоначальном portrait-входе, но после перехода в игру отдельного обработчика возврата из landscape в portrait на данный момент нет.
6. **Главный игровой экран ещё не реализован как игровой интерфейс.** Есть утверждённый концепт `concept-main-screen.webp`; текущий клиент после создания/восстановления района ещё не загружает полноценную игровую сцену.
7. **Состояние PostgreSQL и секретных переменных нельзя считать проверенным только по статусу Render.** Не раскрывать и не записывать значения BOT_TOKEN/DATABASE_URL в Git или чат.

## Приоритетные следующие шаги
1. Проверить /ready и журналы запуска API; подтвердить подключение к PostgreSQL без чтения/изменения пользовательских данных.
2. Добавить backend integration tests с тестовой БД: создание района, повторное создание (409), bootstrap существующего района, параллельные запросы.
3. Провести end-to-end тест с владельцем в Telegram на его собственном тестовом аккаунте и без искусственной подделки initData.
4. После доказанного create/restore переходить к игровому двору по утверждённому концепту.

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


## Уточнение по API deploy
- Read-only проверка Render service settings подтвердила: API настроен на ветку `feature/game-foundation`, autoDeploy включён при коммите, тариф Free, health check `/health`.
- Сравнение `e9d5d6f...2dc543a` показало изменения только в CHANGELOG/PROJECT_STATUS и client-файлах; `server/**` не менялся. Следовательно, API deploy `e9d5d6f` содержит актуальный backend-код на момент ревизии. Первоначальная формулировка о том, что backend deploy отстаёт, была слишком широкой и исправлена.
- Static Site также настроен на `feature/game-foundation` с autoDeploy при коммите; bot — на `feature/telegram-bot-start` с autoDeploy.
- Фактическая проверка `/ready` всё ещё нужна: Render service config и /health 200 не доказывают DB readiness.


## Проверка PostgreSQL readiness — 2026-12-28 (read-only)
- Render API service settings подтверждены: сервис live/не suspended, branch `feature/game-foundation`, autoDeploy при коммите, Free plan, health check `/health`; секретные env значения не читались.
- В текущем окне Render app logs подтверждены регулярные GET `/health` → 200. Запросов `/ready` в доступных request logs не найдено.
- Прямой HTTP запрос к `/ready` из текущего инструментария выполнить не удалось: веб-доступ к адресу API недоступен, а контейнер не имеет DNS/network доступа. Поэтому состояние PostgreSQL по факту не подтверждено.
- В API request logs не найдено запросов `/api/player/bootstrap` или `POST /api/districts` в доступном окне. Следовательно, запись района и повторное восстановление через живой API не подтверждены.
- Никаких POST запросов, миграций, записей или изменений пользовательских данных не выполнялось.
- Следующий безопасный шаг — получить успешный `GET /ready` и провести тест create/restore через Telegram Mini App с тестовым районом; до этого не объявлять persistence проверенным.
