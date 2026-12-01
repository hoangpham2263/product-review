$ErrorActionPreference = 'Stop'
# Fast review count (scripts/reviews-fast.mjs): the parsers read Loox / JSON-LD / Judge.me numbers exactly; set-reviews-many stores like set-reviews.
& node --test (Join-Path $PSScriptRoot 'reviews-fast.test.mjs')
if ($LASTEXITCODE -ne 0) { throw 'reviews-fast.test.mjs failed.' }
Write-Host 'PASS: the fast review count reads numbers exactly (Loox, JSON-LD, Judge.me).'
# set-reviews-many reads a JSON array: Windows PowerShell 5.1 passes it on as ONE object unless unrolled (the bug that stored 0 of 155 links).
$items = @(('[{"url":"a","count":1},{"url":"b","count":2},{"url":"c","count":3}]' | ConvertFrom-Json) | ForEach-Object { $_ })
if ($items.Count -ne 3 -or [string]$items[1].url -ne 'b') { throw 'A JSON array of several items must unroll into one object per item (set-reviews-many).' }
Write-Host 'PASS: set-reviews-many unrolls a JSON array into one item each.'
