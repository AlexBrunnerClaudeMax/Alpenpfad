@echo off
chcp 65001 >nul
echo Starte AlpenPfad Schweiz auf http://localhost:8080 (nur dieser PC) ...
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0start-server.ps1"
pause
