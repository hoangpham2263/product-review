# Cấu hình, shared by every tool: read-only readiness, sign-in and live quota checks; no AI turns are created.
param([switch]$AsJson)
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
$checks = New-Object Collections.Generic.List[object]
$checks.Add([pscustomobject]@{
    Ok = $PSVersionTable.PSVersion.Major -ge 5
    Message = $(if ($PSVersionTable.PSVersion.Major -ge 5) { 'System: ready.' } else { 'The system is not supported.' })
    Action = 'Use Windows 10/11 and install following setup.txt.'
})
$engine = Get-Command codex -ErrorAction SilentlyContinue
$checks.Add([pscustomobject]@{
    Ok = [bool]$engine
    Message = $(if ($engine) { 'Processing tool: installed.' } else { 'The processing tool is not installed.' })
    Action = 'Click Settings, then Install.'
})
$loggedIn = $false
$apiKey = $false
if ($engine) {
    try {
        $auth = & {
            # The CLI writes successful status to stderr on Windows PowerShell 5.1.
            $ErrorActionPreference = 'Continue'
            $text = & codex login status 2>&1 | Out-String
            [pscustomobject]@{ ExitCode = $LASTEXITCODE; Text = $text.Trim() }
        }
        $status = $auth.Text
        $loggedIn = $auth.ExitCode -eq 0 -and $status -match '(?i)logged in'
        $apiKey = $loggedIn -and $status -match '(?i)api key'
    } catch { $loggedIn = $false }
}
# The ChatGPT account Codex signed in with: the email in its sign-in token (auth.json), never the token itself.
# Read even when the sign-in has run out, so the page can say whose session expired.
$codexAccount = ''
$codexHome = if ($env:CODEX_HOME) { $env:CODEX_HOME } else { Join-Path $HOME '.codex' }
$codexAuthFile = Test-Path -LiteralPath (Join-Path $codexHome 'auth.json')
if ($codexAuthFile -and -not $apiKey) {
    try {
        $part = ((Get-Content -LiteralPath (Join-Path $codexHome 'auth.json') -Raw | ConvertFrom-Json).tokens.id_token -split '\.')[1].Replace('-', '+').Replace('_', '/')
        $part += '=' * ((4 - $part.Length % 4) % 4)
        $codexAccount = [string]([Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($part)) | ConvertFrom-Json).email
    } catch { $codexAccount = '' }
}
$checks.Add([pscustomobject]@{
    Ok = $loggedIn
    Message = $(if ($apiKey) { 'Account: API configured, billed separately.' } elseif ($loggedIn) { 'ChatGPT: logged in.' } else { 'ChatGPT: not logged in or the login session has expired.' })
    Action = 'Click Log in, then enter the code shown on the ChatGPT login page in Chrome.'
})
. (Join-Path $PSScriptRoot 'quota.ps1')
$quotaAvailable = $false
$codexExpired = $false
$quotaMessages = @()
if ($loggedIn) {
    if ($apiKey) {
        $quotaMessages = @('Quota: API accounts are billed separately; the app does not show the API balance.')
    } else {
        $quota = Get-ChatGptQuota $engine.Source
        $quotaAvailable = $quota.Available
        $quotaMessages = @($quota.Messages)
    }
    # Signed in on paper but the server refuses the sign-in: it has expired, and the tools cannot use Codex.
    $codexExpired = [bool]$quota.Expired
    foreach ($message in $quotaMessages) {
        $checks.Add([pscustomobject]@{ Ok = -not $codexExpired; Message = $message; Action = $(if ($codexExpired) { 'Click Settings, then Log in again.' } else { '' }) })
    }
}
$ready = @($checks | Where-Object { -not $_.Ok }).Count -eq 0
# The Cấu hình window shows these in order (Node.js first); each step only matters once the one before it is done.
# State: ok, fail, warn (works but unconfirmed) or wait (blocked by an earlier step). Action names the fix button.
$node = Get-Command node -ErrorAction SilentlyContinue
. (Join-Path $PSScriptRoot 'config.ps1')
# The main window shows what is left; here only when it resets, to keep the step short.
$quotaText = if ($quotaAvailable -and $quota.Resets) { "Resets: $($quota.Resets)" } else { (@($quotaMessages) -join ' ').Trim() }
# Antigravity CLI (agy, Google sign-in): Viết review: Antigravity CLI. agy models answers only when signed in.
$agy = Get-Command agy -ErrorAction SilentlyContinue | Select-Object -First 1 -ExpandProperty Source
if (-not $agy) { $agy = @((Join-Path $HOME '.local/bin/agy'), (Join-Path $HOME '.local/bin/agy.exe')) + @(if ($env:LOCALAPPDATA) { Join-Path $env:LOCALAPPDATA 'agy/bin/agy.exe' }) | Where-Object { Test-Path -LiteralPath $_ } | Select-Object -First 1 }
$agyState = 'warn'; $agyDetail = 'Not installed (optional). Install Antigravity to choose Review writing: Antigravity CLI.'; $agyAccount = ''
if ($agy) {
    $agyOk = $false
    # Its own sign-in: its log names the account ("authenticated successfully as …").
    $agyLog = [IO.Path]::GetTempFileName()
    try {
        # -WindowStyle exists only on Windows.
        $hidden = @{}; if ($env:OS -eq 'Windows_NT') { $hidden.WindowStyle = 'Hidden' }
        $p = Start-Process -FilePath $agy -ArgumentList @('--log-file', "`"$agyLog`"", 'models') -PassThru @hidden -RedirectStandardOutput ([IO.Path]::GetTempFileName()) -RedirectStandardError ([IO.Path]::GetTempFileName())
        if ($p.WaitForExit(20000)) { $agyOk = $p.ExitCode -eq 0 } else { $p.Kill() }
        if ((Get-Content -LiteralPath $agyLog -Raw -ErrorAction SilentlyContinue) -match 'authenticated successfully as (\S+@\S+)') { $agyAccount = $Matches[1] }
    } catch { $agyOk = $false }
    Remove-Item -LiteralPath $agyLog -Force -ErrorAction SilentlyContinue
    if ($agyOk -or $agyAccount) { $agyState = 'ok'; $agyDetail = 'Logged in (Antigravity''s own account, not tied to Chrome).' }
    else { $agyState = 'fail'; $agyDetail = 'Not logged in. Open Antigravity (or run agy in Terminal), then log in to Google.' }
}
# Claude Code CLI (claude): Viết review: Claude. Optional; only needed when Claude is chosen. Found like agent mode does:
# PR_CLAUDE_CLI, else the first claude on PATH (or ~/.local/bin). Sign-in is Claude's own (claude, then /login).
$claudeCli = $null
if ($env:PR_CLAUDE_CLI -and (Test-Path -LiteralPath $env:PR_CLAUDE_CLI)) { $claudeCli = $env:PR_CLAUDE_CLI }
if (-not $claudeCli) { $claudeCli = Get-Command claude -ErrorAction SilentlyContinue | Where-Object { $_.CommandType -in @('Application', 'ExternalScript') } | Select-Object -First 1 -ExpandProperty Source }
if (-not $claudeCli) { $claudeCli = @((Join-Path $HOME '.local/bin/claude'), (Join-Path $HOME '.local/bin/claude.exe')) | Where-Object { Test-Path -LiteralPath $_ } | Select-Object -First 1 }
$claudeState = if ($claudeCli) { 'ok' } else { 'warn' }
$claudeDetail = if ($claudeCli) { 'Installed. If Review writing says not logged in, run claude in Terminal, then /login.' } else { 'Not installed (optional). Install Claude Code to choose Review writing: Claude.' }
$steps = @(
    [pscustomobject]@{ Id = 'node'; Title = 'Node.js'; State = $(if ($node) { 'ok' } else { 'fail' }); Detail = $(if ($node) { 'Installed.' } else { 'Not installed. Needed to install Codex.' }); Action = $(if ($node) { '' } else { 'install' }) }
    [pscustomobject]@{ Id = 'codex'; Title = 'Codex'; State = $(if ($engine) { 'ok' } else { 'fail' }); Detail = $(if ($engine) { 'Installed.' } else { 'The image tool is not installed.' }); Action = $(if ($engine) { '' } else { 'install' }) }
    [pscustomobject]@{ Id = 'login'; Title = 'Codex (ChatGPT)'; State = $(if (-not $engine) { 'wait' } elseif ($loggedIn) { 'ok' } else { 'fail' }); Account = $codexAccount; Uses = 'Review writing: Codex · Image generation: Codex' 
        Detail = $(if (-not $engine) { 'Install Codex first.' } elseif ($apiKey) { 'API configured, billed separately.' } elseif ($loggedIn) { 'Logged in.' } else { 'Not logged in or the session has expired.' })
        # Signed in already: the same button signs in again with another account.
        Action = $(if ($engine) { 'login' } else { '' }) }
    [pscustomobject]@{ Id = 'quota'; Title = 'Usage quota'; State = $(if (-not $loggedIn) { 'wait' } elseif ($apiKey -or $quotaAvailable) { 'ok' } else { 'warn' })
        Detail = $(if (-not $loggedIn) { 'Log in first.' } else { $quotaText }); Action = '' }
    [pscustomobject]@{ Id = 'antigravity'; Title = 'Antigravity CLI'; State = $agyState; Detail = $agyDetail; Account = $agyAccount; Uses = 'Review writing: Antigravity CLI'; Action = $(if ($agy) { 'antigravity' } else { '' }) }
    [pscustomobject]@{ Id = 'claude'; Title = 'Claude CLI'; State = $claudeState; Detail = $claudeDetail; Uses = 'Review writing: Claude'; Action = '' }
)
# Each AI's sign-in: signed in, expired (its sign-in is still on this computer but no longer accepted), signed out
# (it was signed in here before) or never. The last account seen is kept (workspace/config/ai-accounts.json), so an
# expired or signed-out AI still says whose it was, instead of looking as if it had never been set up.
. (Join-Path $PSScriptRoot 'atomic-file.ps1')
$accountsFile = Get-SharedConfigPath (Join-Path (Split-Path (Split-Path $PSScriptRoot -Parent) -Parent) 'workspace') 'ai-accounts.json'
$known = @{}
try { (Get-Content -LiteralPath $accountsFile -Raw -Encoding UTF8 | ConvertFrom-Json).PSObject.Properties | ForEach-Object { $known[$_.Name] = [string]$_.Value } } catch {}
$stored = $false
foreach ($step in $steps | Where-Object { $_.Id -in @('login', 'antigravity') }) {
    $was = $known[$step.Id]
    $signIn = if ($step.Id -eq 'login' -and $codexExpired) { 'expired' } elseif ($step.State -eq 'ok') { 'ok' } elseif ($step.State -eq 'wait') { 'wait' }
        elseif ($step.Id -eq 'login' -and $codexAuthFile) { 'expired' }
        elseif ($step.Id -eq 'antigravity' -and $agy -and (Test-Path -LiteralPath (Join-Path $HOME '.gemini/oauth_creds.json'))) { 'expired' }
        elseif ($was) { 'signedout' } else { 'none' }
    if ($signIn -eq 'ok' -and $step.Account -and $step.Account -ne $was) { $known[$step.Id] = $step.Account; $stored = $true }
    if ($signIn -ne 'ok' -and -not $step.Account) { $step.Account = $was }
    $step | Add-Member -NotePropertyName SignIn -NotePropertyValue $signIn -Force
    $whose = if ($step.Account) { " ($($step.Account))" } else { '' }
    switch ($signIn) {
        'expired' { $step.State = 'fail'; $step.Detail = "The login session has expired$whose. Click Log in again." }
        'none' { if ($step.Id -eq 'login') { $step.Detail = 'Not logged in. Click Log in.' } }
        'signedout' { $step.Detail = "Logged out or the session ended$whose. Click Log in again." }
    }
}
if ($stored) {
    New-Item -ItemType Directory -Force -Path (Split-Path $accountsFile -Parent) | Out-Null
    Write-FileAtomic $accountsFile ([pscustomobject]$known | ConvertTo-Json) ([Text.UTF8Encoding]::new($false))
}
$report = [pscustomobject]@{
    Ready = $ready
    QuotaAvailable = $quotaAvailable
    # The app turns its check button into this step: install, login or nothing left.
    NextAction = $(if (-not $engine) { 'install' } elseif (-not $loggedIn -or $codexExpired) { 'login' } else { '' })
    Checks = $checks.ToArray()
    Steps = $steps
    Summary = $(if (-not $ready) { 'Please fix the items above before starting.' } elseif ($apiKey) { 'Checked the installation and the API account.' } elseif ($quotaAvailable) { 'Checked the Codex login and quota. The image generation quota is not counted separately.' } else { 'Checked the installation and login. The remaining quota could not be determined.' })
}
if ($AsJson) { $report | ConvertTo-Json -Depth 5 }
else {
    Write-Output 'KIỂM TRA CHATGPT'
    foreach ($check in $report.Checks) {
        Write-Output $check.Message
        if (-not $check.Ok) { Write-Output $check.Action }
    }
    Write-Output $report.Summary
}
if (-not $ready) { exit 1 }
