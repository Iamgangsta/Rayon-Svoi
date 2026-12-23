@echo off
setlocal
cd /d "%~dp0"
title RAYON SVOI - Local setup

echo =============================================
echo   RAYON: SVOI - FIRST LOCAL START (Windows)
echo =============================================

where node >nul 2>nul
if errorlevel 1 (
  echo ERROR: Node.js 20 or newer is required.
  echo Install the LTS version from https://nodejs.org/ and run this file again.
  pause
  exit /b 1
)

where docker >nul 2>nul
if errorlevel 1 (
  echo ERROR: Docker Desktop is required for PostgreSQL and Redis.
  echo Install Docker Desktop from https://www.docker.com/products/docker-desktop/,
  echo start it, then run this file again.
  pause
  exit /b 1
)

where pnpm >nul 2>nul
if errorlevel 1 (
  echo Enabling Corepack and pnpm...
  call corepack enable
  if errorlevel 1 (
    echo Could not enable Corepack. Open CMD as Administrator and run: corepack enable
    pause
    exit /b 1
  )
  call corepack prepare pnpm@10.28.0 --activate
  if errorlevel 1 (
    echo Could not activate pnpm. Check internet access and try: corepack prepare pnpm@10.28.0 --activate
    pause
    exit /b 1
  )
)

if not exist .env copy .env.example .env

echo Starting local database services...
call docker compose up -d postgres redis
if errorlevel 1 (
  echo Docker Compose failed. Make sure Docker Desktop is running.
  pause
  exit /b 1
)

echo Installing project packages (first run may take several minutes)...
call pnpm install
if errorlevel 1 (
  echo Dependency installation failed. Check internet access and the error above.
  pause
  exit /b 1
)

echo Opening game server and client in separate windows...
start "Rayon Svoi SERVER" cmd /k "cd /d "%~dp0" ^&^& pnpm dev:server"
start "Rayon Svoi CLIENT" cmd /k "cd /d "%~dp0" ^&^& pnpm dev:client"

echo.
echo Wait for both windows to finish starting, then open:
echo   http://localhost:5173
 echo.
echo Local test login is enabled by DEV_AUTH=true in .env.example.
echo This setup is for testing on this PC only, not public hosting.
pause
