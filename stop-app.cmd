@echo off
rem Stops the Product Review web app: idle sessions without their own window, then the entry server. Nothing is stopped while a run is going.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0core\tabs\stop-web.ps1"
timeout /t 4 >nul
