# РАЙОН: СВОИ — Telegram bot

This service handles the Telegram entry point for the game.

## Included

- Responds to `/start` with the approved welcome message.
- Shows the `🏙 ИГРАТЬ` button.
- Opens the Telegram Mini App when `MINI_APP_URL` is configured.
- Sets Telegram's menu button to `🏙 ИГРАТЬ` when the Mini App URL is configured.
- Provides `/help`.
- Uses Telegram long polling; no public HTTP port is required.

## Environment variables

| Variable | Required | Description |
| --- | --- | --- |
| `BOT_TOKEN` | Yes | Token from @BotFather. Never commit the real token. |
| `MINI_APP_URL` | No during initial setup | Public HTTPS URL of the deployed Mini App. |

Copy `.env.example` to `.env` for local development and fill in the values.

## Run locally

Requires Node.js 20 or newer.

```bash
cd bot
npm install
npm run check
BOT_TOKEN="your-token" npm start
```

On Windows PowerShell, set the environment variable before running `npm start`.

## Deploy on Render

Create a **Web Service** connected to this repository:

- Branch: `main` only after this feature branch has been reviewed and merged.
- Root Directory: `bot`
- Build Command: `npm install`
- Start Command: `npm start`
- Health Check Path: `/health`

Add `BOT_TOKEN` in the Render environment settings. Add `MINI_APP_URL` after the frontend has a public HTTPS address.

Do not deploy this worker until the feature branch has been reviewed and merged. Do not put the bot token in GitHub files, commit messages, or chat messages.
