# Dry run, NO AI call: prints the image prompt assembled from data/image-prompts/ for fake contexts of each module
# (worn, surface, furniture-floor, wall-mounted, sign-lit), optionally next to the OLD prompt of a git revision for a size comparison.
#   powershell -File src/tools/render-image-prompt.ps1 [-Module auto|worn|surface|furniture-floor|wall-mounted|sign-lit|all] [-Out <folder>] [-SignText 'A | B'] [-OldTree <checkout of an older revision>]
# -Out writes one <module>.txt per module; without -Out the prompt is printed. -OldTree renders the OLD builder of that checkout instead (for the size / diff comparison).
param([string]$Module = 'all', [string]$Out = '', [string]$SignText = '', [string]$OldTree = '')
$ErrorActionPreference = 'Stop'
$root = Split-Path (Split-Path $PSScriptRoot -Parent) -Parent

$fake = [ordered]@{
    'worn'            = [pscustomobject]@{ product = 'bib apron'; presentation = 'worn'; details = 'Black bib, neck strap, front pockets'; category_key = 'aprons'; existing_profile = 'apron'; source_categories = @('aprons') }
    'surface'         = [pscustomobject]@{ product = 'wedding guest book'; presentation = 'placed'; details = 'Linen cover, gold foil title, ribbon bookmark'; category_key = 'guest-books'; existing_profile = 'custom'; source_categories = @('guest-books'); lettered = $true; sample_text = 'Your Husband & Your Wife | Your Wedding Date' }
    'furniture-floor' = [pscustomobject]@{ product = 'live edge dining table'; presentation = 'placed'; details = 'Slab top, two forked legs'; category_key = 'dining-tables'; existing_profile = 'custom'; source_categories = @('dining-tables') }
    'wall-mounted'    = [pscustomobject]@{ product = 'wall mounted coat rack'; presentation = 'placed'; details = 'Oak rail, five brass hooks'; category_key = 'wall-coat-racks'; existing_profile = 'custom'; source_categories = @('wall-coat-racks') }
    'sign-lit'        = [pscustomobject]@{ product = 'custom neon name sign'; presentation = 'placed'; details = 'Pink neon script, clear acrylic backing, hanging chain'; category_key = 'neon-signs'; existing_profile = 'custom'; source_categories = @('neon-signs'); lettered = $true; sample_text = 'Your Name' }
}
$modules = if ($Module -eq 'all') { @($fake.Keys) } else { @($Module) }

function Invoke-OldPrompt($Context) {
    . (Join-Path $OldTree 'src/bootstrap.ps1')
    $script:Batch = @{ Images = $env:TEMP }; $script:Config = @{ ActiveScene = $(if ($SignText) { [pscustomobject]@{ sign_text = $SignText } } else { $null }); ActiveProductUrl = '' }
    function Get-ImageFeedbackGuidance { '' }
    function Get-ImageLessonGuidance { [pscustomobject]@{ Prompt = '' } }
    return [pscustomobject]@{ Module = 'old'; Text = (New-ProductImageRequest 'product.png' 'x' $Context 'review.png' 'codex').Prompt }
}

function Invoke-NewPrompt($Context, [string]$Mod) {
    . (Join-Path $root 'src/bootstrap.ps1')
    $script:Batch = @{ Images = $env:TEMP }; $script:Config = @{ ActiveScene = $(if ($SignText) { [pscustomobject]@{ sign_text = $SignText } } else { $null }); ActiveProductUrl = '' }
    function Get-ImageFeedbackGuidance { '' }
    function Get-ImageLessonGuidance { [pscustomobject]@{ Prompt = '' } }
    $m = if ($Mod -eq 'auto') { Get-ImagePromptModule $Context } else { $Mod }
    $rules = Get-ReviewProductRules 2
    $note = "Automatic text note on image 2 (it may be wrong; wherever it differs from image 2, follow image 2): $($Context.details)"
    $brand = Expand-ImagePromptText (Read-ImagePromptFile 'snippets/brand-preserve.txt') @{ PRODUCT_IMAGE = '2' }
    $sign = Get-ItemSignRule $SignText $Context 2 'the product text and rule 6'
    return [pscustomobject]@{ Module = $m; Text = (Build-ImageEditPrompt $Context 2 $rules $note $brand $sign $m) }
}

New-Item -ItemType Directory -Force $(if ($Out) { $Out } else { $env:TEMP }) | Out-Null
foreach ($name in $modules) {
    $ctx = if ($fake.Contains($name)) { $fake[$name] } else { $fake['surface'] }
    $r = if ($OldTree) { Invoke-OldPrompt $ctx } else { Invoke-NewPrompt $ctx $name }
    if ($Out) {
        [IO.File]::WriteAllText((Join-Path $Out "$name.$(if ($OldTree) { 'old' } else { 'new' }).txt"), $r.Text, [Text.UTF8Encoding]::new($false))
        Write-Host ("{0,-16} {2} {1,6} chars" -f $name, $r.Text.Length, $(if ($OldTree) { 'old' } else { 'new' }))
    } else { Write-Host "===== $name (module $($r.Module)) ====="; Write-Host $r.Text }
}
