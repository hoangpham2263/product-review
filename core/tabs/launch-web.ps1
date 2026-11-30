# Opens Product Review as a web app: the shell (core/tabs/shell-web.mjs, ONE fixed port, no fallback) is started if it is not running, the
# session starts WITHOUT a window (core/launch.ps1 -Headless, the normal start code), and the default browser opens the entry page as a normal tab.
# Default: the shell listens on every address of this machine and the browser opens on the machine's primary private IPv4 (login always required;
# default password admin123, change it in Cấu hình). -Local (or PR_LOCAL=1): loopback only, opens 127.0.0.1. -Lan is accepted (the default). PR_SHELL_PORT only for tests.
# Closing the browser tab changes nothing: the server keeps running; stop-app.cmd stops it (and the sessions it can stop).
param([string]$Session = '', [string]$Project = '', [switch]$Lan, [switch]$Local, [switch]$NoOpen)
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
if ($env:PR_LOCAL -match '^(1|true|yes)$') { $Local = $true }
$wantLan = -not $Local
$api = "http://127.0.0.1:$port"
# Primary private IPv4 (192.168.x.x, 10.x.x.x, 172.16-31.x.x) of the interface that has a default gateway; none found = $null (falls back to 127.0.0.1).
function Get-PrimaryIp {
    $isPrivate = { param($a) $a -match '^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)' }
    try {
        $cfg = @(Get-NetIPConfiguration -ErrorAction Stop | Where-Object { $_.IPv4DefaultGateway -and $_.NetAdapter.Status -eq 'Up' } | Sort-Object { $_.IPv4Address.Count -eq 0 })
        foreach ($c in $cfg) { foreach ($a in $c.IPv4Address) { if (& $isPrivate $a.IPAddress) { return $a.IPAddress } } }
    } catch { }
    return $null
}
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
if ($shell -and [bool]$shell.lan -ne [bool]$wantLan) {
    $now = if ($shell.lan) { 'mạng nội bộ (mặc định)' } else { 'chỉ máy này (--local)' }
    $want = if ($Local) { ' --local' } else { '' }
    Show-Message "Product Review đang chạy ở chế độ $now. Chạy stop-app.cmd rồi mở lại start-app.cmd$want để đổi chế độ."
}
if (-not $shell) {
    $free = $true
    $l = New-Object Net.Sockets.TcpListener([Net.IPAddress]::Any, $port)
    try { $l.Start() } catch { $free = $false } finally { try { $l.Stop() } catch { } }
    if (-not $free) { Show-Message $portTaken; return }
    $out = Join-Path $logs 'shell-web.log'; $err = Join-Path $logs 'shell-web.err.log'
    $nodeArgs = @(('"' + $entry + '"')); if ($Local) { $nodeArgs += '--local' }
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
# the live entry decides: when it runs in --local mode only loopback answers
$lanNow = if ($shell) { [bool]$shell.lan } else { $wantLan }
$ip = if ($lanNow) { Get-PrimaryIp } else { $null }
$open = if ($ip) { "http://${ip}:$port/" } else { "http://127.0.0.1:$port/" }
$msg = "Product Review: $open" + $(if ($lanNow) { "  (mạng nội bộ, đăng nhập bắt buộc; --local để chỉ máy này)" } else { "  (--local, chỉ máy này)" })
Write-Host $msg
try { Add-Content -LiteralPath (Join-Path $logs 'launch-web.log') -Value ((Get-Date -Format 's') + ' ' + $msg) -Encoding UTF8 } catch { }
if (-not $NoOpen) { Start-Process $open }
