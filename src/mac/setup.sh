#!/bin/bash
# One-time install on macOS, run by start-app.command when Node.js or PowerShell is missing: Homebrew, Node.js, PowerShell 7, Codex CLI, ChatGPT sign-in,
# each only when missing, then the same readiness check as the app's Cấu hình.
cd "$(dirname "$0")/../.." || exit 1
export PATH="/opt/homebrew/bin:/usr/local/bin:$HOME/.dotnet/tools:$PATH"
step() { printf '\n== %s\n' "$1"; }

step "Homebrew"
if ! command -v brew >/dev/null; then
  read -r -p "Homebrew is not installed (used to install Node.js and PowerShell). Install now? (y/n) " answer
  [ "$answer" = "y" ] || { echo "Install Homebrew from https://brew.sh, then reopen start-app.command."; exit 1; }
  /bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)" || exit 1
  eval "$(/opt/homebrew/bin/brew shellenv 2>/dev/null || /usr/local/bin/brew shellenv)"
fi
brew --version | head -1

step "Node.js"
command -v node >/dev/null || brew install node || exit 1
echo "Node.js $(node --version)"

step "PowerShell 7"
command -v pwsh >/dev/null || brew install --cask powershell || exit 1
pwsh --version

step "Codex"
command -v codex >/dev/null || npm install -g @openai/codex || exit 1
codex --version

step "Log in to ChatGPT"
if codex login status 2>&1 | grep -qi "logged in"; then echo "Logged in."; else codex login; fi

step "Check"
pwsh -NoProfile -File core/setup/setup-check.ps1
echo
