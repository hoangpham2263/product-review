@echo off
cd /d "%~dp0"
rem Opens Product Review as a web app: the default browser opens the entry page (one tab, a sidebar with the open sessions). The session
rem (default without arguments, or "<session>" "<project>") starts without a window; the server keeps running when the tab is closed.
rem   start-app.cmd [session] [project]               web app on the fixed port, opened by this machine's IP (reachable in the internal network; login required, default password in readme.md)
rem   start-app.cmd --local [session] [project]       loopback only (127.0.0.1), not reachable from other computers
rem   start-app.cmd --lan [session] [project]         same as the default
rem   start-app.cmd --window [session] [project]      the old separate window of one session (core/launch.ps1)
rem   start-app.cmd --classic [session] [project]     the old window with tabs (core/tabs/launch-tabs.ps1)
rem   stop-app.cmd stops the web app.
if /i "%~1"=="--window" (
  powershell -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "%~dp0core\launch.ps1" -Session "%~2" -Project "%~3"
  goto :eof
)
if /i "%~1"=="--classic" (
  powershell -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "%~dp0core\tabs\launch-tabs.ps1" -StartSession -Session "%~2" -Project "%~3"
  goto :eof
)
if /i "%~1"=="--local" (
  powershell -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "%~dp0core\tabs\launch-web.ps1" -Local -Session "%~2" -Project "%~3"
  goto :eof
)
if /i "%~1"=="--lan" (
  powershell -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "%~dp0core\tabs\launch-web.ps1" -Lan -Session "%~2" -Project "%~3"
  goto :eof
)
powershell -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "%~dp0core\tabs\launch-web.ps1" -Session "%~1" -Project "%~2"
