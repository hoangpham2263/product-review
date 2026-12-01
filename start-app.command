#!/bin/bash
# Opens Product Review on macOS as a web app, the same way as start-app.cmd on Windows (core/tabs/launch-web.mjs):
#   start-app.command [session] [project]            web app on the fixed port, opened by this machine's IP (login required)
#   start-app.command --local [session] [project]    loopback only
#   start-app.command --lan [session] [project]      same as the default
cd "$(dirname "$0")" || exit 1
export PATH="/opt/homebrew/bin:/usr/local/bin:$HOME/.dotnet/tools:$PATH"
if ! command -v node >/dev/null || ! command -v pwsh >/dev/null; then bash src/mac/setup.sh || { read -r -p "Install did not finish. Press Enter to close."; exit 1; }; fi
node core/tabs/launch-web.mjs "$@" || { read -r -p "Could not open Product Review. Press Enter to close."; exit 1; }
# The servers keep running on their own (started detached); close this Terminal window once the script has ended.
# nohup: Terminal hangs up this session's processes when the script exits, before the close would run.
nohup /bin/bash -c 'sleep 1; osascript -e "tell application \"Terminal\" to close (every window whose name contains \"start-app.command\")"' >/dev/null 2>&1 &
exit 0
