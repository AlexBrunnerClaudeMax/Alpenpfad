@echo off
chcp 65001 >nul
title AlpenPfad Schweiz 3D - Oeffentlicher HTTPS Handy-Download
echo Erzeuge oeffentlichen HTTPS-Download-Link fuer dein Smartphone...
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0start-online-download.ps1"
pause
