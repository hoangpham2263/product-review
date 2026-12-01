#!/bin/bash
# Stops the Product Review web app: idle sessions, then the entry server. Nothing is stopped while a run is going.
cd "$(dirname "$0")" || exit 1
export PATH="/opt/homebrew/bin:/usr/local/bin:$HOME/.dotnet/tools:$PATH"
node core/tabs/stop-web.mjs
sleep 4
