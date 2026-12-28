# РАЙОН: СВОИ — API

FastAPI backend for Telegram Mini App onboarding.

## Local setup

1. Create a PostgreSQL database.
2. Copy `.env.example` to `.env` and set `BOT_TOKEN` and `DATABASE_URL`.
3. Apply the schema: `psql "$DATABASE_URL" -f server/schema.sql`.
4. Install dependencies: `python -m pip install -r server/requirements.txt`.
5. Run from the `server` directory: `uvicorn app.main:app --host 0.0.0.0 --port 8000`.

## API

- `GET /health`: process health.
- `GET /ready`: checks PostgreSQL connectivity.
- `GET /api/player/bootstrap`: validates Telegram initData, upserts the player and returns `{ "district": null | { "id": "...", "name": "..." } }`.
- `POST /api/districts`: validates Telegram initData and creates one district per player. Body: `{ "name": "..." }`.

Authentication is exclusively based on the raw `Telegram.WebApp.initData` sent in `X-Telegram-Init-Data`. The server validates Telegram's HMAC-SHA256 signature and rejects data older than the configured maximum age (default 24 hours). Never accept a user ID from the client as identity.

## Tests

From `server/`: `pytest -q`.

## Deployment notes

Set `BOT_TOKEN` and `DATABASE_URL` as secret environment variables in the hosting provider. Apply `schema.sql` to the production database before enabling traffic. Do not expose `.env` or commit real secrets.
