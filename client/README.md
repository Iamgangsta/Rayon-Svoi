# Rayon-Svoi client

React 18 + TypeScript + Vite client.

## Environment

Set `VITE_API_BASE_URL` to the public origin of the FastAPI service, without a trailing slash. The client uses it for `/api/player/bootstrap` and `/api/districts`.

For the current Render API service:

```env
VITE_API_BASE_URL=https://rayon-svoi-api.onrender.com
```

Vite embeds `VITE_*` values at build time. Configure this variable in the Static Site build environment and redeploy after changing it. The API must allow the deployed client origin through its `CORS_ORIGINS` environment variable.

Never put secrets or `BOT_TOKEN` in client environment variables: all `VITE_*` values are public in the built application.

## Build

From the repository root:

```bash
pnpm install --frozen-lockfile
pnpm --filter @rayon/client build
```
