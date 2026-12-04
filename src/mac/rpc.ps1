# App backend on macOS and Windows: the local web UI (src/mac/server.mjs) calls the application functions here.
# One JSON request per stdin line; each answer is one stdout line prefixed '@@RPC '.
$ErrorActionPreference = 'Stop'
[Console]::InputEncoding = [Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
$srcDir = Split-Path $PSScriptRoot -Parent
$root = Split-Path $srcDir -Parent
. (Join-Path $srcDir 'application/workspace.ps1')
. (Join-Path $srcDir '../core/setup/ai-settings.ps1')
. (Join-Path $srcDir '../core/ai/common.ps1')
$workspace = Initialize-ProjectWorkspace $root
. (Join-Path $srcDir 'infrastructure/source-catalog.ps1')
. (Join-Path $srcDir 'infrastructure/source-sync.ps1')
. (Join-Path $srcDir 'application/agent-lessons.ps1')
. (Join-Path $srcDir 'application/image-feedback.ps1')
. (Join-Path $srcDir 'application/manual-references.ps1')
. (Join-Path $srcDir 'application/scan-store.ps1')
. (Join-Path $srcDir 'infrastructure/csv.ps1')
. (Join-Path $srcDir 'application/batch-review.ps1')
. (Join-Path $srcDir 'application/loox-export.ps1')
. (Join-Path $srcDir 'workflow/steps/04-complete-metadata.ps1')
. (Join-Path $srcDir 'application/progress.ps1')
$mapPath = Join-Path $workspace.Root 'reference-inputs/references.json'
$libraryRoot = Join-Path $root 'workspace/source-photos'
# The project store is SHARED by every session (always the literal workspace/projects of the install), never the session's own workspace.
$projectsRoot = Join-Path $root 'workspace/projects'

function Test-HttpUrl([string]$Url) { $uri = $null; [Uri]::TryCreate($Url, [UriKind]::Absolute, [ref]$uri) -and $uri.Scheme -in @('http', 'https') }
# The parsed references map is kept until the file changes (path + write time + size): reading it took ~1.2 s and every link of the queue re-read it.
# Read-only callers only (Get-EntryInfo, state); every writer reads the file fresh and writes it, which changes the stamp.
$script:MapCache = @{}
function Get-CachedMap([string]$MapFile) {
    $fi = Get-Item -LiteralPath $MapFile -ErrorAction SilentlyContinue
    if (-not $fi) { return Read-ManualReferenceMap $MapFile }
    $stamp = "$($fi.LastWriteTimeUtc.Ticks)-$($fi.Length)"
    $hit = $script:MapCache[$fi.FullName]
    if ($hit -and $hit.stamp -eq $stamp) { return $hit.map }
    $map = Read-ManualReferenceMap $MapFile
    $script:MapCache[$fi.FullName] = @{ stamp = $stamp; map = $map }
    return $map
}
function Get-EntryInfo([string]$MapFile, [string]$Url) {
    $entry = @((Get-CachedMap $MapFile).entries | Where-Object product_url -eq $Url)
    $image = { param($file) [pscustomobject]@{ file = [string]$file; ok = [bool]($file -and (Test-Path -LiteralPath $file)) } }
    $products = @(if ($entry.Count) { Get-ManualProducts $entry[0] | ForEach-Object { [pscustomobject]@{ file = $_.file; ok = (& $image $_.file).ok; scenes = @($_.scenes | ForEach-Object { & $image $_.file })
            sign_text = [string](@($_.scenes | Where-Object { $_.PSObject.Properties['sign_text'] -and $_.sign_text } | ForEach-Object { $_.sign_text } | Select-Object -First 1)[0]) } } })
    [pscustomobject]@{ url = $Url; products = $products; scenes = @($products | ForEach-Object { @($_.scenes) }) }
}
function Invoke-Rpc([string]$Cmd, $A) {
    switch ($Cmd) {
        'state' {
            $map = Get-CachedMap $mapPath
            $urls = @(if (Test-Path $workspace.Queue) { Get-Content $workspace.Queue -Encoding UTF8 | ForEach-Object { $_.Trim() } | Where-Object { $_ -and -not $_.StartsWith('#') } | Select-Object -Unique })
            $version = try { Get-AppVersion $root } catch { '' }
            return [pscustomobject]@{
                rows = @($urls | ForEach-Object { Get-EntryInfo $mapPath $_ }); group = $map.preferred_source_group
                version = $version; output = $workspace.Output; exports = $workspace.Exports; codex = [bool](Get-Command codex -ErrorAction SilentlyContinue)
            }
        }
        'quotaSummary' { . (Join-Path $srcDir '../core/setup/quota.ps1'); return (Get-QuotaSummary) }
        'aiModels' { return [pscustomobject]@{ settings = (Get-AiSettings $root); models = @(Get-AiModels $root) } }
        'aiSummary' { return (Get-AiModelSummary $root) }
        'aiSettingsSet' { Set-AiSettings $root ([string]$A.model) ([string]$A.effort); return $true }
        'queueSave' {
            # Same rules as Save-ProductQueueEditor in the Windows window.
            $all = @(@($A.urls) | ForEach-Object { ([string]$_).Trim() } | Where-Object { $_ })
            $duplicates = @($all | Group-Object | Where-Object Count -gt 1)
            if ($duplicates.Count) { throw "Link repeated on several lines: $($duplicates[0].Name). Each link should have only one line." }
            $urls = @($all | Select-Object -Unique)
            foreach ($url in $urls) { if (-not (Test-HttpUrl $url)) { throw "Invalid link: $url" } }
            $map = Read-ManualReferenceMap $mapPath; $map.allow_library_fallback = $false
            if ($A.requireReady) {
                foreach ($url in $urls) {
                    $entry = @($map.entries | Where-Object product_url -eq $url)
                    $scenes = @(if ($entry.Count) { Get-ManualScenes $entry[0] })
                    if (-not $scenes.Count) { throw "No review image yet: $url" }
                    if (@(Get-ManualProducts $entry[0] | Where-Object { -not @($_.scenes).Count }).Count) { throw "An original image has no review image attached: $url" }
                    foreach ($scene in $scenes) {
                        if (-not (Test-Path -LiteralPath $scene.file)) { throw "No context image yet: $url" }
                        if ((Get-BytesHash ([IO.File]::ReadAllBytes($scene.file))) -ine $scene.sha256) { throw "The image has changed; attach it again for the link: $url" }
                    }
                }
            }
            # Under the queue mutex, from a FRESH read: queue-add / queue-from-prepared / the running batch change urls.txt and references.json meanwhile. A.base = the links this page last
            # synced with the file: a link in the file that is not in base was added elsewhere (kept); a link in base that left the file was removed elsewhere (a finished link: not written back).
            $finalUrls = Use-QueueMutex $workspace.Root {
                $inFile = @(if (Test-Path -LiteralPath $workspace.Queue) { Get-Content -LiteralPath $workspace.Queue -Encoding UTF8 | ForEach-Object { $_.Trim() } | Where-Object { $_ } })
                $final = $urls
                if ($null -ne $A.base) {
                    $base = @(@($A.base) | ForEach-Object { ([string]$_).Trim() } | Where-Object { $_ })
                    $final = @($urls | Where-Object { ($base -notcontains $_) -or ($inFile -contains $_) })
                    $final += @($inFile | Where-Object { ($base -notcontains $_) -and ($urls -notcontains $_) -and ($final -notcontains $_) })
                    $final = @($final | Select-Object -Unique)
                }
                $freshMap = Read-ManualReferenceMap $mapPath; $freshMap.allow_library_fallback = $false
                New-Item -ItemType Directory -Path (Split-Path $mapPath -Parent) -Force | Out-Null
                Write-FeedbackJson $mapPath $freshMap
                [IO.File]::WriteAllLines($workspace.Queue, [string[]]$final, [Text.UTF8Encoding]::new($true))
                ,$final
            }
            return @($finalUrls).Count
        }
        'pruneMap' { [void](Use-QueueMutex $workspace.Root { Remove-ManualEntriesExcept $mapPath @(if (Test-Path $workspace.Queue) { Get-Content $workspace.Queue -Encoding UTF8 | ForEach-Object { $_.Trim() } | Where-Object { $_ } }); $true }); return $true }
        'pending' { return (Get-PendingReviewCount ([string]$A.batch)) }
        'reviewBatches' {
            if (-not (Test-Path -LiteralPath $workspace.Output)) { return @() }
            # Run names may be custom; reviewing/exporting changes LastWriteTime, not the run date.
            return @(Get-ChildItem -LiteralPath $workspace.Output -Directory | Where-Object { Test-Path -LiteralPath (Join-Path $_.FullName 'results.json') } | Sort-Object CreationTimeUtc, Name -Descending | Select-Object -First 60 | ForEach-Object {
                    $rows = @(); $decided = 0
                    try { $rows = Get-Content -LiteralPath (Join-Path $_.FullName 'results.json') -Raw -Encoding UTF8 | ConvertFrom-Json } catch { Write-Verbose $_ }
                    $reviewPath = Join-Path $_.FullName 'review.json'
                    if (Test-Path -LiteralPath $reviewPath) { try { $decided = @((Get-Content -LiteralPath $reviewPath -Raw -Encoding UTF8 | ConvertFrom-Json).PSObject.Properties).Count } catch { Write-Verbose $_ } }
                    [pscustomobject]@{ name = $_.Name; path = $_.FullName; images = @($rows).Count; pending = [Math]::Max(0, @($rows).Count - $decided); exported = (Test-BatchExported $_.FullName) }
                })
        }
        'reviewItems' {
            return @(Get-BatchReview ([string]$A.batch) | ForEach-Object {
                    [pscustomobject]@{ id = $_.Id; handle = [string]$_.Row.product_handle; body = [string]$_.Row.body; image = $_.ImagePath; product = $_.ProductPath; scene = $_.ScenePath; decision = $_.Decision; review_only = [bool]$_.ReviewOnly; warning = $(if ($_.Row.PSObject.Properties['warning']) { [string]$_.Row.warning } else { '' }) }
                })
        }
        'reviewItemsMany' {
            return @(foreach ($dir in @(@($A.batches) | ForEach-Object { [string]$_ })) {
                    foreach ($i in @(Get-BatchReview $dir)) { [pscustomobject]@{ batch = $dir; run = (Split-Path $dir -Leaf); id = $i.Id; handle = [string]$i.Row.product_handle; body = [string]$i.Row.body; image = $i.ImagePath; product = $i.ProductPath; scene = $i.ScenePath; decision = $i.Decision; review_only = [bool]$i.ReviewOnly; warning = $(if ($i.Row.PSObject.Properties['warning']) { [string]$i.Row.warning } else { '' }) } }
                })
        }
        'reviewExportAll' { return (Export-ReviewedCsvMany @(@($A.batches) | ForEach-Object { [string]$_ }) $workspace.Exports) }
        'reviewDecide' { Set-BatchReviewDecision ([string]$A.batch) ([string]$A.id) ([string]$A.decision) -Reason ([string]$A.reason); return $true }
        'event' { return (ConvertTo-UiEvent ([string]$A.line) ([int]$A.index)) }
        'updateCheck' { return (& (Join-Path $root 'core/update.ps1') -Root $root -Check) }
        # Dự án (src/application/scan-store.ps1): the projects, one project with its menu and products, the used flag. Paths use "/" for the window.
        'projects' { return @(Get-ProjectList $projectsRoot | ForEach-Object { $_.dir = ([string]$_.dir).Replace('\', '/'); $_.csv = ([string]$_.csv).Replace('\', '/'); $_ }) }
        'projectRows' {
            $dir = Get-ProjectDir $projectsRoot ([string]$A.id)
            if (-not $dir) { throw 'Project not found.' }
            $summary = Get-ProjectSummary $dir
            $summary.dir = ([string]$summary.dir).Replace('\', '/'); $summary.csv = ([string]$summary.csv).Replace('\', '/')
            $ratings = Get-ReviewRatings $dir
            $rows = @(Read-ScanRows (Join-Path $dir 'products.csv') | ForEach-Object {
                    $rk = Get-ScanUrlKey ([string]$_.product_url); $rate = $(if ($ratings.ContainsKey($rk)) { [double]$ratings[$rk] } else { 0 })
                    $img = if ($_.product_image) { (Join-Path (Join-Path $dir 'images') $_.product_image).Replace('\', '/') } else { '' }
                    [pscustomobject]@{ url = [string]$_.product_url; title = [string]$_.title; collection = [string]$_.collection; reviews_count = [string]$_.reviews_count; reviews_checked_at = [string]$_.reviews_checked_at; rating = $(if ($rate -gt 0) { [Math]::Round($rate, 2) } else { $null }); star = $(if ($rate -gt 0) { Get-ReviewStarOf $rate } else { 0 }); image = $img }
                })
            $menu = @(foreach ($m in @(Read-ProjectJson (Join-Path $dir 'menu.json') @())) { $m })
            return [pscustomobject]@{ project = [pscustomobject]$summary; rows = $rows; menu = $menu }
        }
        # The export folder only (no path from the page): the one directory reviewExportAll writes to, created when missing, opened on this machine.
        'openExportDir' { New-Item -ItemType Directory -Force $workspace.Exports | Out-Null; Open-SystemPath $workspace.Exports; return [string]$workspace.Exports }
        'openPath' { $p = [string]$A.path; New-Item -ItemType Directory -Force $p -ErrorAction SilentlyContinue | Out-Null; Open-SystemPath $p; return $true }
        default { throw "Unknown command: $Cmd" }
    }
}

while ($null -ne ($line = [Console]::In.ReadLine())) {
    if (-not $line.Trim()) { continue }
    $request = $line | ConvertFrom-Json
    try { $answer = @{ id = $request.id; ok = $true; result = (Invoke-Rpc $request.cmd $request.args) } }
    catch { Write-AppError $workspace.Logs "Mac rpc $($request.cmd)" $_; $answer = @{ id = $request.id; ok = $false; error = $_.Exception.Message } }
    [Console]::Out.WriteLine('@@RPC ' + ($answer | ConvertTo-Json -Depth 8 -Compress))
    [Console]::Out.Flush()
}
