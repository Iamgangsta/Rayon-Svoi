# РАЙОН: СВОИ — статус проекта и передача контекста

Последнее обновление: 2026-12-28

## 1. Основные правила
- Не отходить от утверждённого концепт-арта. Не менять композицию, внешний вид объектов, палитру, атмосферу и расположение элементов без согласования.
- Основная ориентация игры — Landscape. Базовая композиция 16:9 с адаптацией под реальные экраны iPhone/Android без растягивания и обрезания важных объектов.
- Разработка ведётся в `feature/game-foundation`. `main` не изменять и не сливать PR без явного разрешения.
- Пользователь не программист и часто работает с iPhone: изменения вносить в репозиторий самостоятельно, фиксировать результаты и давать только конкретные действия.
- Не смешивать с отдельным проектом Legacy War.
- Не записывать секреты, BOT_TOKEN, пароли или ключи в Git.

## 2. Репозиторий и ветки
- Репозиторий: https://github.com/Iamgangsta/Rayon-Svoi
- `main`: исходная ветка; концепт главного экрана хранится здесь.
- `feature/game-foundation`: рабочая ветка клиентской основы и следующих игровых систем.
- `feature/telegram-bot-start`: отдельная ветка Telegram-бота.
- PR №19: https://github.com/Iamgangsta/Rayon-Svoi/pull/19 — draft `feature/telegram-bot-start` → `main`; не сливать без разрешения.

## 3. Утверждённые изображения и визуальные решения

### Главный экран
- Источник истины: `client/public/art/concept-main-screen.webp` из `main`.
- Ссылка: https://github.com/Iamgangsta/Rayon-Svoi/blob/main/client/public/art/concept-main-screen.webp
- Файл визуально изучен 2026-12-28.
- В концепте: изометрический городской двор с многоэтажками, центральным зданием клана и статуей, магазинами/сервисными зданиями по территории, дорогами, машинами, зеленью и нижней навигацией. Верхняя часть содержит профиль и валюты; по краям — квесты и игровые карточки; справа — турнир/кузница/батл-пасс/подарок; снизу — Главный двор, Герой, Инвентарь, Квесты, Друзья, Чат, Рейтинг, Путь, Магазин.
- Не копировать имя, уровень, баланс и конкретные игровые значения из демонстрационного концепта в реальные аккаунты. Сохранять композицию и стиль; игровые данные будут динамическими.
- До реализации главного экрана сверять его с этим изображением, а не придумывать новый UI.

### Splash Screen №1
- Файл: `client/public/art/splash-screen.webp` в `feature/game-foundation`.
- Ссылка: https://github.com/Iamgangsta/Rayon-Svoi/blob/feature/game-foundation/client/public/art/splash-screen.webp
- Blob SHA: `c1deca7660129172c11805737f9bf0b228400008`, размер 2,294,320 байт.
- Пользователь утвердил исходник без перерисовки и изменения надписей.
- Изображение используется только как стартовая заставка.
- Показывать целиком с сохранением пропорций; не обрезать главного героя и логотип; плавное появление и индикатор загрузки.

## 4. Текущая реализация клиента
Стек: React 18 + TypeScript + Vite. Клиент находится в `client/`.
- `client/src/main.tsx` — точка входа React.
- `client/src/App.tsx` — стартовый сценарий.
- `client/src/styles.css` — заставка и адаптивные экраны первого входа.
- `client/public/art/splash-screen.webp` — оригинал заставки.
- `.github/workflows/client-build.yml` — GitHub Actions production build на Node.js 20.
- CI build первоначальной версии прошёл успешно: run #1, commit `66309ba3d58e8901b3cecd0253f291aab4c339a6`.
- После добавления сценария первого входа и адаптивной формы создания района GitHub Actions завершился успешно: run #2 для commit `8c3523d0f78247b337e4a39e433dd2ea07025721` и run #3 для commit `30e57ace7dbf7f88e5194f2ce650070e17f97ba6` — оба conclusion `success`.

### Поведение приложения сейчас
1. React запускается и показывает оригинальную заставку.
2. В Telegram WebApp вызывает `ready()`, `expand()`, устанавливает тёмный цвет шапки/фона, если методы доступны.
3. После загрузки заставки проверяет наличие `window.Telegram.WebApp.initData`.
4. Если приложение открыто вне Telegram — показывает сообщение, что нужно открыть игру через `@Rayonsvoibot`.
5. Если initData присутствует — делает запрос `GET /api/player/bootstrap` с заголовком `X-Telegram-Init-Data`.
6. Если сервер сообщает, что район отсутствует, показывается форма создания района.
7. Форма проверяет длину названия 3–24 символа и отправляет `POST /api/districts` с JSON `{"name":"..."}` и тем же заголовком авторизации.
8. При найденном районе показывается экран восстановления/продолжения.
9. При ошибке соединения показывается экран ошибки и повторный запрос.

### Важные ограничения
- Backend endpoint-ы `/api/player/bootstrap` и `/api/districts` пока НЕ реализованы. Запросы клиента пока не могут успешно завершиться.
- Проверка подписи Telegram initData на сервере не реализована. Нельзя доверять клиентским данным до серверной HMAC-валидации.
- PostgreSQL/Redis не подключены; создание района пока не сохраняется.
- Экран найденного района пока не ведёт в игровую сцену.
- Экран вне Telegram не является полноценной браузерной авторизацией.
- Горизонтальная ориентация пока не блокируется принудительно: поддержка зависит от Telegram WebView/устройства. Основной layout рассчитан на landscape.
- Реальный запуск внутри Telegram на iOS/Android ещё не проверялся.

## 5. Telegram-бот
- Username: `@Rayonsvoibot`.
- Render service: `rayon-svoi-telegram-bot`.
- URL: https://rayon-svoi-telegram-bot.onrender.com
- Dashboard: https://dashboard.render.com/web/srv-dcoukh3tqb8s7394vgqg
- Ветка: `feature/telegram-bot-start`, rootDir `bot`, build `npm install`, start `npm start`, health path `/health`.
- Пользователь проверил `/start` и подтвердил, что бот отвечает корректно.
- BOT_TOKEN пользователь самостоятельно добавил в Render Environment. Не запрашивать токен в чате.
- `MINI_APP_URL` не настроен; бот пока не открывает клиентское приложение.
- Render Free может усыплять сервис после неактивности.
- Утверждённый текст /start не менять без согласования:
  
  ```text
  🏙 РАЙОН: СВОИ

  Добро пожаловать в игру, где ты сам создаёшь и развиваешь свой район!

  Строй здания, собирай банду, соревнуйся с другими игроками, развивай свою территорию и зарабатывай.

  Здесь всё зависит от тебя!

  Готов построить свой район? 🤝
  ```
- Кнопка: `🏙 ИГРАТЬ`.

## 6. Порядок первого входа
1. Игрок открывает `@Rayonsvoibot`.
2. Нажимает /start.
3. Бот показывает приветствие и кнопку «🏙 ИГРАТЬ».
4. Кнопка открывает Mini App.
5. Splash Screen №1.
6. Сервер валидирует Telegram initData и проверяет профиль/район.
7. Если района нет — игрок вводит название.
8. Сервер повторно валидирует initData, проверяет название и создаёт район с начальным состоянием.
9. Главный экран — личный район, реализованный по утверждённому концепту. В стартовой версии состав/состояние объектов нужно определить отдельно, не копировать автоматически демонстрационный наполненный концепт.
10. Пошаговое обучение.
11. При повторном входе сервер возвращает сохранённый район.

## 7. Техническое направление
Предлагаемая архитектура, не считать реализованной до фактического добавления:
- Frontend: React + TypeScript + Vite.
- Игровая сцена: Phaser 3 (подключать при начале реализации сцены).
- Backend: Python + FastAPI.
- База данных: PostgreSQL.
- Redis: кэш/очереди/временное состояние по мере необходимости.
- Telegram Mini App authentication: обязательная серверная проверка подписи initData, проверка auth_date и защита от подмены user_id.
- Секрет BOT_TOKEN должен храниться только в переменных окружения backend.

## 8. Следующие задачи — строго по порядку
1. Дождаться и проверить GitHub Actions для последнего клиентского коммита; исправить ошибки.
2. Реализовать backend FastAPI: health/readiness, Telegram initData HMAC validation, endpoint bootstrap и создание района.
3. Подключить PostgreSQL и миграции/таблицы пользователей и районов; обеспечить уникальность Telegram user ID и безопасную транзакцию создания.
4. Добавить переменные окружения backend в хостинг и подключить API к клиенту; секреты не помещать в Git.
5. Проверить создание района и повторный вход на тестовом Telegram аккаунте.
6. Реализовать игровой двор, сверяясь с утверждённым концепт-артом.
7. Добавить обучение.
8. Проверить адаптацию iPhone/Android и работу внутри Telegram WebView.
9. Подготовить draft PR в main. Не выполнять merge без разрешения.

## 9. Нельзя делать без согласования
- Не менять утверждённые изображения/композицию и текст /start.
- Не менять main и не сливать PR.
- Не удалять/переиспользовать существующие Render-сервисы без проверки.
- Не добавлять Stars, валюты, экономику и игровые механики по догадке.
- Не записывать секреты в Git.


## 10. Backend foundation — 2026-12-28

Реализовано в `feature/game-foundation`:
- `server/app/main.py`: FastAPI endpoints `/health`, `/ready`, `GET /api/player/bootstrap`, `POST /api/districts`.
- `server/app/auth/telegram.py`: HMAC-SHA256 проверка raw Telegram initData, duplicate-field rejection, constant-time signature comparison, auth_date window (24 часа по умолчанию, небольшой допуск будущего времени).
- `server/app/db.py`: доступ к asyncpg pool.
- `server/schema.sql`: PostgreSQL players/districts, UUID, FK, unique Telegram ID и один район на игрока.
- `server/requirements.txt`, `server/.env.example`, `server/README.md`.
- `server/tests/test_telegram_auth.py`: тесты валидной подписи, подмены, истёкшей и будущей даты.
- `.github/workflows/server-check.yml`: pytest на Python 3.12.

API соответствует контракту клиента: bootstrap возвращает `{district: null | {id, name}}`; создание принимает `{name}` и возвращает `{district: {id, name}}`. Идентификатор игрока берётся только из Telegram initData после проверки подписи. BOT_TOKEN и DATABASE_URL читаются из окружения; реальные секреты не добавлялись в Git.

Ограничения / ещё не выполнено:
- GitHub Actions backend workflow создан и запущен; результат проверяется отдельно.
- PostgreSQL ещё не provisioned/подключён, schema.sql не применялась к живой БД.
- BOT_TOKEN не задан на backend-хостинге; Telegram end-to-end авторизация не проверена.
- API не развернут, клиент и бот пока не подключены к новому backend.
- Проверка PostgreSQL persistence и конкурентного создания района требует интеграционного теста с реальной PostgreSQL.
- `/health` проверяет процесс; `/ready` отдельно проверяет БД.
- Redis пока не добавлялся: для первого сохранения района он не требуется.

Следующий этап: дождаться CI; затем согласовать/создать отдельную PostgreSQL базу и отдельный backend service, не изменяя существующие Render-сервисы. После настройки секретов применить schema.sql и провести Telegram end-to-end тест.


### Render infrastructure update — 2026-12-28
- Created separate PostgreSQL 18 database `rayon-svoi-db` in Frankfurt, Render ID `dpg-dcp59lks728c73b4cm0g-a`; status was confirmed `available`.
- Database uses Render Free plan and has a scheduled expiration on 2027-01-27. This is temporary for integration testing, not production storage; migrate to a paid/non-expiring database before launch and verify backup/retention settings.
- Created separate Python web service `rayon-svoi-api`, ID `srv-dcp59pt9fdbs73aos330`, URL https://rayon-svoi-api.onrender.com, Frankfurt, Free plan, branch `feature/game-foundation`, rootDir `server`, health check `/health`, auto deploy enabled.
- Existing API service `rayon-svoi-api-qo50`, static client and Telegram bot were not changed.
- Render tool did not expose the database connection string. The owner must set `DATABASE_URL` using the database's Internal Database URL and set `BOT_TOKEN` in the new API service Environment page. Never paste BOT_TOKEN into chat or GitHub.
- On startup, backend now applies idempotent `server/schema.sql` automatically once DATABASE_URL is set.
- CI initially failed because pytest could not import package `app`; added `server/pytest.ini` with `pythonpath = .`. A fresh run for the latest commit has not yet been confirmed.
- Deployment/DB are not yet end-to-end ready until environment secrets are configured and `/ready` returns ready.


## Актуализация состояния — 2026-12-28

Эта запись уточняет более ранние статусы выше; при расхождении ориентироваться на этот блок и свежие результаты GitHub/Render.

### Клиент
- Клиентская сборка GitHub Actions: Client build run #5, commit `d9d102dcce93edb274381c9f83f2b95bd008fa96`, завершилась `success`.
- Для отдельного backend origin добавлен `VITE_API_BASE_URL`; типизация Vite env исправлена в `client/src/vite-env.d.ts`.
- Успешная сборка подтверждает TypeScript/Vite production build, но не работу Mini App в Telegram и не сохранение района в БД.
- Static Site `rayon-svoi-client-qo50` по-прежнему отслеживает `main`; рабочая ветка ещё не опубликована этим сервисом.

### Backend и Render
- Отдельный API service `rayon-svoi-api` создан на Render из `feature/game-foundation`; адрес: https://rayon-svoi-api.onrender.com.
- На последней проверке сервис был `live`; `/health` и `/ready` отвечали успешно после настройки окружения.
- Отдельная PostgreSQL `rayon-svoi-db` создана; база временная Free и истекает 2027-01-27.
- Наличие успешного `/ready` подтверждает подключение к БД и проверку `SELECT 1`, но само по себе не подтверждает успешное создание района через API.
- Полный Telegram сценарий с реальным подписанным initData, созданием района и повторным входом ещё не подтверждён.
- Нельзя считать CORS и клиентскую production-конфигурацию завершёнными: Static Site пока на `main`, требуется согласованный релиз, точный `CORS_ORIGINS` и `VITE_API_BASE_URL` в окружении сборки.
- Server checks для актуального head commit отдельным успешным CI запуском пока не подтверждены.

### Git / PR
- На момент актуализации `feature/game-foundation` — commit `39dd77efa46f71f8e0d9105ab30bc4516691378c`.
- Сравнение с `main`: ahead 49, behind 0; merge base — `7f5366317c31311f6839a112baae42eedd8643f1`.
- Открытый PR №19 относится к другой ветке `feature/telegram-bot-start`; его не менять.
- PR для `feature/game-foundation` подготавливается отдельно как Draft.
- `main` не изменён; merge и переключение production Static Site не выполнялись.


### CI PR №20 — 2026-12-28
- Для PR head `bcf3505a94d61ed7b8dff73faca6b0f178d01281` GitHub Actions завершил обе проверки успешно.
- Client build: run `52336017032`, job `build`, шаги `npm install` и `npm run build` — success.
- Server checks: run `52336016932`, job `test`, шаги `pip install -r requirements.txt` и `pytest -q` — success.
- Оба check-run имеют conclusion `success`; это CI-сборка клиента и unit-тесты backend, не end-to-end тест Telegram/Render.
- PR #20 остаётся Draft; по текущему состоянию GitHub PR clean/mergeable, но merge не выполнялся.


### Backend hardening — 2026-12-28
- Повторно проверены GitHub Actions на PR #20 head `f474383e5bc66d2948379f386c04f7548ea4d3e6`: client build run `52336411619` и server checks run `52336411779`, оба завершились с conclusion `success`.
- При чтении backend найден дефект: `require_pool` вызывал `get_pool`, который выбрасывал RuntimeError при отсутствии пула, поэтому ожидаемый HTTP 503 не возвращался.
- Исправлено: `require_pool` теперь проверяет `app.state.pool` напрямую и возвращает HTTP 503 с сообщением о неподключённой БД.
- Добавлен unit test на поведение при отсутствующем пуле.
- Новые коммиты после этой проверки запускают CI повторно; результат для новых head нужно подтвердить отдельно.
- Реальный create/restore flow через Telegram пока не подтверждён: для него нужен настоящий Telegram initData и проверка с тестовой/изолированной записью в БД. Production данные не трогать.


## План дальнейшей разработки — актуализация 2026-12-28

### Текущая точка
- Рабочая ветка: `feature/game-foundation`; зафиксированный исходный HEAD перед этой записью: `dccecb83140adf20767ed2cf3d4983ce8ec278ab`.
- Пользовательская вертикальная заставка загружена в `client/public/art/splash-screen.webp`; Render Static Site получил соответствующий deploy. Пользователь подтвердил, что переход заставки к экрану поворота и далее в landscape работает.
- Адаптация под все модели устройств пока не считается полностью проверенной: нужны проверки на разных размерах экранов и в Telegram WebView.
- Перед дальнейшей реализацией обязательно сверять фактический код, CI и Render; старые заметки в этом файле могут содержать промежуточные состояния.

### Очередность работ
1. **Техническая ревизия текущего состояния.** Проверить HEAD, GitHub Actions для последнего коммита, фактические файлы backend/client, статусы Render и доступность `/health` и `/ready`. Составить список расхождений документации и реального состояния.
2. **Завершить backend и хранение.** Подтвердить переменные окружения без раскрытия секретов, PostgreSQL connection, применение схемы, Telegram HMAC validation, bootstrap, безопасное создание района и повторное восстановление. Добавить/проверить тесты конкурентного создания и повторного входа.
3. **Подключить клиент к API.** Проверить URL API, CORS и Telegram initData в WebView. Пройти полный сценарий: бот → кнопка «ИГРАТЬ» → заставка → создание района → повторный вход. Не считать функцию готовой только по успешному CI или /ready.
4. **Адаптивная основа.** Сохранить утверждённую горизонтальную игровую композицию и адаптировать её к iPhone/Android, планшетам, safe areas и разным aspect ratio; не растягивать и не обрезать важные элементы. Проверить возврат в portrait после запуска.
5. **Главный игровой двор.** Реализовать по утверждённому `concept-main-screen.webp`, не придумывая новую композицию. Сначала каркас и адаптивная сетка, затем интерактивные зоны и реальные данные.
6. **Игровой цикл и обучение.** После утверждения состава стартового района реализовать понятный первый игровой цикл и пошаговое обучение.
7. **Проверка перед открытием игрокам.** Регрессия входа, сохранения, мобильных экранов, ошибок сети, повторных запросов и производительности; затем ограниченное тестирование.

### Правила фиксации
- Каждое согласованное решение, изменение кода, исправление, проверка, ошибка и известное ограничение записываются в `PROJECT_STATUS.md` и/или `CHANGELOG.md`.
- После законченного набора изменений создавать отдельный понятный commit в `feature/game-foundation`.
- Не коммитить секреты, токены и реальные значения переменных окружения.
- Не менять `main`, не сливать Draft PR и не менять/удалять существующие Render-сервисы без отдельного разрешения.
- Отмечать отдельно: «реализовано», «CI прошло», «развёрнуто» и «проверено пользователем» — это разные статусы.

### Ближайшая задача
Начать с технической ревизии и подтверждения полного backend/API состояния. Не переходить к большому объёму игрового UI, пока не доказано, что игрок может безопасно создать район и восстановить его после повторного входа.


## Техническая ревизия — 2026-12-28
- Актуальный HEAD: `2dc543a842eaf4db81d2de223ca6890a99e18387`; Client build и Server checks на этом HEAD завершились success.
- PR #20 открыт и остаётся Draft; merge в `main` не выполнялся.
- Render Static Site live на commit `dccecb8`; API live на более старом commit `e9d5d6f`; Telegram bot live на commit `c3334e1`.
- В API логах подтверждены GET /health 200. Текущий /ready и полный Telegram→PostgreSQL create/restore flow в этой ревизии не подтверждены.
- Backend endpoints, Telegram HMAC validation и схема PostgreSQL присутствуют в текущей feature-ветке; наличие кода не означает, что он уже развернут в API.
- Экран поворота работает при первоначальном входе в portrait, но обработчик возврата в portrait после старта игры пока не реализован.
- Полноценный игровой двор ещё не реализован; исходный концепт сохранён как источник истины.
- Подробности и приоритеты: `docs/TECHNICAL_AUDIT_2026-12-28.md`.


### Уточнение ревизии API — 2026-12-28
- Read-only настройки Render подтвердили API branch `feature/game-foundation`, autoDeploy on commit, Free plan, health check `/health`.
- Сравнение API deploy commit `e9d5d6f` с HEAD `2dc543a` показало, что после deploy менялись только документация и client-файлы; `server/**` не менялся. API deploy содержит актуальный backend-код, повторный deploy только ради синхронизации SHA не нужен.
- `/health` 200 подтверждён логами; `/ready` и end-to-end PostgreSQL flow всё ещё требуют проверки.


### Readiness / PostgreSQL — 2026-12-28
- Render API service settings: live, branch `feature/game-foundation`, autoDeploy on commit, Free, health check `/health`.
- App logs показывают GET `/health` 200. Request logs не содержат обращений к `/ready`, bootstrap или create district в доступном окне.
- Прямой запрос к API из среды проверки невозможен из-за отсутствия сетевого/DNS доступа; PostgreSQL readiness и create/restore остаются непроверенными.
- Никаких записей в БД и изменений сервисов не выполнялось.


## Актуальный статус PostgreSQL — 2026-12-28
- Пользователь подтвердил успешный ответ GET `/ready`: `{"status":"ready"}`.
- Следовательно, API readiness прошёл и подключение к PostgreSQL подтверждено (проверочный `SELECT 1`).
- Сохранение района и восстановление после повторного входа пока не подтверждены; следующий этап — тест create/restore внутри Telegram Mini App на тестовом аккаунте.
- До успешного теста не считать persistence end-to-end проверенным.


## Подтверждённый повторный вход — 2026-12-28
- Пользователь повторно открыл Mini App и получил экран «Твой район найден», название «Южный», сообщение «Сохранённые данные получены».
- Пользовательский сценарий восстановления существующего района прошёл успешно; вместо создания нового района приложение показало ранее созданный район.
- В сочетании с успешным `/ready` это подтверждает работающее подключение API к PostgreSQL и получение сохранённого района через клиент.
- Прямая проверка записей БД, конкурентных запросов и отказоустойчивости ещё не проводилась.
- Следующая задача: реализовать игровой двор по утверждённому `client/public/art/concept-main-screen.webp`; сначала изучить текущие компоненты/контракты, не менять заставку и не трогать `main`.


## 2026-12-28 — Первый экран игрового двора
- После успешного восстановления района добавлен экран главного двора в клиенте: используется утверждённый `client/public/art/concept-main-screen.webp` как основной визуальный концепт, название района подставляется из ответа API.
- Добавлены адаптивная верхняя панель, статус сохранения, приветствие района и нижняя навигация: Двор, Герой, Инвентарь, Квесты, Друзья, Чат, Рейтинг, Путь, Магазин.
- Навигационные разделы открывают панели-заглушки с честным статусом «будет открыт в следующем обновлении»; игровые характеристики, валюты и инвентарь не выдумываются.
- Изменены только `client/src/App.tsx`, `client/src/styles.css` и документация. Splash, Telegram auth, API, backend и Render настройки не менялись. Ветка `feature/game-foundation`; `main` не затрагивалась.
- Это первый интерфейсный каркас двора, а не законченная интерактивная сцена с отдельными зданиями; требуется проверить GitHub Actions и Telegram WebView на реальном устройстве.


## 2026-12-28 — Нижняя навигация временно скрыта по решению пользователя
- Удалена нижняя навигация и связанные с ней демонстрационные панели разделов из текущего экрана двора.
- Экран двора, утверждённый концепт-фон, название района и верхняя панель сохранены. Пользователь самостоятельно определит структуру меню позднее.
- Изменён только клиентский компонент и документация; splash, авторизация, API/backend, Render и `main` не затрагивались.


## 2026-12-28 — Подключён новый фон игрового двора
- Подтверждён файл пользователя `client/public/art/yard-background.webp` (1280×720, WebP); это чистая панорамная сцена двора без UI.
- Экран восстановления района в `client/src/App.tsx` теперь использует `/art/yard-background.webp` вместо демонстрационного `concept-main-screen.webp`.
- Сохранены оригинальный splash, верхняя панель, динамическое название района и отдельные слои интерфейса. Старый концепт сохранён без изменений как референс.
- Работа выполнена только в `feature/game-foundation`; `main`, PR и настройки Render не изменялись.
- Сцена пока является фоновым изображением; отдельные интерактивные здания/объекты ещё не реализованы.
