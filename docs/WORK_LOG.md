# Рабочий журнал — РАЙОН: СВОИ

## 2026-12-28 — исправление адреса API в клиенте

### Изменения в `feature/game-foundation`
- `client/src/App.tsx`: добавлен `VITE_API_BASE_URL`; оба запроса (`GET /api/player/bootstrap` и `POST /api/districts`) направляются на отдельный backend origin, а не на origin статического сайта.
- `client/src/vite-env.d.ts`: добавлена типизация переменной Vite, чтобы TypeScript видел `import.meta.env`.
- `client/.env.example`: зафиксирован адрес API для сборки клиента.
- `client/README.md`: описана настройка build-time переменной и требование CORS. Указано, что `VITE_*` публичны и секреты туда помещать нельзя.

### Проверки
- Первый запуск Client build (run #4, commit `ba08f25ccae6ebf0c1a9779ebfc99aa6aa380223`) выявил отсутствие типизации `ImportMeta.env`. Ошибка исправлена добавлением `client/src/vite-env.d.ts`.
- Повторная GitHub Actions сборка Client build run #5 для commit `d9d102dcce93edb274381c9f83f2b95bd008fa96` завершилась успешно.
- Это подтверждает TypeScript/Vite production build, но не проверяет живой запрос из Telegram и сохранение данных в БД.

### Что остаётся
- CORS на живом API: переменная `CORS_ORIGINS` должна содержать точный origin опубликованного клиента `https://rayon-svoi-client-qo50.onrender.com`.
- `VITE_API_BASE_URL` должно быть задано в окружении сборки Render Static Site и клиент пересобран.
- Клиентский Static Site сейчас отслеживает `main`; изменения из этой ветки не попадут в production до отдельного согласованного merge/релиза.
- Полный сценарий внутри Telegram (создание района и повторное восстановление) пока не проверен.

### Следующий порядок
1. После отдельного разрешения пользователя объединить рабочую ветку в `main`.
2. Настроить `VITE_API_BASE_URL` на Static Site и `CORS_ORIGINS` на API, затем пересобрать оба сервиса.
3. Проверить создание района и повторный вход в Telegram.

`main` и настройки Render в этом этапе не изменялись. Секреты в Git не добавлялись.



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


## 2026-12-28 — Повторный CI и проверка backend onboarding
- Проверены jobs GitHub Actions для PR #20 head `f474383e5bc66d2948379f386c04f7548ea4d3e6`: client run `52336411619` — success; server run `52336411779` — success.
- Изучены `server/app/main.py`, `server/app/auth/telegram.py`, `server/app/db.py`, `server/schema.sql` и текущие тесты.
- Обнаружено, что `require_pool` не мог вернуть предусмотренный 503, потому что `get_pool` выбрасывал RuntimeError раньше проверки на None.
- Исправлена проверка пула в `require_pool`; добавлен тест на отсутствие БД-пула.
- Коммиты исправления: `3f34493fc7c1fe2ffde8d433ac98b48e793d925f` и `b4654205b5ab1ff633f31727f7f59d0d0aa0bb68`.
- Новые коммиты автоматически запускают CI; не считать их проверенными до получения итоговых job conclusions.
- Ограничение: create/restore через реальный Telegram initData и PostgreSQL не выполнялся; нельзя подменять Telegram подпись или проверять на production-данных.


## 2026-12-28 — Техническая ревизия
- Проверены HEAD, дерево проекта, текущие workflow GitHub Actions, PR #20 и последние deploys трёх Render-сервисов.
- Client build и Server checks на HEAD `2dc543a842eaf4db81d2de223ca6890a99e18387` завершились success.
- Подтверждены live deploys: клиент заставки `dccecb8`, API `e9d5d6f`, Telegram bot `c3334e1`.
- API application logs показывают успешные GET /health (200). /ready и полный create/restore flow в этой проверке не подтверждены.
- Выявлено важное расхождение: Render API deploy отстаёт от HEAD рабочей ветки. Не выполнять deploy автоматически, пока не проверены service settings/ветка и влияние на текущий сервис.
- Код клиента не отслеживает возврат из landscape в portrait после начала игры.
- Полноценная игровая сцена двора пока не реализована.
- Добавлен отдельный отчёт `docs/TECHNICAL_AUDIT_2026-12-28.md`; актуальный блок добавлен в `PROJECT_STATUS.md`.
- `main`, PR #19/#20 и настройки Render не изменялись. Секреты не запрашивались и не публиковались.
- Следующий шаг: read-only проверка Render API configuration + /ready, затем безопасные integration tests create/restore.


## 2026-12-28 — Уточнение API deploy после сравнения Git
- Read-only Render settings: API на `feature/game-foundation`, autoDeploy при коммите, Free, health check `/health`; Static Site на `feature/game-foundation`; bot на `feature/telegram-bot-start`.
- Git compare `e9d5d6f...2dc543a` показал, что после API deploy backend-файлы не менялись, изменения были только в документации и client. API не требует redeploy только ради совпадения SHA с общим HEAD.
- Осталось проверить /ready и реальный create/restore flow.


## 2026-12-28 — Readiness и логи API
- Проверены настройки API в Render: live, Free, правильная feature-ветка, автодеплой включён, health check `/health`.
- Проверены Render app/request logs: /health 200; в доступном периоде не найдено запросов /ready, /api/player/bootstrap и POST /api/districts.
- Попытка прямой проверки /ready не удалась из-за ограничений сетевого доступа инструментария (DNS недоступен). Не интерпретировать это как отказ сервера.
- PostgreSQL connection и persistence остаются непроверенными; не делались POST-запросы, изменения БД или сервисов.


## 2026-12-28 — Пользователь подтвердил PostgreSQL readiness
- Пользователь открыл `https://rayon-svoi-api.onrender.com/ready` и сообщил ответ `{"status":"ready"}`.
- Это подтверждает, что живой API получил успешный ответ readiness; по контракту endpoint проверяет доступность пула PostgreSQL и выполняет `SELECT 1`.
- Подключение API к PostgreSQL подтверждено. Это НЕ подтверждает запись района, транзакцию создания, уникальность при конкурентных запросах или восстановление района при повторном входе.
- Следующий этап: end-to-end проверка в Telegram Mini App на собственном тестовом аккаунте: bootstrap → создать тестовый район → закрыть/повторно открыть Mini App → убедиться, что bootstrap возвращает тот же район. Не использовать поддельный initData и не менять production-данные без необходимости.
- Никакие POST-запросы и записи в БД со стороны ассистента не выполнялись; пользовательский тест create/restore ещё ожидается.


## 2026-12-28 — Пользователь подтвердил повторное восстановление района
- Пользователь повторно открыл Telegram Mini App и увидел экран: «РАЙОН: СВОИ / СНОВА ДОМА / Твой район найден / Южный / Сохранённые данные получены. Следующий этап — подключение игрового двора».
- Это подтверждает успешный пользовательский сценарий повторного входа: клиент получил существующий район «Южный» и показал экран восстановления вместо формы создания нового района.
- Вместе с ранее подтверждённым `GET /ready` (`{"status":"ready"}`, readiness и `SELECT 1`) это даёт подтверждение подключения API к PostgreSQL и восстановления района через приложение.
- Ограничение: не проверялись непосредственно строки/состояние БД, повторные/конкурентные POST, перезапуск API/БД и устойчивость при сбоях. Не заявлять полную нагрузочную или отказоустойчивую проверку.
- Следующий этап: подключение игрового двора строго по утверждённому `concept-main-screen.webp`, сохраняя его композицию и адаптивность под мобильные landscape-экраны. До реализации сначала проверить текущий frontend-код и фактический контракт bootstrap; не менять splash и не копировать демонстрационные игровые значения из концепта.


## 2026-12-28 — Первый экран игрового двора
- После успешного восстановления района добавлен экран главного двора в клиенте: используется утверждённый `client/public/art/concept-main-screen.webp` как основной визуальный концепт, название района подставляется из ответа API.
- Добавлены адаптивная верхняя панель, статус сохранения, приветствие района и нижняя навигация: Двор, Герой, Инвентарь, Квесты, Друзья, Чат, Рейтинг, Путь, Магазин.
- Навигационные разделы открывают панели-заглушки с честным статусом «будет открыт в следующем обновлении»; игровые характеристики, валюты и инвентарь не выдумываются.
- Изменены только `client/src/App.tsx`, `client/src/styles.css` и документация. Splash, Telegram auth, API, backend и Render настройки не менялись. Ветка `feature/game-foundation`; `main` не затрагивалась.
- Это первый интерфейсный каркас двора, а не законченная интерактивная сцена с отдельными зданиями; требуется проверить GitHub Actions и Telegram WebView на реальном устройстве.
