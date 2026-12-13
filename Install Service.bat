@echo off
:: Installs the FLL Timer as a Windows service (auto-starts at boot, runs hidden).
net session >nul 2>&1
if %errorlevel% neq 0 (
    echo Requesting administrator rights...
    powershell -NoProfile -Command "Start-Process -FilePath '%~f0' -Verb RunAs"
    exit /b
)
cd /d "%~dp0"

:: Port the timer runs on (80 used by FTC Live, 8080 used by FireStick display controller, 3000 used by the signal light program)
set PORT=4000

if not exist node_modules\node-windows (
    echo Installing dependencies ^(needs internet this one time^)...
    call npm install
    :: If package.json is an older copy without node-windows, add it explicitly
    if not exist node_modules\node-windows call npm install node-windows@^^1.0.0-beta.8
)
if not exist node_modules\node-windows (
    echo.
    echo ERROR: node-windows could not be installed. Check the internet connection and try again.
    pause
    exit /b 1
)
echo Opening port %PORT% in Windows Firewall...
netsh advfirewall firewall delete rule name="FLL Timer" >nul 2>&1
netsh advfirewall firewall add rule name="FLL Timer" dir=in action=allow protocol=TCP localport=%PORT%
node service\install-service.cjs
echo.
echo Open one of these on any device on the network:
for /f "tokens=2 delims=:" %%a in ('ipconfig ^| findstr /c:"IPv4"') do (
  for /f "tokens=* delims= " %%b in ("%%a") do echo    http://%%b:%PORT%
)
echo.
pause
