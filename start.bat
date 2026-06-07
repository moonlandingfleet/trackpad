@echo off
setlocal enabledelayedexpansion

:: NVIDIA Riva API key for Whisper ASR
set "NVIDIA_API_KEY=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"

echo Starting USB Trackpad Server...

:: 1. Force kill anything on port 3333
for /f "tokens=5" %%a in ('netstat -aon ^| findstr :3333') do (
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
        echo Please make sure USB debugging is enabled and run: adb reverse tcp:3333 tcp:3333
        goto LAUNCH
    )
)

echo [INFO] Using ADB at: !ADB!
echo [INFO] Attempting to reverse port 3333...

set "ADB_REVERSED=0"
for /L %%i in (1,1,3) do (
    if !ADB_REVERSED! EQU 0 (
        "!ADB!" reverse tcp:3333 tcp:3333
        if !ERRORLEVEL! EQU 0 (
            echo [SUCCESS] ADB reverse successful.
            set "ADB_REVERSED=1"
        ) else (
            echo [RETRY %%i/3] ADB reverse failed. Waiting 3 seconds...
            timeout /t 3 /nobreak >nul
        )
    )
)
if !ADB_REVERSED! EQU 0 (
    echo [ERROR] ADB reverse failed after 3 attempts. Is your tablet connected via USB?
    echo [INFO] The server will keep running. Connect the tablet and re-run start.bat, or manually run: !ADB! reverse tcp:3333 tcp:3333
)

:LAUNCH
echo.
echo Launching Node.js server...
node server.js
pause
