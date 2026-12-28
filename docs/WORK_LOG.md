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
