# Opens the "one window with tabs" shell of Product Review: one WebView2 window "Product Review" with a tab per live session, each
# tab showing that session's own page from its own server (core/tabs/shell.mjs serves the shell on one fixed loopback port).
# The ONE way the app opens (start-app.cmd, start-tabs.cmd; only start-app.cmd --window still opens the old separate window of core/launch.ps1).
# -StartSession first starts (or reuses) that session's server WITHOUT a window (core/launch.ps1 -Headless: the normal start code with its
# own mutex, registry and server check, so never a second server; a session whose own window is open is left as it is), then this window
# opens or comes forward and, for a named session, selects its tab (POST /api/focus). Closing the window stops only the shell server;
# every session server keeps running. Same window host as core/launch.ps1: WinForms + WebView2 from core/webview2.
param([string]$Session = '', [string]$Project = '', [switch]$StartSession)
$ErrorActionPreference = 'Stop'
$root = Split-Path (Split-Path $PSScriptRoot -Parent) -Parent
$entry = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot 'shell.mjs'))
# Started from inside a session (its "Mở phiên"), this process carries that session's variables; the shell is no session.
foreach ($name in 'PR_SESSION', 'PR_PROJECT', 'PR_WORKSPACE', 'PR_PORT') { Remove-Item -LiteralPath "Env:$name" -ErrorAction SilentlyContinue }
$Session = ([string]$Session).Trim().ToLowerInvariant()
if ($Session -and $Session -notmatch '^[a-z0-9][a-z0-9-]{0,59}$') { $Session = '' }
$Project = ([string]$Project).Trim().ToLowerInvariant()
if ($Project -notmatch '^[a-z0-9][a-z0-9-]{1,60}$') { $Project = '' }
# The session's server starts in its own hidden process, so the window does not wait for it: its tab shows as soon as it answers.
function Start-HeadlessSession {
    $arguments = @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden', '-File', ('"' + (Join-Path $root 'core/launch.ps1') + '"'), '-Headless')
    if ($Session) { $arguments += @('-Session', $Session) }
    if ($Project) { $arguments += @('-Project', $Project) }
    return Start-Process powershell.exe -WindowStyle Hidden -PassThru -ArgumentList $arguments
}
$headless = if ($StartSession) { Start-HeadlessSession } else { $null }
Add-Type -AssemblyName System.Windows.Forms, System.Drawing
[Windows.Forms.Application]::EnableVisualStyles()
$logs = Join-Path $root 'workspace/logs'
New-Item -ItemType Directory -Force -Path $logs | Out-Null
function Write-TabsError([string]$Text) {
    try { Add-Content -LiteralPath (Join-Path $logs 'app-errors.log') -Encoding UTF8 -Value ("[{0:o}] Product Review tabs`r`n  {1}`r`n" -f (Get-Date), $Text) } catch { }
}
function Show-TabsMessage([string]$Text) { [void][Windows.Forms.MessageBox]::Show($Text, 'Product Review', 'OK', 'Warning') }

# The shell's fixed port: the same number core/tabs/shell-port.mjs gives (the session servers allow framing by this origin only).
$sha = [Security.Cryptography.SHA1]::Create()
try { $hex = -join ($sha.ComputeHash([Text.Encoding]::UTF8.GetBytes($root + '|tabs')) | ForEach-Object { $_.ToString('x2') }) } finally { $sha.Dispose() }
$port = 46000 + ([Convert]::ToInt32($hex.Substring(0, 6), 16) % 1000)
# Ask the shell to select the named session's tab as soon as it is listed (best effort; a start without a session name keeps the selection).
function Send-TabsFocus {
    if (-not $StartSession -or -not $Session) { return }
    try {
        $request = [Net.HttpWebRequest]::Create("http://127.0.0.1:$port/api/focus"); $request.Method = 'POST'; $request.Timeout = 1500; $request.Proxy = $null
        $bytes = [Text.Encoding]::UTF8.GetBytes((@{ session = $Session } | ConvertTo-Json -Compress))
        $stream = $request.GetRequestStream(); try { $stream.Write($bytes, 0, $bytes.Length) } finally { $stream.Dispose() }
        $request.GetResponse().Dispose()
    } catch { }
}

# One shell window per install: launching again only brings it forward (found by its fixed title; session windows are titled
# "Product Review · #n · ...", so they never match).
$windowTitle = 'Product Review'
$sha1 = [Security.Cryptography.SHA1]::Create()
try { $mutexKey = ([BitConverter]::ToString($sha1.ComputeHash([Text.Encoding]::UTF8.GetBytes($root.ToLowerInvariant() + '|tabs'))) -replace '-', '').Substring(0, 16) } finally { $sha1.Dispose() }
$windowMutex = New-Object Threading.Mutex($false, "Local\ProductReview-$mutexKey")
$ownsWindow = $false
try { $ownsWindow = $windowMutex.WaitOne(0) } catch [Threading.AbandonedMutexException] { $ownsWindow = $true }
if (-not $ownsWindow) {
    Send-TabsFocus
    try {
        Add-Type -Namespace PR -Name TabsWin -MemberDefinition '[DllImport("user32.dll")] public static extern bool ShowWindowAsync(IntPtr h, int c); [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);'
        $existing = Get-Process -Name powershell -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowHandle -ne 0 -and $_.MainWindowTitle -eq $windowTitle } | Select-Object -First 1
        if ($existing) { [void][PR.TabsWin]::ShowWindowAsync($existing.MainWindowHandle, 9); [void][PR.TabsWin]::SetForegroundWindow($existing.MainWindowHandle) }
    } catch { Write-TabsError "Focus: $($_.Exception.Message)" }
    return
}

function Find-TabsNode {
    @((Get-Command node.exe -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1 -ExpandProperty Source), (Join-Path $env:ProgramFiles 'nodejs\node.exe')) |
        Where-Object { $_ -and (Test-Path -LiteralPath $_) } | Select-Object -First 1
}
$node = Find-TabsNode
if (-not $node -and $headless) {
    # Without Node.js core/launch.ps1 offers the installer (Node.js, Codex, sign-in); wait for it, then look again and start the session.
    $headless.WaitForExit()
    $env:Path = [Environment]::GetEnvironmentVariable('Path', 'Machine') + ';' + [Environment]::GetEnvironmentVariable('Path', 'User')
    $node = Find-TabsNode
    if ($node) { $headless = Start-HeadlessSession }
}
if (-not $node) { Show-TabsMessage 'Product Review cần Node.js. Mở lại start-app.cmd để cài.'; return }

# The page is shown as http://localhost:<port>/ (the origin the session servers allow; see core/tabs/shell-port.mjs); this script itself
# talks to the server on 127.0.0.1.
$startUrl = "http://localhost:$port/"
$apiBase = "http://127.0.0.1:$port/"
function Test-TabsServer {
    try {
        $request = [Net.HttpWebRequest]::Create("${apiBase}api/shell"); $request.Timeout = 1500; $request.Proxy = $null
        $response = $request.GetResponse()
        try { $answer = (New-Object IO.StreamReader($response.GetResponseStream(), [Text.Encoding]::UTF8)).ReadToEnd() | ConvertFrom-Json } finally { $response.Dispose() }
        return $answer.service -eq 'product-review-tabs' -and ([string]$answer.root).TrimEnd('\').ToLowerInvariant() -eq $root.TrimEnd('\').ToLowerInvariant()
    } catch { return $false }
}
# The port is fixed (the session servers trust this one origin only), so there is no fallback port: when another program holds it, say so.
$portTaken = "Cổng $port (cửa sổ tab của Product Review) đang bị một chương trình khác dùng, nên chưa mở được cửa sổ tab.`r`n`r`nĐóng chương trình đó rồi mở lại start-app.cmd. Cửa sổ riêng của một phiên (start-app.cmd --window) vẫn dùng bình thường."
function Test-PortFree([int]$Number) { $l = New-Object Net.Sockets.TcpListener([Net.IPAddress]::Loopback, $Number); try { $l.Start(); return $true } catch { return $false } finally { $l.Stop() } }
if (-not (Test-TabsServer)) {
    if (-not (Test-PortFree $port)) { Write-TabsError "Tabs shell: port $port is used by another program"; Show-TabsMessage $portTaken; return }
    $out = Join-Path $logs 'tabs-shell.log'; $err = Join-Path $logs 'tabs-shell.err.log'
    $shellProcess = Start-Process $node -ArgumentList @(('"' + $entry + '"')) -WorkingDirectory $root -WindowStyle Hidden -RedirectStandardOutput $out -RedirectStandardError $err -PassThru
    [void]$shellProcess.Handle # keeps the exit code readable
    $ready = $false; $deadline = (Get-Date).AddSeconds(15)
    do { $ready = Test-TabsServer; if ($ready -or $shellProcess.HasExited) { break }; Start-Sleep -Milliseconds 200 } while ((Get-Date) -lt $deadline)
    if (-not $ready) {
        if (-not $shellProcess.HasExited) { $shellProcess.Kill() }
        Write-TabsError "Tabs shell did not start (port $port); log: $err"
        if ($shellProcess.HasExited -and $shellProcess.ExitCode -eq 2) { Show-TabsMessage $portTaken }
        else { Show-TabsMessage "Không mở được cửa sổ tab (cổng $port). Xem workspace/logs/tabs-shell.err.log." }
        return
    }
}
Send-TabsFocus

# WebView2 from the same SDK copy as core/launch.ps1 (workspace/webview2/sdk, kept current the same way: this is now the usual window, so an
# update of core/webview2 reaches it here too; a DLL in use by an open window is skipped), with its own data folder (the shell is not a session).
$sdkSource = Join-Path $root 'core/webview2'
$sdk = Join-Path $root 'workspace/webview2/sdk'
try {
    foreach ($file in @(Get-ChildItem -LiteralPath $sdkSource -Recurse -File -Filter *.dll)) {
        $to = Join-Path $sdk $file.FullName.Substring($sdkSource.Length + 1)
        $copy = Get-Item -LiteralPath $to -ErrorAction SilentlyContinue
        if (-not $copy -or $copy.Length -ne $file.Length -or $copy.LastWriteTimeUtc -ne $file.LastWriteTimeUtc) {
            New-Item -ItemType Directory -Force -Path (Split-Path $to -Parent) | Out-Null
            try { Copy-Item -LiteralPath $file.FullName -Destination $to -Force } catch { }
        }
    }
    Get-ChildItem -LiteralPath $sdk -Recurse -File -Filter *.dll | Unblock-File -ErrorAction SilentlyContinue
    Add-Type -Path (Join-Path $sdk 'Microsoft.Web.WebView2.Core.dll'), (Join-Path $sdk 'Microsoft.Web.WebView2.WinForms.dll')
    $arch = switch ($env:PROCESSOR_ARCHITECTURE) { 'ARM64' { 'arm64' } 'AMD64' { 'x64' } default { 'x86' } }
    [Microsoft.Web.WebView2.Core.CoreWebView2Environment]::SetLoaderDllFolderPath((Join-Path $sdk $arch))
    [void][Microsoft.Web.WebView2.Core.CoreWebView2Environment]::GetAvailableBrowserVersionString([NullString]::Value)
    $webView = New-Object Microsoft.Web.WebView2.WinForms.WebView2 -Property @{ Dock = 'Fill' }
    $webView.CreationProperties = New-Object Microsoft.Web.WebView2.WinForms.CoreWebView2CreationProperties -Property @{ UserDataFolder = (Join-Path $root 'workspace/tabs/webview2') }
} catch {
    Write-TabsError "WebView2: $($_.Exception.Message)"
    Start-Process $startUrl
    return
}

$form = New-Object Windows.Forms.Form -Property @{ Text = $windowTitle; Size = '1120,880'; MinimumSize = '640,480'; StartPosition = 'CenterScreen'; BackColor = [Drawing.Color]::FromArgb(240, 240, 240) }
$hubIcon = Join-Path $root 'icon.png'
if (Test-Path -LiteralPath $hubIcon) { $form.Icon = [Drawing.Icon]::FromHandle((New-Object Drawing.Bitmap((New-Object IO.MemoryStream(, [IO.File]::ReadAllBytes($hubIcon))))).GetHicon()) }
$form.Controls.Add($webView)
# The shell page stays the top page; session pages (http://<session>.localhost:<port>, or 127.0.0.1) stay inside their tab; anything else,
# and every new window, opens in the default browser. A session page asking for a new window never replaces the tabs.
$isShell = { param([string]$Uri) $Uri.StartsWith($startUrl) -or $Uri -match '^(about:|data:)' }
$isLocal = { param([string]$Uri) $Uri -match '^(http://(127\.0\.0\.1|localhost|[a-z0-9-]+\.localhost):\d+/|about:|data:|blob:)' }
$webView.add_CoreWebView2InitializationCompleted({
        param($source, $ready)
        if (-not $ready.IsSuccess) { Write-TabsError "WebView2: $($ready.InitializationException.Message)"; Start-Process $startUrl; $form.Close(); return }
        $core = $webView.CoreWebView2
        $core.Settings.IsStatusBarEnabled = $false
        $core.add_NewWindowRequested({
                param($source, $request)
                $request.Handled = $true
                if (-not (& $isShell $request.Uri)) { Start-Process $request.Uri }
            })
        $core.add_NavigationStarting({
                param($source, $navigation)
                if (-not (& $isShell $navigation.Uri)) { $navigation.Cancel = $true; if (-not (& $isLocal $navigation.Uri)) { Start-Process $navigation.Uri } }
            })
        $core.add_FrameNavigationStarting({
                param($source, $navigation)
                if (-not (& $isLocal $navigation.Uri)) { $navigation.Cancel = $true; Start-Process $navigation.Uri }
            })
    })
# Closing the window stops only the shell server (not a session, not a run).
$form.Add_FormClosed({ try { [void](New-Object Net.WebClient).UploadString("${apiBase}api/quit", '') } catch { } })
$webView.Source = [Uri]$startUrl
try { [Windows.Forms.Application]::Run($form) } finally { $webView.Dispose(); $form.Dispose() }
