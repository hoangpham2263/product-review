@echo off
cd /d "%~dp0"
rem One window with a tab per open session (core/tabs). The per-session windows of start-app.cmd keep working as before.
powershell -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "%~dp0core\tabs\launch-tabs.ps1"
