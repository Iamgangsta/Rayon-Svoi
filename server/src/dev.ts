// Локальный запуск (pnpm dev:server): явно объявляем режим разработки, затем стартуем как обычно.
// В проде используется dist/index.js — там NODE_ENV=production задаёт systemd (deploy/rayon-server.service).
process.env.NODE_ENV ||= 'development';
import './index';
