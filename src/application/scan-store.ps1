# Du an (project store) and Quet web: everything a web project keeps lives in workspace/projects/<id>/ so a shop is scanned once and
# then only updated:
#   project.json  {id, name, site, host, created, updated, last_scan, last_reviews_check, max_per_collection}
#   menu.json     [{name, url, products}]  the categories of the site and how many products each holds here
#   products.csv  the table Nhap hang loat reads (columns below); the queue and Chuẩn bị trước take its products by review count, fewest first
#   images/       the main image of each product
#   reviews.json  what was last seen per product link: {count, rating, source, checked_at} (only the numbers Claude reports)
#   session.json  the current scan: which links were seen / added (a merge never deletes anything)
# Plumbing only: Claude finds the products and reads the
# review numbers on the pages (docs/scan-prompt.md, docs/reviews-count-prompt.md); these functions only write what it reports.
$script:ScanColumns = @('product_url', 'product_image', 'review_images', 'sign_text', 'title', 'collection', 'reviews_count', 'reviews_checked_at')

function Get-ProjectsRoot([string]$ProjectRoot = '') {
    if (-not $ProjectRoot) { $ProjectRoot = Split-Path (Split-Path $PSScriptRoot -Parent) -Parent }
    return (Join-Path $ProjectRoot 'workspace/projects')
}
# One cell of the table: quoted, quotes doubled, one line (the import reads the file line by line).
function ConvertTo-ScanCell([string]$Value) {
    $one = (([string]$Value) -replace '\s+', ' ').Trim()
    return '"' + ($one -replace '"', '""') + '"'
}

function Read-ScanRows([string]$CsvPath) {
    if (-not (Test-Path -LiteralPath $CsvPath)) { return @() }
    $text = (Read-TextRetry $CsvPath) -replace '^﻿', ''
    $lines = @($text -split '\r?\n' | Where-Object { $_.Trim() })
    if ($lines.Count -lt 2) { return @() }
    return @($lines | ConvertFrom-Csv)
}

function Write-ScanRows([string]$CsvPath, $Rows) {
    $out = New-Object System.Collections.Generic.List[string]
    $out.Add($script:ScanColumns -join ',')
    foreach ($row in @($Rows)) {
        $out.Add((@($script:ScanColumns | ForEach-Object { $p = $row.PSObject.Properties[$_]; ConvertTo-ScanCell $(if ($p) { [string]$p.Value } else { '' }) }) -join ','))
    }
    Write-FileAtomic $CsvPath (($out -join "`r`n") + "`r`n") ([Text.UTF8Encoding]::new($true))
}

# The same product link for the same page: host in lower case, no #fragment, no trailing slash.
function Get-ScanUrlKey([string]$Url) {
    $u = ([string]$Url).Trim() -replace '#.*$', ''
    $uri = $null
    if ([Uri]::TryCreate($u, [UriKind]::Absolute, [ref]$uri)) { $u = $uri.GetLeftPart([UriPartial]::Scheme) + $uri.Host.ToLowerInvariant() + $(if (-not $uri.IsDefaultPort) { ':' + $uri.Port } else { '' }) + $uri.PathAndQuery }
    return $u.TrimEnd('/')
}

# ---- project files ----
# Several sessions can work on the same project folder (scan, review count, queue-add, a finished link marking its row used): every
# change of products.csv / reviews.json / menu.json / project.json is a read-modify-write under ONE lock per project (Use-ProjectLock), re-reading the file
# inside the lock and changing only the touched rows, and every write goes through a temp file + rename (Write-FileAtomic).
. (Join-Path $PSScriptRoot '../../core/setup/atomic-file.ps1')
function Read-ProjectJson([string]$Path, $Default = $null) {
    if (-not (Test-Path -LiteralPath $Path)) { return $Default }
    try { return ((Read-TextRetry $Path) | ConvertFrom-Json) } catch { return $Default }
}
function Write-ProjectJson([string]$Path, $Value) {
    Write-FileAtomic $Path (ConvertTo-Json -InputObject $Value -Depth 8) ([Text.UTF8Encoding]::new($false))
}
function Get-ProjectSiteHost([string]$Value) {
    $uri = $null
    if (-not [Uri]::TryCreate($Value, [UriKind]::Absolute, [ref]$uri) -or $uri.Scheme -notin @('http', 'https') -or -not $uri.Host) { return '' }
    return ($uri.Host.ToLowerInvariant() -replace '^www\.', '')
}
# dreamyvows.com -> dreamyvows-com
function Get-ProjectId([string]$SiteHost) {
    $s = ([string]$SiteHost).ToLowerInvariant() -replace '[^a-z0-9]+', '-'
    $s = $s.Trim('-')
    if ($s.Length -gt 60) { $s = $s.Substring(0, 60).Trim('-') }
    return $s
}
function Get-ProjectDir([string]$Root, [string]$Id) {
    if (-not $Id -or $Id -notmatch '^[a-z0-9][a-z0-9-]{1,60}$') { return '' }
    $dir = Join-Path $Root $Id
    if (Test-Path -LiteralPath (Join-Path $dir 'project.json')) { return $dir }
    return ''
}
function Get-Stamp { return (Get-Date).ToString('yyyy-MM-ddTHH:mm:ss') }

# Finds the project of a site or creates it (products.csv with only the header, empty menu). Returns @{ Dir; Info; New }.
function Open-Project([string]$Root, [string]$Site, [int]$Max = 20) {
    $siteHost = Get-ProjectSiteHost $Site
    if (-not $siteHost) { throw 'The site must be the shop home page link (http or https).' }
    $id = Get-ProjectId $siteHost
    $dir = Join-Path $Root $id
    $isNew = -not (Test-Path -LiteralPath (Join-Path $dir 'project.json'))
    New-Item -ItemType Directory -Force -Path (Join-Path $dir 'images') | Out-Null
    if ($isNew) {
        # two sessions opening the same new site at once: only the first creates the files (re-checked inside the lock)
        [void](Use-ProjectLock $dir {
            if (Test-Path -LiteralPath (Join-Path $dir 'project.json')) { return $false }
            $info = [ordered]@{ id = $id; name = $siteHost; site = $Site.Trim(); host = $siteHost; created = (Get-Stamp); updated = (Get-Stamp); last_scan = ''; last_reviews_check = ''; max_per_collection = $Max }
            Write-ScanRows (Join-Path $dir 'products.csv') @()
            Write-ProjectJson (Join-Path $dir 'menu.json') @()
            Write-ProjectJson (Join-Path $dir 'project.json') $info
            return $true
        })
    }
    return @{ Dir = $dir; Info = (Read-ProjectJson (Join-Path $dir 'project.json')); New = $isNew }
}
function Save-ProjectInfo([string]$Dir, $Info) { Write-ProjectJson (Join-Path $Dir 'project.json') $Info }
function Set-ProjectField([string]$Dir, [string]$Name, $Value) { [void](Use-ProjectLock $Dir { Set-ProjectFieldCore $Dir $Name $Value }) }
function Set-ProjectFieldCore([string]$Dir, [string]$Name, $Value) {
    $info = Read-ProjectJson (Join-Path $Dir 'project.json')
    if (-not $info) { return }
    $info | Add-Member NoteProperty $Name $Value -Force
    $info | Add-Member NoteProperty updated (Get-Stamp) -Force
    Save-ProjectInfo $Dir $info
}

# ---- menu ----
# Remembers a category (and its link when known).
function Update-ProjectMenu([string]$Dir, [string]$Name, [string]$Url) { [void](Use-ProjectLock $Dir { Update-ProjectMenuCore $Dir $Name $Url }) }
function Update-ProjectMenuCore([string]$Dir, [string]$Name, [string]$Url) {
    if (-not $Name) { return }
    $path = Join-Path $Dir 'menu.json'
    $menu = @(foreach ($m in @(Read-ProjectJson $path @())) { $m })
    $hit = @($menu | Where-Object { $_.name -eq $Name } | Select-Object -First 1)
    if ($hit.Count) { if ($Url -and -not $hit[0].url) { $hit[0].url = $Url } }
    else { $menu += [pscustomobject]@{ name = $Name; url = [string]$Url; products = 0 } }
    Write-ProjectJson $path $menu
}
# menu.json with the product count of every category (categories that only appear in the table are added).
function Save-ProjectMenu([string]$Dir) { return (Use-ProjectLock $Dir { Save-ProjectMenuCore $Dir }) }
function Save-ProjectMenuCore([string]$Dir) {
    $rows = @(Read-ScanRows (Join-Path $Dir 'products.csv'))
    $menu = @(foreach ($m in @(Read-ProjectJson (Join-Path $Dir 'menu.json') @())) { $m })
    $out = New-Object System.Collections.Generic.List[object]
    foreach ($m in $menu) { $out.Add([pscustomobject]@{ name = [string]$m.name; url = [string]$m.url; products = @($rows | Where-Object { $_.collection -eq $m.name }).Count }) }
    foreach ($group in @($rows | Group-Object collection)) {
        if ($group.Name -and -not @($out | Where-Object { $_.name -eq $group.Name }).Count) { $out.Add([pscustomobject]@{ name = [string]$group.Name; url = ''; products = $group.Count }) }
    }
    Write-ProjectJson (Join-Path $Dir 'menu.json') $out.ToArray()
    return $out.ToArray()
}

# ---- summaries ----
# Review statistics. Per product only the number of reviews and their AVERAGE rating are known (not how many reviews gave each star), so the star
# counts are products bucketed by the rounded average (4.6 -> 5 stars), and the overall average is weighted by each product's review count.
function Get-ReviewRatings([string]$Dir) {
    $map = @{}
    $old = Read-ProjectJson (Join-Path $Dir 'reviews.json') $null
    if ($old) {
        foreach ($p in $old.PSObject.Properties) {
            $r = 0.0
            if ([double]::TryParse(([string]$p.Value.rating).Replace(',', '.'), [Globalization.NumberStyles]::Float, [Globalization.CultureInfo]::InvariantCulture, [ref]$r) -and $r -gt 0) { $map[[string]$p.Name] = $r }
        }
    }
    return $map
}
function Get-ReviewStarOf([double]$Rating) { return [Math]::Min(5, [Math]::Max(1, [int][Math]::Round($Rating, [MidpointRounding]::AwayFromZero))) }
function Get-ReviewStats($Rows, $Ratings) {
    $stars = [ordered]@{ '1' = 0; '2' = 0; '3' = 0; '4' = 0; '5' = 0 }
    $none = 0; $unchecked = 0; $noRating = 0; $total = 0; $sum = 0.0; $rated = 0
    foreach ($row in @($Rows)) {
        if (-not [string]$row.reviews_checked_at) { $unchecked++; continue }
        $n = 0; [void][int]::TryParse(([string]$row.reviews_count).Trim(), [ref]$n)
        if ($n -le 0) { $none++; continue }
        $total += $n
        $key = Get-ScanUrlKey ([string]$row.product_url)
        if ($Ratings.ContainsKey($key)) { $r = [double]$Ratings[$key]; $stars[[string](Get-ReviewStarOf $r)]++; $sum += $r * $n; $rated += $n } else { $noRating++ }
    }
    [ordered]@{ none = $none; unchecked = $unchecked; stars = $stars; no_rating = $noRating; total_reviews = $total; average = $(if ($rated) { [Math]::Round($sum / $rated, 2) } else { $null }) }
}
function Get-ProjectSummary([string]$Dir) {
    $info = Read-ProjectJson (Join-Path $Dir 'project.json')
    $rows = @(Read-ScanRows (Join-Path $Dir 'products.csv'))
    $per = [ordered]@{}
    foreach ($group in @($rows | Group-Object collection)) { $per[[string]$group.Name] = $group.Count }
    [ordered]@{
        id = [string]$info.id; name = [string]$info.name; site = [string]$info.site; dir = $Dir; csv = (Join-Path $Dir 'products.csv')
        products = $rows.Count
        with_reviews = @($rows | Where-Object { [string]$_.reviews_checked_at }).Count
        review_stats = (Get-ReviewStats $rows (Get-ReviewRatings $Dir))
        # Chuẩn bị trước: rows of prepared.csv still "ready" (not yet taken by the queue)
        prepared = $(try { $pf = Join-Path $Dir 'prepared.csv'; if (Test-Path -LiteralPath $pf) { @(Import-Csv -LiteralPath $pf -Encoding UTF8 | Where-Object { [string]$_.status -eq 'ready' }).Count } else { 0 } } catch { 0 })
        collections = $per; created = [string]$info.created; last_scan = [string]$info.last_scan; last_reviews_check = [string]$info.last_reviews_check
        max_per_collection = $(if ($info.max_per_collection) { [int]$info.max_per_collection } else { 20 })
    }
}
function Get-ProjectList([string]$Root) {
    if (-not (Test-Path -LiteralPath $Root)) { return @() }
    return @(Get-ChildItem -LiteralPath $Root -Directory | Where-Object { Test-Path -LiteralPath (Join-Path $_.FullName 'project.json') } | Sort-Object Name | ForEach-Object { [pscustomobject](Get-ProjectSummary $_.FullName) })
}

# ---- review numbers: only what Claude reports is stored; nothing here reads or parses a page ----
# Stores the number Claude saw on the product page. Returns $false when the link is not in the project.
function Set-ProjectReviews([string]$Dir, [string]$Url, [int]$Count, [string]$Rating = '', [string]$Source = '') { return (Use-ProjectLock $Dir { Set-ProjectReviewsCore $Dir $Url $Count $Rating $Source }) }
function Set-ProjectReviewsCore([string]$Dir, [string]$Url, [int]$Count, [string]$Rating = '', [string]$Source = '') {
    $csv = Join-Path $Dir 'products.csv'
    $rows = @(Read-ScanRows $csv)
    $key = Get-ScanUrlKey $Url; $stamp = Get-Stamp; $hit = 0
    foreach ($row in $rows) {
        if ((Get-ScanUrlKey $row.product_url) -ne $key) { continue }
        # new = max(local, shop): reviews written here but not yet imported to the shop keep their local count; a higher shop number wins
        $loc = 0; [void][int]::TryParse(([string]$row.reviews_count).Trim(), [ref]$loc)
        $row | Add-Member NoteProperty reviews_count ([string][Math]::Max($loc, $Count)) -Force
        $row | Add-Member NoteProperty reviews_checked_at $stamp -Force
        $hit++
    }
    if (-not $hit) { return $false }
    Write-ScanRows $csv $rows
    $path = Join-Path $Dir 'reviews.json'
    $seen = [ordered]@{}
    $old = Read-ProjectJson $path $null
    if ($old) { foreach ($p in $old.PSObject.Properties) { $seen[$p.Name] = $p.Value } }
    $seen[$key] = [ordered]@{ count = $Count; rating = $Rating; source = $Source; checked_at = $stamp }
    Write-ProjectJson $path $seen
    Set-ProjectField $Dir 'last_reviews_check' $stamp
    return $true
}
# Batch of Set-ProjectReviews (reviews-fast.mjs, set-reviews-many): the same fields and files, ONE lock and ONE write for all numbers.
# $Items = objects {url, count, rating, source}; a count that is not a whole number >= 0 or a link that is not in the project is reported, never written.
function Set-ProjectReviewsMany([string]$Dir, $Items) { return (Use-ProjectLock $Dir { Set-ProjectReviewsManyCore $Dir @($Items) }) }
function Set-ProjectReviewsManyCore([string]$Dir, $Items) {
    $csv = Join-Path $Dir 'products.csv'
    $rows = @(Read-ScanRows $csv)
    $byKey = @{}
    foreach ($row in $rows) { $k = Get-ScanUrlKey $row.product_url; if (-not $byKey.ContainsKey($k)) { $byKey[$k] = New-Object Collections.Generic.List[object] }; $byKey[$k].Add($row) }
    $path = Join-Path $Dir 'reviews.json'
    $seen = [ordered]@{}
    $old = Read-ProjectJson $path $null
    if ($old) { foreach ($p in $old.PSObject.Properties) { $seen[$p.Name] = $p.Value } }
    $stamp = Get-Stamp; $saved = 0; $bad = @()
    foreach ($it in $Items) {
        $n = 0
        if (-not $it -or -not [int]::TryParse(([string]$it.count).Trim(), [ref]$n) -or $n -lt 0) { $bad += [string]$it.url; continue }
        $key = Get-ScanUrlKey ([string]$it.url)
        if (-not $byKey.ContainsKey($key)) { $bad += [string]$it.url; continue }
        foreach ($row in $byKey[$key]) { $loc = 0; [void][int]::TryParse(([string]$row.reviews_count).Trim(), [ref]$loc); $row | Add-Member NoteProperty reviews_count ([string][Math]::Max($loc, $n)) -Force; $row | Add-Member NoteProperty reviews_checked_at $stamp -Force }
        $seen[$key] = [ordered]@{ count = $n; rating = [string]$it.rating; source = [string]$it.source; checked_at = $stamp }
        $saved++
    }
    if ($saved) {
        Write-ScanRows $csv $rows
        Write-ProjectJson $path $seen
        Set-ProjectField $Dir 'last_reviews_check' $stamp
    }
    return [pscustomobject]@{ saved = $saved; rejected = @($bad) }
}
# Links to read next: never checked first (table order), then the oldest check.
# After the fast path (scripts/reviews-fast.mjs) the links it could not read are listed in reviews-remaining.json (written by it): the agent run then
# gets only those (the file counts only while it is fresh, under 6 hours, and some of its links are still not checked after it was written).
function Get-ReviewsTodo([string]$Dir, [int]$Limit = 0) {
    $rows = @(Read-ScanRows (Join-Path $Dir 'products.csv'))
    $never = @($rows | Where-Object { -not [string]$_.reviews_checked_at })
    $done = @($rows | Where-Object { [string]$_.reviews_checked_at } | Sort-Object { [string]$_.reviews_checked_at })
    $list = @($never) + @($done)
    $rem = Join-Path $Dir 'reviews-remaining.json'
    if (Test-Path -LiteralPath $rem) {
        try {
            $info = Get-Item -LiteralPath $rem
            if (((Get-Date) - $info.LastWriteTime).TotalHours -lt 6) {
                $keys = New-Object Collections.Generic.HashSet[string]
                foreach ($u in @([IO.File]::ReadAllText($rem).TrimStart([char]0xFEFF) | ConvertFrom-Json)) { [void]$keys.Add((Get-ScanUrlKey ([string]$u))) }
                $stampOf = $info.LastWriteTime.ToString('yyyy-MM-ddTHH:mm:ss')
                $only = @($list | Where-Object { $keys.Contains((Get-ScanUrlKey $_.product_url)) -and ((-not [string]$_.reviews_checked_at) -or ([string]$_.reviews_checked_at -lt $stampOf)) })
                if ($only.Count) { $list = $only }
            }
        } catch { }
    }
    if ($Limit -gt 0) { $list = @($list | Select-Object -First $Limit) }
    return @($list | ForEach-Object { [pscustomobject]@{ url = [string]$_.product_url; title = [string]$_.title; collection = [string]$_.collection; reviews_count = [string]$_.reviews_count; reviews_checked_at = [string]$_.reviews_checked_at } })
}

# ---- Local review counter: every finished review adds 1 to the product's reviews_count (products.csv) ----
# Called by Save-BatchResults (every run type) with the rows of a run: each row is one finished review. reviews_count goes up at once, so the product moves down
# the fewest-reviews-first order and the project stats follow; reviews_checked_at is NOT touched (it stays the date of the last real shop check).
# Each row is counted ONCE: its id is written to counted.txt in the run folder under the project lock, so a second save of the same item (Resume, re-export) adds nothing.
# 'Update review counts' (real shop numbers) never lowers it: new = max(local, shop), see Set-ProjectReviewsCore.
function Get-ProductHandle([string]$Url) { try { return ([Uri]$Url).Segments[-1].Trim('/').ToLowerInvariant() } catch { return '' } }
function Add-LocalReviewCounts($Rows, [string]$BatchDir) {
    if (-not $BatchDir -or -not (Test-Path -LiteralPath $BatchDir)) { return }
    [void](Use-FileLock (Join-Path $BatchDir 'counted.lock') { Add-LocalReviewCountsCore $Rows $BatchDir; $true })
}
function Add-LocalReviewCountsCore($Rows, [string]$BatchDir) {
    $rows = @($Rows | Where-Object { $_ -and [string]$_.product_handle })
    if (-not $rows.Count -or -not $BatchDir) { return }
    $root = $null; $d = Get-Item -LiteralPath $BatchDir -ErrorAction SilentlyContinue
    for ($i = 0; $i -lt 4 -and $d; $i++) { $d = $d.Parent; if ($d -and (Test-Path -LiteralPath (Join-Path $d.FullName 'workspace/projects'))) { $root = $d.FullName; break } }
    if (-not $root) { $root = Split-Path (Split-Path $PSScriptRoot -Parent) -Parent }
    $projects = Join-Path $root 'workspace/projects'
    $dirs = @(); if ($env:PR_PROJECT -and (Test-Path -LiteralPath (Join-Path $projects $env:PR_PROJECT))) { $dirs += (Join-Path $projects $env:PR_PROJECT) }
    $dirs += @(Get-ChildItem -LiteralPath $projects -Directory -ErrorAction SilentlyContinue | ForEach-Object { $_.FullName } | Where-Object { $dirs -notcontains $_ })
    $countedFile = Join-Path $BatchDir 'counted.txt'
    $todo = @{}   # project dir -> handle -> number of new reviews
    $newIds = New-Object Collections.Generic.List[string]
    $counted = @{}; if (Test-Path -LiteralPath $countedFile) { foreach ($l in [IO.File]::ReadAllLines($countedFile)) { if ($l.Trim()) { $counted[$l.Trim()] = $true } } }
    foreach ($r in $rows) {
        $h = ([string]$r.product_handle).ToLowerInvariant()
        $id = $h + '|' + $(if ([string]$r.photo_path) { [string]$r.photo_path } else { [string]$r.created_at + '|' + [string]$r.body })
        if ($counted.ContainsKey($id)) { continue }
        $counted[$id] = $true; $newIds.Add($id)
        foreach ($dir in $dirs) {
            if (-not $script:CountMembers) { $script:CountMembers = @{} }
            if (-not $script:CountMembers.ContainsKey($dir)) { $set = @{}; foreach ($pr in @(Read-ScanRows (Join-Path $dir 'products.csv'))) { $set[(Get-ProductHandle $pr.product_url)] = $true }; $script:CountMembers[$dir] = $set }
            if ($script:CountMembers[$dir].ContainsKey($h)) { if (-not $todo.ContainsKey($dir)) { $todo[$dir] = @{} }; $todo[$dir][$h] = 1 + [int]$todo[$dir][$h]; break }
        }
    }
    if (-not $newIds.Count) { return }
    foreach ($dir in $todo.Keys) {
        [void](Use-ProjectLock $dir {
            $csv = Join-Path $dir 'products.csv'
            $all = @(Read-ScanRows $csv)
            foreach ($row in $all) {
                $h = Get-ProductHandle $row.product_url
                if ($todo[$dir].ContainsKey($h)) { $n = 0; [void][int]::TryParse(([string]$row.reviews_count).Trim(), [ref]$n); $row | Add-Member NoteProperty reviews_count ([string]($n + $todo[$dir][$h])) -Force }
            }
            Write-ScanRows $csv $all
            $true
        })
    }
    [IO.File]::AppendAllLines($countedFile, [string[]]$newIds.ToArray())
}
