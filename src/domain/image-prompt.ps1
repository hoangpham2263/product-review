# The image-request prompt, assembled from editable text files (data/image-prompts/), ONE set for every project and every image AI:
#   L1 core.txt                  always (task, immutable base photo, product authority, KEEP block, output rules)
#   L2 modules/<module>.txt      by presentation: worn | surface (also the safe fallback) | furniture-floor | wall-mounted | sign-lit
#   L3 snippets/<name>.txt       small family texts appended only when they match (dining seating, low table, custom logo, sign wording, brand line)
# The code only picks the files and fills {{PLACEHOLDERS}}; the rules live in the files. Used by the Codex / Antigravity builder
# (workflow/steps/02-create-image.ps1) and the Claude (Flow) condensed prompt (agent.ps1 through Get-ItemSignRule in domain/sign-wording.ps1).
$script:ImagePromptDir = Join-Path $PSScriptRoot '../../data/image-prompts'

function Read-ImagePromptFile([string]$Relative) {
    $text = [IO.File]::ReadAllText((Join-Path $script:ImagePromptDir $Relative), [Text.Encoding]::UTF8)
    return ($text -replace "`r`n", "`n").TrimEnd()
}

function Expand-ImagePromptText([string]$Text, [hashtable]$Values) {
    foreach ($key in $Values.Keys) { $Text = $Text.Replace('{{' + $key + '}}', [string]$Values[$key]) }
    return $Text
}

# Presentation module of one product context: only from the classification the context step already made
# (presentation, category keys, product name, lettered flag). Anything unclear = surface, the safe fallback.
# The one getter of the session's Prompt type (Settings > Run, run-settings.json promptModule of THIS session's workspace): 'auto' or a module id.
function Get-PromptTypeSetting {
    $ws = if ($env:PR_WORKSPACE) { $env:PR_WORKSPACE } else { Join-Path $PSScriptRoot '../../workspace' }
    try {
        $v = [string](Get-Content -LiteralPath (Join-Path $ws 'config/run-settings.json') -Raw -Encoding UTF8 | ConvertFrom-Json).promptModule
        if ($v -in @('worn', 'surface', 'furniture-floor', 'wall-mounted', 'sign-lit')) { return $v }
    } catch { }
    return 'auto'
}

function Get-ImagePromptModule($Context) {
    $forced = Get-PromptTypeSetting
    if ($forced -ne 'auto') { return $forced }
    $presentation = if ($Context -and $Context.PSObject.Properties['presentation']) { [string]$Context.presentation } else { '' }
    if (-not $presentation -or $presentation -eq 'worn') { return 'worn' }
    $words = @([string]$Context.product, [string]$Context.category_key, [string]$Context.existing_profile) + @($Context.source_categories | ForEach-Object { [string]$_ })
    $text = ($words -join ' ').ToLowerInvariant()
    if ($text -match '\b(neon|led[- ]?sign|light[- ]?sign|lightbox|marquee)\b|neon-?signs?|lit[- ]sign') { return 'sign-lit' }
    if ($text -match 'wall[- ]?(mounted|desk|shelf|shelves|rack|art|hanging|hook)|coat[- ]?rack|hat[- ]?rack|mirror|poster|canvas|wall-art|wall-decor|picture[- ]?frame|floating[- ]?shelf') { return 'wall-mounted' }
    if ($text -match 'table|desk|chair|stool|bench|sofa|couch|bed\b|dresser|cabinet|shelf|shelves|bookcase|rack|wardrobe|nightstand|furniture') { return 'furniture-floor' }
    return 'surface'
}

function Get-ImagePromptSnippetNames($Context) {
    $names = @()
    $cats = @($Context.source_categories | ForEach-Object { [string]$_ })
    if ('dining-tables' -in $cats) { $names += 'dining-seating' }
    if (@($cats | Where-Object { $_ -match '^coffee-tables?$' }).Count) { $names += 'low-table-seating' }
    return $names
}

# 'similar' (default): a sign is designed anew inside the style family of the listing; 'same': only the text changes (Settings > Run, signDesign).
function Get-SignDesignSetting {
    $ws = if ($env:PR_WORKSPACE) { $env:PR_WORKSPACE } else { Join-Path $PSScriptRoot '../../workspace' }
    try { if ([string](Get-Content -LiteralPath (Join-Path $ws 'config/run-settings.json') -Raw -Encoding UTF8 | ConvertFrom-Json).signDesign -eq 'same') { return 'same' } } catch { }
    return 'similar'
}

# Splits a module file into its BASE and PLACE sections ("## BASE" / "## PLACE").
function Read-ImagePromptModule([string]$Module) {
    $text = Read-ImagePromptFile "modules/$Module.txt"
    $m = [regex]::Match($text, '(?s)^## BASE\n(?<base>.*?)\n## PLACE\n(?<place>.*)$')
    if (-not $m.Success) { throw "Image prompt module $Module.txt needs a '## BASE' and a '## PLACE' section." }
    return [pscustomobject]@{ Base = $m.Groups['base'].Value.Trim(); Place = $m.Groups['place'].Value.Trim() }
}

# The whole request text (without the lesson / feedback blocks the caller appends).
# $SignRule: ready sign text from Get-ItemSignRule ('' when the product is not lettered); $Brand: the brand line slot.
function Build-ImageEditPrompt($Context, [int]$ProductIndex, [string]$CoreRules, [string]$TextNote, [string]$Brand, [string]$SignRule = '', [string]$Module = 'auto') {
    if ($Module -eq 'auto') { $Module = Get-ImagePromptModule $Context }
    Write-Host "  [PROMPT] Prompt: $Module"
    $part = Read-ImagePromptModule $Module
    $vars = @{ PRODUCT_IMAGE = [string]$ProductIndex }
    $place = $part.Place
    $snippets = New-Object System.Collections.Generic.List[string]
    foreach ($name in @(Get-ImagePromptSnippetNames $Context)) { $snippets.Add((Expand-ImagePromptText (Read-ImagePromptFile "snippets/$name.txt") $vars)) }
    if ($Module -eq 'sign-lit') {
        $content = if ($SignRule) { $SignRule } else { Expand-ImagePromptText (Read-ImagePromptFile 'snippets/sign-free.txt') $vars }
        $vars.SIGN_CONTENT = ($content -replace '\s*\n\s*', ' ')
        $similar = (Get-SignDesignSetting) -eq 'similar'
        $vars.SIGN_FIDELITY = Expand-ImagePromptText (Read-ImagePromptFile $(if ($similar) { 'snippets/sign-fidelity-similar.txt' } else { 'snippets/sign-fidelity-same.txt' })) $vars
        if ($similar) {
            $CoreRules = Expand-ImagePromptText (Read-ImagePromptFile 'snippets/sign-style-rules.txt') $vars
            $TextNote = "Automatic text note on image $ProductIndex (it describes the listing's example sign; its artwork and wording are NOT to be copied): $($Context.details)"
            $vars.AUTHORITY = "IMAGE $ProductIndex IS THE AUTHORITY FOR THE SIGN'S STYLE FAMILY (not its exact artwork); follow the STYLE FAMILY RULES below."
        }
        $Brand = Expand-ImagePromptText (Read-ImagePromptFile 'snippets/brand-sign.txt') $vars
    } elseif ($SignRule) {
        $snippets.Add($SignRule)
        $Brand = Expand-ImagePromptText (Read-ImagePromptFile 'snippets/brand-sign.txt') $vars
    }
    $presentation = if ($Module -ne 'worn' -and $Context.presentation) { " Presentation: $($Context.presentation)." } else { '' }
    $vars.PRODUCT = [string]$Context.product
    $vars.PRESENTATION_LINE = $presentation
    $vars.MODULE_BASE = Expand-ImagePromptText $part.Base $vars
    $vars.MODULE_PLACE = Expand-ImagePromptText $place $vars
    $vars.TEXT_NOTE = $TextNote
    $vars.CORE_RULES = $CoreRules
    $vars.BRAND = $Brand
    if (-not $vars.ContainsKey('AUTHORITY')) { $vars.AUTHORITY = "IMAGE $ProductIndex IS THE ONLY AUTHORITY FOR THE PRODUCT; follow the CORE PRODUCT RULES below." }
    $vars.PROPS_EXTRA = if ($Module -eq 'worn') { '' } else { ' ' + (Read-ImagePromptFile 'snippets/props-extra.txt') }
    $vars.SCALE = if ($Module -eq 'worn') { '' } else { Read-ImagePromptFile 'snippets/scale.txt' }
    $vars.SNIPPETS = if ($snippets.Count) { ($snippets -join "`n") + "`n" } else { '' }
    $text = Expand-ImagePromptText (Read-ImagePromptFile 'core.txt') $vars
    return ($text -replace '\n{3,}', "`n`n")
}
