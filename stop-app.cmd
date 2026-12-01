@echo off
rem Stops the Product Review web app: idle sessions, then the entry server. Nothing is stopped while a run is going.
set "NODE=node"
where node >nul 2>&1 || (if exist "%ProgramFiles%\nodejs\node.exe" (set "NODE=%ProgramFiles%\nodejs\node.exe"))
"%NODE%" "%~dp0core\tabs\stop-web.mjs"
timeout /t 4 >nul
