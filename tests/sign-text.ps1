. (Join-Path $PSScriptRoot 'helpers.ps1')
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
. (Join-Path $root 'src/bootstrap.ps1')
function Assert($Value, [string]$Message) { if (-not $Value) { throw $Message } }
# The sign wording rule (data/image-prompts/snippets/sign-exact.txt) fills every placeholder; free content when there is no typed wording.
$rule = Get-SignWordingRule 'Bar | The Copper Lounge' 2 'the product text and rule 6'
Assert ($rule -match 'exactly these 2 line\(s\)' -and $rule -match '"Bar", "The Copper Lounge"' -and $rule -match 'rule 6' -and $rule -notmatch '\{\{') 'The sign wording rule must fill every placeholder of the template.'
Assert ((Get-SignWordingRule '') -eq '') 'No sign_text must give no sign wording rule.'
Assert ((Get-FreeSignWordingRule 2) -match 'VARIETY IS WANTED' -and (Get-FreeSignWordingRule 2) -notmatch '\{\{') 'The free sign content text must be filled.'
'sign-text OK'
