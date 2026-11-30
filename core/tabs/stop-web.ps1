# Stops the web app: the sessions that run without a window of their own, then the shell. Refused (nothing stopped) while any session runs.
$ErrorActionPreference = 'Stop'
$root = Split-Path (Split-Path $PSScriptRoot -Parent) -Parent
$sha = [Security.Cryptography.SHA1]::Create()
try { $hex = -join ($sha.ComputeHash([Text.Encoding]::UTF8.GetBytes($root + '|tabs')) | ForEach-Object { $_.ToString('x2') }) } finally { $sha.Dispose() }
$port = 46000 + ([Convert]::ToInt32($hex.Substring(0, 6), 16) % 1000)
if ($env:PR_SHELL_PORT -match '^\d{4,5}$') { $port = [int]$env:PR_SHELL_PORT }
try {
    $r = Invoke-RestMethod -Method Post -Uri "http://127.0.0.1:$port/shell/api/quit-all" -TimeoutSec 60
    Write-Host ("Đã dừng: " + $(if ($r.stopped.Count) { $r.stopped -join ', ' } else { '(không có phiên nào)' }))
    if ($r.kept.Count) { Write-Host ("Giữ nguyên (có cửa sổ riêng): " + ($r.kept -join ', ')) }
    Write-Host 'Product Review đã tắt.'
} catch {
    $msg = $_.ErrorDetails.Message
    if ($msg) { try { Write-Host (($msg | ConvertFrom-Json).error) } catch { Write-Host $msg } }
    elseif ($_.Exception.Message -match 'actively refused|Unable to connect|connect') { Write-Host 'Product Review không chạy.' }
    else { Write-Host $_.Exception.Message }
}
