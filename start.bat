@echo off
chcp 65001 >nul
setlocal EnableExtensions
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo Node.js не найден. Установите Node.js 20+ с https://nodejs.org и повторите запуск.
  pause
  exit /b 1
)

for /f "tokens=1 delims=." %%v in ('node -p "process.versions.node"') do set "NODE_MAJOR=%%v"
if not defined NODE_MAJOR set "NODE_MAJOR=0"
if %NODE_MAJOR% LSS 20 (
  echo Нужен Node.js 20 или новее. Сейчас установлена версия:
  node --version
  pause
  exit /b 1
)

where npm >nul 2>nul
if errorlevel 1 (
  echo npm не найден. Переустановите Node.js вместе с npm.
  pause
  exit /b 1
)

if not exist "node_modules\ws\package.json" (
  echo Устанавливаю зависимости...
  if exist "package-lock.json" (
    call npm ci --no-fund --no-audit
  ) else (
    call npm install --no-fund --no-audit
  )
  if errorlevel 1 (
    echo Не удалось установить зависимости. Проверьте подключение к интернету.
    pause
    exit /b 1
  )
)

set "PORT=3000"
powershell -NoProfile -ExecutionPolicy Bypass -Command "try { $r = Invoke-WebRequest -UseBasicParsing -TimeoutSec 2 'http://127.0.0.1:%PORT%/api/boards'; if ($r.StatusCode -eq 200 -and $r.Content -match 'boards') { exit 0 } } catch {}; exit 1"
if not errorlevel 1 (
  echo Доска уже запущена - открываю браузер.
  start "" "http://localhost:%PORT%"
  exit /b 0
)

for /L %%P in (3000,1,3010) do (
  call :isPortFree %%P
  if not errorlevel 1 (
    set "PORT=%%P"
    goto :startServer
  )
)

echo Порты 3000-3010 заняты. Закройте лишние программы или запустите вручную:
echo   set PORT=4000 ^&^& npm start
pause
exit /b 1

:startServer
echo Запускаю сервер доски на порту %PORT%...
start "Онлайн-доска - сервер" cmd /k "chcp 65001 >nul && cd /d ""%~dp0"" && set PORT=%PORT%&& npm start"
ping -n 3 127.0.0.1 >nul
start "" "http://localhost:%PORT%"
exit /b 0

:isPortFree
netstat -ano | findstr /R /C:":%~1 .*LISTENING" >nul
if errorlevel 1 exit /b 0
exit /b 1
