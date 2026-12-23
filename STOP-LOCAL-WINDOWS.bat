@echo off
cd /d "%~dp0"
echo Stopping local Postgres and Redis containers (database files are preserved)...
docker compose stop postgres redis
echo Done. Close the server and client terminal windows separately.
pause
