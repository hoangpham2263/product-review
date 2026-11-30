$ErrorActionPreference = 'Stop'
# Fast review count (scripts/reviews-fast.mjs): the parsers read Loox / JSON-LD / Judge.me numbers exactly; set-reviews-many stores like set-reviews.
& node --test (Join-Path $PSScriptRoot 'reviews-fast.test.mjs')
if ($LASTEXITCODE -ne 0) { throw 'reviews-fast.test.mjs failed.' }
Write-Host 'PASS: the fast review count reads numbers exactly (Loox, JSON-LD, Judge.me).'
