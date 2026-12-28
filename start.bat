@echo off
setlocal
cd /d "%~dp0"

echo Starting Lucid Trade AI (Next.js 16)...
if not exist "node_modules" (
  echo Installing dependencies...
  call npm install
)

start "Lucid Trade AI Server" cmd /k "npm run dev"
timeout /t 4 /nobreak >nul
start "" "http://localhost:3000"
echo Opened http://localhost:3000
endlocal
