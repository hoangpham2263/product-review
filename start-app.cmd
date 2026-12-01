@echo off
cd /d "%~dp0"
rem Opens Product Review as a web app (the same way as start-app.command on macOS): the default browser opens the entry page (one tab, a sidebar with the open
rem sessions). The session (default without arguments, or "<session>" "<project>") starts without a window; the servers keep running when the tab is closed.
rem   start-app.cmd [session] [project]               web app on the fixed port, opened by this machine's IP (reachable in the internal network; login required, default password in readme.md)
rem   start-app.cmd --local [session] [project]       loopback only (127.0.0.1), not reachable from other computers
rem   start-app.cmd --lan [session] [project]         same as the default
rem   stop-app.cmd stops the web app.
set "NODE=node"
where node >nul 2>&1 || (if exist "%ProgramFiles%\nodejs\node.exe" (set "NODE=%ProgramFiles%\nodejs\node.exe") else set "NODE=")
if not defined NODE (
  echo Product Review needs Node.js. Starting the installer...
  powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0core\setup\setup-install.ps1"
  if exist "%ProgramFiles%\nodejs\node.exe" (set "NODE=%ProgramFiles%\nodejs\node.exe") else (echo Node.js is still missing. Open start-app.cmd again after installing it.& pause & exit /b 1)
)
"%NODE%" "%~dp0core\tabs\launch-web.mjs" %*
if errorlevel 1 pause
