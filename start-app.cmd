@echo off
cd /d "%~dp0"
rem Opens Product Review: ONE window with a tab per open session (core/tabs). The session (default without arguments, or "<session>" "<project>")
rem starts without a window of its own; its tab is selected. Opening again only brings the window forward; never a second server.
rem start-app.cmd --window [session] [project] opens the old separate window of one session (core/launch.ps1), exactly as before.
if /i "%~1"=="--window" (
  powershell -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "%~dp0core\launch.ps1" -Session "%~2" -Project "%~3"
  goto :eof
)
powershell -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "%~dp0core\tabs\launch-tabs.ps1" -StartSession -Session "%~1" -Project "%~2"
