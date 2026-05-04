@echo off
setlocal enabledelayedexpansion
echo Starting USB Trackpad Server...

:: 1. Force kill anything on port 3000
for /f "tokens=5" %%a in ('netstat -aon ^| findstr :3000') do (
    taskkill /F /PID %%a >nul 2>&1
)

:: 2. Resolve ADB path
set "ADB=adb"
where adb >nul 2>&1
if %ERRORLEVEL% NEQ 0 (
    if exist "%LOCALAPPDATA%\Android\Sdk\platform-tools\adb.exe" (
        set "ADB=%LOCALAPPDATA%\Android\Sdk\platform-tools\adb.exe"
    ) else (
        echo [WARNING] ADB not found in PATH or standard Android SDK location.
        echo Please make sure USB debugging is enabled and run: adb reverse tcp:3000 tcp:3000
        goto LAUNCH
    )
)

echo [INFO] Using ADB at: !ADB!
echo [INFO] Attempting to reverse port 3000...
"!ADB!" reverse tcp:3000 tcp:3000
if %ERRORLEVEL% NEQ 0 (
    echo [ERROR] ADB reverse failed. Is your tablet connected via USB?
) else (
    echo [SUCCESS] ADB reverse successful.
)

:LAUNCH
echo.
echo Launching Node.js server...
node server.js
pause
