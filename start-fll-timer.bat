@echo off
setlocal
cd /d "%~dp0"
title FLL Timer - Local Server

rem Port the timer runs on (80 used by FTC Live, 8080 used by FireStick display controller, 3000 used by the signal light program)
set PORT=4000

where node >nul 2>nul
if errorlevel 1 (
  echo Node.js is not installed. Install the LTS version from https://nodejs.org ^(needs internet once^).
  pause
  exit /b 1
)

if not exist node_modules (
  echo First run: installing dependencies ^(needs internet this one time^)...
  call npm install
  if errorlevel 1 (
    echo npm install failed. Connect to the internet and try again.
    pause
    exit /b 1
  )
)

rem Allow incoming connections on the port (only works if run as Administrator; harmless if not)
netsh advfirewall firewall show rule name="FLL Timer %PORT%" >nul 2>nul
if errorlevel 1 (
  netsh advfirewall firewall add rule name="FLL Timer %PORT%" dir=in action=allow protocol=TCP localport=%PORT% >nul 2>nul
  if errorlevel 1 echo NOTE: Could not add firewall rule. If other devices can't connect, right-click this file and "Run as administrator" once.
)

echo.
echo ==============================================
echo  FLL Timer - open one of these on ANY device
echo  on the same network ^(Wi-Fi/router^):
echo ==============================================
for /f "tokens=2 delims=:" %%a in ('ipconfig ^| findstr /c:"IPv4"') do (
  for /f "tokens=* delims= " %%b in ("%%a") do echo    http://%%b:%PORT%
)
echo    http://localhost:%PORT%   ^(this computer^)
echo.
echo Leave this window open. Close it to stop the timer server.
echo.

node server.js
pause
