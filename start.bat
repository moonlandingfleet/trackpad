@echo off
setlocal enabledelayedexpansion

:: NVIDIA Riva API key for Whisper ASR
set "NVIDIA_API_KEY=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"

:: Z.AI API key for text refinement — kept out of the repo.
:: Put `set "ZAI_API_KEY=..."` in local-secrets.bat (gitignored).
if exist "%~dp0local-secrets.bat" call "%~dp0local-secrets.bat"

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
echo [INFO] Attempting to reverse port 3333 (max 15s per attempt)...

set "ADB_REVERSED=0"
set /a ATTEMPT=0
set "SEQ_START=%time%"
:ADB_TRY
set /a ATTEMPT+=1
if !ATTEMPT! GTR 3 goto ADB_DONE
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0adb-reverse.ps1" -AdbPath "!ADB!" -TimeoutSec 15
if !ERRORLEVEL! EQU 0 (
    echo [SUCCESS] ADB reverse successful. Elapsed: !SEQ_START! to %time%
    set "ADB_REVERSED=1"
    goto ADB_DONE
)
echo [RETRY !ATTEMPT!/3] adb reverse failed or timed out, exit !ERRORLEVEL!. Waiting 3 seconds...
ping -n 4 127.0.0.1 >nul 2>&1
goto ADB_TRY

:ADB_DONE
if !ADB_REVERSED! EQU 0 (
    echo [ERROR] ADB reverse failed after 3 attempts. Is your tablet connected via USB?
    echo [INFO] Common cause: adb reports the device as "unauthorized".
    echo        Check the tablet screen for the "Allow USB debugging?" dialog and tap Allow.
    echo        If no dialog appears: Developer options - Revoke USB debugging authorizations,
    echo        then unplug and replug the USB cable.
    echo [INFO] The server will keep running. Re-run start.bat after fixing, or manually run:
    echo        "!ADB!" reverse tcp:3333 tcp:3333
)

:LAUNCH
echo.
echo Launching Node.js server...
node server.js
pause