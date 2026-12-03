# Muse Router (experimental), image only: one image per call through core/lib/muse-image.mjs (plain Node). The key is a gitignored
# file in the SHARED workspace (workspace/secrets/muse-router.json), never in the repo. Output: a PNG at $Output; Muse's own picture is
# only about 498 px wide, so the caller adds a low-resolution warning to the item (Get-MuseLowResWarning). Nothing is upscaled.
$script:MuseCli = Join-Path (Split-Path $PSScriptRoot -Parent | Split-Path -Parent) 'lib/muse-image.mjs'
$script:MuseChatCli = Join-Path (Split-Path $PSScriptRoot -Parent | Split-Path -Parent) 'lib/muse-chat.mjs'

function Get-MuseSecretsFile {
    $root = Split-Path (Split-Path $PSScriptRoot -Parent) -Parent | Split-Path -Parent
    return Join-Path $root 'workspace/secrets/muse-router.json'
}

function Test-MuseKey { Test-Path -LiteralPath (Get-MuseSecretsFile) -PathType Leaf }

function Invoke-MuseImage([string]$Prompt, [string[]]$Images, [string]$Output, [int]$TimeoutSec = 300) {
    if (-not (Test-MuseKey)) { throw 'AI failed. Muse key not found (workspace/secrets/muse-router.json). [CAUSE:AUTH]' }
    if (-not (Get-Command node -ErrorAction SilentlyContinue)) { throw 'AI failed. Node.js is not installed. [CAUSE:UNSUPPORTED]' }
    $promptFile = "$Output.muse-prompt.txt"
    [IO.File]::WriteAllText($promptFile, $Prompt, [Text.UTF8Encoding]::new($false))
    try {
        $cli = @($script:MuseCli, '--secrets', (Get-MuseSecretsFile), '--prompt-file', $promptFile, '--out', $Output)
        foreach ($image in @($Images)) { if ($image) { $cli += @('--ref', $image) } }
        Write-Host '  [MUSE] Generating (30-120 s)...'
        $reply = (& node @cli 2>&1 | ForEach-Object { "$_" }) -join ''
        $result = $null; try { $result = $reply | ConvertFrom-Json } catch { }
        if (-not $result -or -not $result.ok) {
            $why = if ($result) { [string]$result.error } else { $reply.Trim() }
            $cause = if ($result.code -eq 'quota_exceeded') { 'QUOTA' } elseif ($result.code -eq 'timeout') { 'AI_TIMEOUT' } elseif ($result.code -eq 'content_refused') { 'REFUSED' } elseif ($result.code -in @('server_error', 'download_failed')) { 'BUSY' } else { 'UNKNOWN' }
            throw "AI failed. Muse: $why [CAUSE:$cause]"
        }
        Write-Host "  [MUSE] Done in $([int]($result.ms / 1000)) s: $($result.width)x$($result.height)"
        return "Muse image $($result.width)x$($result.height)"
    } finally { Remove-Item -LiteralPath $promptFile -Force -ErrorAction SilentlyContinue }
}

# Muse text (experimental): the reply of muse-chat, also written to $ResultFile. Text only, any image is ignored (muse-chat cannot see
# pictures): the caller must not use it for a step that has to look at the photo. A busy/limit error is retried inside muse.mjs.
function Invoke-MuseText([string]$Prompt, [string]$ResultFile, [int]$TimeoutSec = 300) {
    if (-not (Test-MuseKey)) { throw 'AI failed. Muse key not found (workspace/secrets/muse-router.json). [CAUSE:AUTH]' }
    if (-not (Get-Command node -ErrorAction SilentlyContinue)) { throw 'AI failed. Node.js is not installed. [CAUSE:UNSUPPORTED]' }
    # The one Muse-only addition: the standard prompt names the attached photo, which this chat model cannot receive.
    $Prompt += "`n`nNo photo is attached to this request: write only from the product details and the style sample above, and do not mention or describe an image."
    $promptFile = "$ResultFile.muse-prompt.txt"
    [IO.File]::WriteAllText($promptFile, $Prompt, [Text.UTF8Encoding]::new($false))
    try {
        $cli = @($script:MuseChatCli, '--secrets', (Get-MuseSecretsFile), '--prompt-file', $promptFile, '--out', $ResultFile)
        Write-Host '  [MUSE] Writing (10-60 s)...'
        $job = Start-Job { param($a) & node @a 2>&1 | ForEach-Object { "$_" } } -ArgumentList (, $cli)
        if (-not (Wait-Job $job -Timeout $TimeoutSec)) { Stop-Job $job; Remove-Job $job -Force; throw 'AI failed. Muse timed out. [CAUSE:AI_TIMEOUT]' }
        $reply = (Receive-Job $job) -join ''; Remove-Job $job -Force
        $result = $null; try { $result = $reply | ConvertFrom-Json } catch { }
        if (-not $result -or -not $result.ok) {
            $why = if ($result) { [string]$result.error } else { $reply.Trim() }
            $cause = if ($result.code -eq 'quota_exceeded') { 'QUOTA' } elseif ($result.code -eq 'timeout') { 'AI_TIMEOUT' } elseif ($result.code -in @('server_error', 'empty')) { 'BUSY' } else { 'UNKNOWN' }
            throw "AI failed. Muse: $why [CAUSE:$cause]"
        }
        Write-Host "  [MUSE] Done in $([int]($result.ms / 1000)) s"
        return [string]$result.text
    } finally { Remove-Item -LiteralPath $promptFile -Force -ErrorAction SilentlyContinue }
}

# Empty when the picture is at least 1000 px on its short side; else the text shown on the item in Review results.
function Get-MuseLowResWarning([string]$Path) {
    $info = Get-ImageSize ([IO.File]::ReadAllBytes($Path))
    if (-not $info) { return '' }
    if ([Math]::Min($info.Width, $info.Height) -lt 1000) { return "Muse output is low resolution ($($info.Width)x$($info.Height))" }
    return ''
}
