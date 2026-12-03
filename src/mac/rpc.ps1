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
. (Join-Path $srcDir 'application/batch-import.ps1')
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
function Assert-DraftRoot([string]$Path) {
    $temp = [IO.Path]::GetFullPath([IO.Path]::GetTempPath())
    if (-not $Path -or -not [IO.Path]::GetFullPath($Path).StartsWith($temp) -or (Split-Path $Path -Leaf) -notmatch '^product-reference-[0-9a-f]{32}$') { throw 'Invalid draft.' }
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
        'rows' { return @(@($A.urls) | ForEach-Object { Get-EntryInfo $mapPath ([string]$_) }) }
        'groups' { return @(if ($A.local) { Get-SourcePhotoGroups $libraryRoot } else { Get-SourceGroupChoices $root }) }
        'sourceFiles' { return (Get-SourcePickerFiles $libraryRoot ([string]$A.group)) }
        'quotaSummary' { . (Join-Path $srcDir '../core/setup/quota.ps1'); return (Get-QuotaSummary) }
        'aiModels' { return [pscustomobject]@{ settings = (Get-AiSettings $root); models = @(Get-AiModels $root) } }
        'aiSummary' { return (Get-AiModelSummary $root) }
        'aiSettingsSet' { Set-AiSettings $root ([string]$A.model) ([string]$A.effort); return $true }
        'sourceDefault' { return (Get-DefaultSourceGroup $root) }
        'sourceDefaultSet' { Set-DefaultSourceGroup $root ([string]$A.group); return $true }
        'sourceIndexedFiles' { return @(Get-SourceIndexedFiles $libraryRoot ([string]$A.group)) }
        'sourcePick' { return @(Save-SourceGroupFiles $libraryRoot ([string]$A.group) @($A.files)) }
        'sourceLocalFiles' { return @(Get-LocalSourceFiles $libraryRoot ([string]$A.group)) }
        'reviewFolder' {
            # "+ Máy" opens this app's own library: the group used last, else workspace/source-photos.
            $group = if ($A.group) { Join-Path $libraryRoot ([string]$A.group).Normalize([Text.NormalizationForm]::FormC) } else { '' }
            return $(if ($group -and (Test-Path -LiteralPath $group)) { $group } else { $libraryRoot })
        }
        'sourceDir' { return (Get-SourcePhotoDirectory $libraryRoot ([string]$A.group)) }
        'draftOpen' {
            $temp = Join-Path ([IO.Path]::GetTempPath()) ('product-reference-' + [Guid]::NewGuid().ToString('N'))
            $draftMap = Join-Path $temp 'workspace/reference-inputs/references.json'
            New-Item -ItemType Directory -Path (Split-Path $draftMap -Parent) -Force | Out-Null
            Write-FeedbackJson $draftMap (Read-ManualReferenceMap $mapPath)
            return $temp
        }
        # Nút Dán fallback: Windows reads the clipboard itself (the browser's navigator.clipboard.read often sees no image).
        # A copied picture (screenshot, "Copy image") is saved as PNG; copied image FILES (Explorer) are returned as they are.
        'clipboardImages' {
            $dir = Join-Path $workspace.Root 'temp/mac-uploads'
            New-Item -ItemType Directory -Path $dir -Force | Out-Null
            $out = Join-Path $dir ('clipboard-' + [Guid]::NewGuid().ToString('N') + '.png')
            # Clipboard needs an STA thread: a short separate Windows PowerShell -STA process does the read.
            $script = @'
Add-Type -AssemblyName System.Windows.Forms, System.Drawing
$ext = '.png', '.jpg', '.jpeg', '.webp', '.bmp', '.gif'
if ([Windows.Forms.Clipboard]::ContainsFileDropList()) {
    [Windows.Forms.Clipboard]::GetFileDropList() | Where-Object { $ext -contains [IO.Path]::GetExtension($_).ToLowerInvariant() }
} elseif ([Windows.Forms.Clipboard]::ContainsImage()) {
    $img = [Windows.Forms.Clipboard]::GetImage(); $img.Save($args[0], [Drawing.Imaging.ImageFormat]::Png); $img.Dispose(); $args[0]
}
'@
            $tmp = Join-Path $dir ('clip-' + [Guid]::NewGuid().ToString('N') + '.ps1')
            [IO.File]::WriteAllText($tmp, $script, [Text.UTF8Encoding]::new($true))
            try { $paths = @(& powershell.exe -NoProfile -STA -ExecutionPolicy Bypass -File $tmp $out 2>$null | ForEach-Object { [string]$_ } | Where-Object { $_ -and (Test-Path -LiteralPath $_) }) }
            finally { Remove-Item -LiteralPath $tmp -Force -ErrorAction SilentlyContinue }
            return ,$paths
        }
        'draftInfo' { Assert-DraftRoot $A.root; return (Get-EntryInfo (Join-Path $A.root 'workspace/reference-inputs/references.json') ([string]$A.url)) }
        'draftAttach' {
            Assert-DraftRoot $A.root
            $url = [string]$A.url
            if ($A.role -eq 'Product' -and -not $url) { $url = 'https://local.invalid/products/manual-' + [Guid]::NewGuid().ToString('N') }
            if (-not (Test-HttpUrl $url)) { throw 'Paste a valid link before adding images.' }
            $productIndex = if ($null -ne $A.productIndex) { [int]$A.productIndex } else { -1 }
            foreach ($path in @($A.paths)) { [void](Save-ManualReference $A.root $url ([string]$path) $(if ($A.role -eq 'Product') { 'Product' } else { 'Scene' }) $productIndex) }
            return $url
        }
        'draftRemoveScene' { Assert-DraftRoot $A.root; Remove-ManualScene (Join-Path $A.root 'workspace/reference-inputs/references.json') ([string]$A.url) ([int]$A.index) ([int]$A.productIndex); return $true }
        'draftSignText' { Assert-DraftRoot $A.root; Set-ManualSignText (Join-Path $A.root 'workspace/reference-inputs/references.json') ([string]$A.url) ([int]$A.productIndex) ([string]$A.text); return $true }
        'draftClearProduct' { Assert-DraftRoot $A.root; Clear-ManualProductImage (Join-Path $A.root 'workspace/reference-inputs/references.json') ([string]$A.url) ([int]$A.productIndex); return $true }
        'draftRemoveProduct' { Assert-DraftRoot $A.root; Remove-ManualProduct (Join-Path $A.root 'workspace/reference-inputs/references.json') ([string]$A.url) ([int]$A.productIndex); return $true }
        'draftSave' {
            # Same rules as Save-ProductQueueDraft in the Windows window.
            Assert-DraftRoot $A.root
            $url = ([string]$A.url).Trim()
            if (-not (Test-HttpUrl $url)) { throw 'The product link is not valid.' }
            if ($url -in @($A.others)) { throw 'This link is already in the list.' }
            $entry = @((Read-ManualReferenceMap (Join-Path $A.root 'workspace/reference-inputs/references.json')).entries | Where-Object product_url -eq $url)
            # Under the queue mutex, like queueSave: Thêm vào hàng chờ (queue-add) may write references.json meanwhile, also while a run goes.
            [void](Use-QueueMutex $workspace.Root {
                $map = Read-ManualReferenceMap $mapPath; $map.entries = @($map.entries | Where-Object product_url -ne $url)
                New-Item -ItemType Directory -Path (Split-Path $mapPath -Parent) -Force | Out-Null
                Write-FeedbackJson $mapPath $map
                if ($entry.Count) { Copy-ManualEntry $root $url $entry[0] }
                $true
            })
            Remove-Item -LiteralPath $A.root -Recurse -Force -ErrorAction SilentlyContinue
            return (Get-EntryInfo $mapPath $url)
        }
        'draftDiscard' { Assert-DraftRoot $A.root; Remove-Item -LiteralPath $A.root -Recurse -Force -ErrorAction SilentlyContinue; return $true }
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
        # Nhập hàng loạt: problems by line, the links, and whether any row brings images (then src/import-batch.ps1 runs).
        'importParse' {
            $parsed = ConvertFrom-ProductBatch ([string]$A.text) ([string]$A.folder)
            return @{ errors = @($parsed.Errors); links = @($parsed.Rows | ForEach-Object Url | Select-Object -Unique); images = [bool]@($parsed.Rows | Where-Object { $_.Product -or @($_.Reviews).Count }).Count }
        }
        'importArchive' { $folder = Expand-ProductBatchArchive ([string]$A.path) (Split-Path -Parent ([string]$A.path)); $csv = Get-ChildItem -LiteralPath $folder -Filter *.csv -File | Sort-Object { $_.Name -ne 'products.csv' } | Select-Object -First 1; return @{ folder = $folder; text = [IO.File]::ReadAllText($csv.FullName) } }
        'importFile' { return [IO.File]::ReadAllText([string]$A.path) }
        'parseLinks' {
            $urls = @(([string]$A.text) -split '\r?\n' | ForEach-Object { $_.Trim() } | Where-Object { $_ -and -not $_.StartsWith('#') } | Select-Object -Unique)
            foreach ($url in $urls) { if (-not (Test-HttpUrl $url)) { throw "Invalid link: $url" } }
            return $urls
        }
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
