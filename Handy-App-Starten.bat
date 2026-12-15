@echo off
chcp 65001 >nul
title AlpenPfad Schweiz - Handy im Heim-WLAN
echo Starte AlpenPfad Schweiz fuer Handy und PC im eigenen WLAN ...
echo Nur in einem vertrauenswuerdigen Heimnetz verwenden.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0start-server.ps1" -Lan -OpenHandyPage
pause
