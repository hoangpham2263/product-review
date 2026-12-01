# Read quota through the signed-in CLI; never inspect or print credential files.
# -Short: "5 giờ còn 72%" for the main window; -Reset: "5 giờ lúc 18:00 29/10" for Cấu hình.
function Get-QuotaMessages($Data, [switch]$Short, [switch]$Reset) {
    $buckets = @()
    if ($Data.rateLimitsByLimitId) { $buckets = @($Data.rateLimitsByLimitId.PSObject.Properties | ForEach-Object Value | Where-Object { $_ }) }
    if (-not $buckets.Count -and $Data.rateLimits) { $buckets = @($Data.rateLimits) }
    foreach ($bucket in $buckets) {
        $label = if ($bucket.limitName) { ([string]$bucket.limitName -replace '[\r\n\t]', ' ').Trim() } elseif ($bucket.limitId -and $bucket.limitId -ne 'codex') { [string]$bucket.limitId } else { 'Codex' }
        if ($label.Length -gt 60) { $label = $label.Substring(0, 60) }
        foreach ($key in @('primary', 'secondary')) {
            $window = $bucket.$key
            if (-not $window -or $null -eq $window.usedPercent) { continue }
            $used = 0.0
            if (-not [double]::TryParse([string]$window.usedPercent, [Globalization.NumberStyles]::Float, [Globalization.CultureInfo]::InvariantCulture, [ref]$used) -or [double]::IsNaN($used) -or [double]::IsInfinity($used)) { continue }
            $remaining = [Math]::Round([Math]::Max(0.0, [Math]::Min(100.0, 100.0 - $used)), 1).ToString('0.#', [Globalization.CultureInfo]::InvariantCulture)
            $minutes = if ($window.windowDurationMins) { [int]$window.windowDurationMins } else { 0 }
            $duration = if ($minutes -gt 0 -and $minutes % 1440 -eq 0) { "$($minutes / 1440) days" }
                elseif ($minutes -gt 0 -and $minutes % 60 -eq 0) { "$($minutes / 60) hours" }
                elseif ($minutes -gt 0) { "$minutes min" }
                elseif ($key -eq 'primary') { 'current period' } else { 'long-term period' }
            $resetText = 'No reset time yet.'; $resetAt = 'no time yet'
            if ($null -ne $window.resetsAt) {
                try {
                    $resetsOn = [DateTimeOffset]::FromUnixTimeSeconds([long]$window.resetsAt)
                    $local = [TimeZoneInfo]::ConvertTimeBySystemTimeZoneId($resetsOn.UtcDateTime, 'SE Asia Standard Time')
                    $resetText = "Resets $($local.ToString('MM-dd HH:mm')) (GMT+7)."; $resetAt = "at $($local.ToString('MM-dd HH:mm'))"
                } catch {}
            }
            if ($Reset) { "$duration $resetAt" } elseif ($Short) { "$duration $remaining% left" } else { "Quota $label ($duration): $remaining% left. $resetText Scope provided by the CLI; the remaining image generations are not verified." }
        }
    }
}

function Get-ChatGptQuota([string]$CliPath) {
    $unavailable = [pscustomobject]@{ Available = $false; Messages = @('Codex quota: undetermined, the data could not be read. This does not mean the quota is used up. Please check again.') }
    if (-not $CliPath -or -not (Get-Command node -ErrorAction SilentlyContinue)) { return $unavailable }
    try {
        $helper = Join-Path $PSScriptRoot 'read-quota.cjs'
        $payload = & {
            $ErrorActionPreference = 'Continue'
            & node $helper $CliPath 2>$null | Out-String
        }
        $response = $payload | ConvertFrom-Json
        if ($response.reason -eq 'auth') { return [pscustomobject]@{ Available = $false; Expired = $true; Messages = @('The Codex login session has expired. Click Log in again in Settings.') } }
        if (-not $response.available) { return $unavailable }
        $messages = @(Get-QuotaMessages $response.data)
        if (-not $messages.Count) { return $unavailable }
        return [pscustomobject]@{ Available = $true; Messages = $messages; Short = (@(Get-QuotaMessages $response.data -Short) -join ' · '); Resets = (@(Get-QuotaMessages $response.data -Reset) -join ' · ') }
    } catch { return $unavailable }
}

# One short line for the main window (shown beside the run, refreshed in the background): how much quota is left,
# or why it cannot be shown. Reads the signed-in CLI only, like Cấu hình.
function Get-QuotaSummary {
    $codex = @(Get-Command codex -CommandType Application -ErrorAction SilentlyContinue)[0]
    if (-not $codex) { return 'Quota: Codex is not installed' }
    $status = & { $ErrorActionPreference = 'Continue'; (& $codex.Source login status 2>&1 | Out-String).Trim() }
    if ($status -notmatch '(?i)logged in') { return 'Quota: not logged in to ChatGPT' }
    if ($status -match '(?i)api key') { return 'Quota: API account, billed by token' }
    $quota = Get-ChatGptQuota $codex.Source
    if (-not $quota.Available) { return 'Quota: could not be read' }
    return "Quota: $($quota.Short)"
}
