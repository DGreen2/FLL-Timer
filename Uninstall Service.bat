@echo off
:: Removes the FLL Timer Windows service and its firewall rule.
net session >nul 2>&1
if %errorlevel% neq 0 (
    echo Requesting administrator rights...
    powershell -NoProfile -Command "Start-Process -FilePath '%~f0' -Verb RunAs"
    exit /b
)
cd /d "%~dp0"
node service\uninstall-service.cjs
netsh advfirewall firewall delete rule name="FLL Timer" >nul 2>&1
echo.
pause
