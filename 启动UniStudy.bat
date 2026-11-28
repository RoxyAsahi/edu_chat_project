@echo off
setlocal
cd /d "%~dp0"
set "ELECTRON_RUN_AS_NODE="
if not defined UNISTUDY_DSH_ROOT (
  if exist "C:\VCP\vchat-develop\deepseek-harness" (
    set "UNISTUDY_DSH_ROOT=C:\VCP\vchat-develop\deepseek-harness"
  )
)
if not exist "src\preloads\runtime\lite.bundle.js" (
  echo [UniStudy] Building preload bundles...
  call node scripts\build-preloads.js
  if errorlevel 1 (
    echo [UniStudy] Failed to build preload bundles.
    pause
    exit /b 1
  )
)
set "ELECTRON_EXE=%~dp0node_modules\electron\dist\electron.exe"
if not exist "%ELECTRON_EXE%" (
  echo [UniStudy] Electron binary not found: %ELECTRON_EXE%
  echo [UniStudy] Falling back to start.bat ...
  call "%~dp0start.bat"
  exit /b %ERRORLEVEL%
)
echo [UniStudy] Starting UniStudy 2.0 (DeepSeek Harness)...
start "UniStudy 2.0" /D "%~dp0." "%ELECTRON_EXE%" .
if errorlevel 1 (
  echo [UniStudy] Failed to launch Electron.
  pause
  exit /b 1
)
exit /b 0