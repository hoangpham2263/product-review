# Opens Product Review as a web app: the shell (core/tabs/shell-web.mjs, ONE fixed port, no fallback) is started if it is not running, the
# session starts WITHOUT a window (core/launch.ps1 -Headless, the normal start code), and the default browser opens the entry page as a normal tab.
# -Lan: the shell listens on every address of this machine (login always required; change the default password first). PR_SHELL_PORT only for tests.
# Closing the browser tab changes nothing: the server keeps running; stop-app.cmd stops it (and the sessions it can stop).
param([string]$Session = '', [string]$Project = '', [switch]$Lan, [switch]$NoOpen)
$ErrorActionPreference = 'Stop'
$root = Split-Path (Split-Path $PSScriptRoot -Parent) -Parent
$entry = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot 'shell-web.mjs'))
foreach ($name in 'PR_SESSION', 'PR_PROJECT', 'PR_WORKSPACE', 'PR_PORT') { Remove-Item -LiteralPath "Env:$name" -ErrorAction SilentlyContinue }
$Session = ([string]$Session).Trim().ToLowerInvariant()
if ($Session -and $Session -notmatch '^[a-z0-9][a-z0-9-]{0,59}$') { $Session = '' }
$Project = ([string]$Project).Trim().ToLowerInvariant()
if ($Project -notmatch '^[a-z0-9][a-z0-9-]{1,60}$') { $Project = '' }
Add-Type -AssemblyName System.Windows.Forms
function Show-Message([string]$Text) { [void][Windows.Forms.MessageBox]::Show($Text, 'Product Review', 'OK', 'Warning') }
$logs = Join-Path $root 'workspace/logs'
New-Item -ItemType Directory -Force -Path $logs | Out-Null

$sha = [Security.Cryptography.SHA1]::Create()
try { $hex = -join ($sha.ComputeHash([Text.Encoding]::UTF8.GetBytes($root + '|tabs')) | ForEach-Object { $_.ToString('x2') }) } finally { $sha.Dispose() }
$port = 46000 + ([Convert]::ToInt32($hex.Substring(0, 6), 16) % 1000)
if ($env:PR_SHELL_PORT -match '^\d{4,5}$') { $port = [int]$env:PR_SHELL_PORT }
$api = "http://127.0.0.1:$port"
$portTaken = "Cổng $port (cổng cố định của Product Review) đang bị một chương trình khác dùng.`r`n`r`nĐóng chương trình đó rồi mở lại start-app.cmd."

function Find-Node {
    @((Get-Command node.exe -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1 -ExpandProperty Source), (Join-Path $env:ProgramFiles 'nodejs\node.exe')) |
        Where-Object { $_ -and (Test-Path -LiteralPath $_) } | Select-Object -First 1
}
function Get-Shell {
    try {
        $r = [Net.HttpWebRequest]::Create("$api/api/shell"); $r.Timeout = 1500; $r.Proxy = $null
        $resp = $r.GetResponse()
        try { $a = (New-Object IO.StreamReader($resp.GetResponseStream(), [Text.Encoding]::UTF8)).ReadToEnd() | ConvertFrom-Json } finally { $resp.Dispose() }
        if ($a.service -eq 'product-review-tabs' -and ([string]$a.root).TrimEnd('\').ToLowerInvariant() -eq $root.TrimEnd('\').ToLowerInvariant()) { return $a }
    } catch { }
    return $null
}
function Start-HeadlessSession {
    $arguments = @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden', '-File', ('"' + (Join-Path $root 'core/launch.ps1') + '"'), '-Headless')
    if ($Session) { $arguments += @('-Session', $Session) }
    if ($Project) { $arguments += @('-Project', $Project) }
    return Start-Process powershell.exe -WindowStyle Hidden -PassThru -ArgumentList $arguments
}
$node = Find-Node
$headless = Start-HeadlessSession
if (-not $node) {
    # Without Node.js core/launch.ps1 offers the installer; wait for it, then look again and start the session.
    $headless.WaitForExit()
    $env:Path = [Environment]::GetEnvironmentVariable('Path', 'Machine') + ';' + [Environment]::GetEnvironmentVariable('Path', 'User')
    $node = Find-Node
    if ($node) { $headless = Start-HeadlessSession }
}
if (-not $node) { Show-Message 'Product Review cần Node.js. Mở lại start-app.cmd để cài.'; return }

$shell = Get-Shell
if ($shell -and $shell.ui -ne 'web') { Show-Message "Cửa sổ tab cũ của Product Review đang chạy trên cổng $port. Đóng cửa sổ đó rồi mở lại start-app.cmd (hoặc dùng start-app.cmd --classic)."; return }
if ($shell -and [bool]$shell.lan -ne [bool]$Lan) {
    $now = if ($shell.lan) { 'mạng nội bộ (--lan)' } else { 'chỉ máy này' }
    $want = if ($Lan) { ' --lan' } else { '' }
    Show-Message "Product Review đang chạy ở chế độ $now. Chạy stop-app.cmd rồi mở lại start-app.cmd$want để đổi chế độ."
}
if (-not $shell) {
    $free = $true
    $l = New-Object Net.Sockets.TcpListener([Net.IPAddress]::Any, $port)
    try { $l.Start() } catch { $free = $false } finally { try { $l.Stop() } catch { } }
    if (-not $free) { Show-Message $portTaken; return }
    $out = Join-Path $logs 'shell-web.log'; $err = Join-Path $logs 'shell-web.err.log'
    $nodeArgs = @(('"' + $entry + '"')); if ($Lan) { $nodeArgs += '--lan' }
    $p = Start-Process $node -ArgumentList $nodeArgs -WorkingDirectory $root -WindowStyle Hidden -RedirectStandardOutput $out -RedirectStandardError $err -PassThru
    [void]$p.Handle
    $deadline = (Get-Date).AddSeconds(15)
    do { $shell = Get-Shell; if ($shell -or $p.HasExited) { break }; Start-Sleep -Milliseconds 200 } while ((Get-Date) -lt $deadline)
    if (-not $shell) {
        if ($p.HasExited -and $p.ExitCode -eq 2) { Show-Message $portTaken }
        else { Show-Message "Không mở được Product Review (cổng $port). Xem workspace/logs/shell-web.err.log." }
        return
    }
}
# select the named session's tab (local call, no login, no Origin; best effort)
if ($Session) {
    try {
        $r = [Net.HttpWebRequest]::Create("$api/api/focus"); $r.Method = 'POST'; $r.Timeout = 1500; $r.Proxy = $null
        $bytes = [Text.Encoding]::UTF8.GetBytes((@{ session = $Session } | ConvertTo-Json -Compress))
        $s = $r.GetRequestStream(); try { $s.Write($bytes, 0, $bytes.Length) } finally { $s.Dispose() }
        $r.GetResponse().Dispose()
    } catch { }
}
if (-not $NoOpen) { Start-Process "http://127.0.0.1:$port/" }
