# Step 2: create the image. The request (prompt + images) is built here without AI, the same for every image AI
# (Codex): what only Codex needs (the file to save) is added by core/ai. Then one image AI call, retried
# only for a lost connection, a timeout or a busy service. Visual review belongs to the user.
#
# Every prompt has the same layout: TASK, then numbered STEPS (base photo, product, placement, keep, output).
# Product fidelity lives once in Get-ReviewProductRules (src/image/product-rules.ps1); this file only says where things go.

# Image 1 is the review photo the user attached, image 2 the product. Flow deliberately stays unbranded because it
# has refused logo replacement prompts; Codex can preserve product marks and fill a buyer-logo placeholder safely.
function New-ProductImageRequest([string]$Reference, [string]$ItemId, $Context, [string]$ReviewPhoto, [ValidateSet('codex', 'flow')][string]$ImageEngine = 'codex') {
    $output = Join-Path $script:Batch.Images "$ItemId.png"
    $images = @($ReviewPhoto, $Reference)
    $productIndex = 2
    $customLogo = $Context.PSObject.Properties['custom_logo'] -and $Context.custom_logo -eq $true
    $vars = @{ PRODUCT_IMAGE = [string]$productIndex; LOGO_PLACEHOLDER = $(if ($Context.logo_placeholder) { ' ("' + $Context.logo_placeholder + '")' } else { '' }) }
    $brandInstruction = if ($ImageEngine -eq 'flow') {
        # Google Flow has refused prompts that replace a real mark with a made-up one, so this path stays neutral.
        Read-ImagePromptFile 'snippets/brand-flow.txt'
    } elseif ($customLogo) {
        Expand-ImagePromptText (Read-ImagePromptFile 'snippets/custom-logo-worn.txt') $vars
    } else {
        Expand-ImagePromptText (Read-ImagePromptFile 'snippets/brand-preserve.txt') $vars
    }
    $coreRules = Get-ReviewProductRules $productIndex
    # Optional per-scene wording for a made-to-order lettered product (references.json scene.sign_text; " | " = line break). Without it a
    # lettered product gets the free-content text (varied wording / font / emblem), see data/image-prompts/snippets/sign-free.txt.
    $signText = if ($script:Config.ActiveScene -and $script:Config.ActiveScene.PSObject.Properties['sign_text']) { [string]$script:Config.ActiveScene.sign_text } else { '' }
    $signRule = Get-ItemSignRule $signText $Context $productIndex 'the product text and rule 6'
    $textNote = "Automatic text note on image $productIndex (it may be wrong; wherever it differs from image $productIndex, follow image $productIndex): $($context.details)"
    # The ONE shared prompt: core + presentation module + family snippets (src/domain/image-prompt.ps1, files in data/image-prompts/).
    $promptText = Build-ImageEditPrompt $Context $productIndex $coreRules $textNote $brandInstruction $signRule
    $promptText += "`n" + (Get-ImageFeedbackGuidance $Context $script:Config.ActiveProductUrl)
    # The same condensed lesson block + Buttons sentence the Flow / Antigravity prompt gets (Get-ImageLessonGuidance); nothing is added when no lesson applies.
    $lessonText = (Get-ImageLessonGuidance $Context ([string]$script:Config.ActiveProductUrl)).Prompt
    if ($lessonText) { $promptText += "`n" + $lessonText }
    return [pscustomobject]@{ Images = $images; Prompt = $promptText; Output = $output }
}

# One image AI call, the same request for every AI; a retry sends it again as it is.
function Invoke-ImageGeneration($Request, [string]$ItemId, [int]$Attempt) {
    $logName = if ($Attempt -eq 1) { "$ItemId-image.txt" } else { "$ItemId-image-retry-$Attempt.txt" }
    # Previous attempts are archived; a no-op AI call must not pass on a stale output.
    if(Test-Path -LiteralPath $Request.Output){Remove-Item -LiteralPath $Request.Output -Force}
    $reply = ''
    $callStarted = (Get-Date).AddSeconds(-5)
    try {
        $reply = Invoke-AI $Request.Prompt @($Request.Images) (Join-Path $script:Batch.Logs $logName) 'image' $Request.Output
    } catch {
        # A timed-out call may already have delivered the image. Validate it before spending another image request;
        # a missing final reply does not mean the image is missing.
        if($_.Exception.Message -match '\[CAUSE:(AI_TIMEOUT|NETWORK|BUSY)\]' -and
            (Test-Path -LiteralPath $Request.Output)) {
            Write-Host '  [IMAGE-RECOVERED] Saved image found after interruption; checking it before any new request.' -ForegroundColor Yellow
            [IO.File]::WriteAllText((Join-Path $script:Batch.Logs "$ItemId-recovered-$Attempt.txt"),$_.Exception.Message)
        } else { throw }
    }
    try{Assert-GeneratedImage $Request.Output}
    catch{
        $validationError=$_.Exception.Message
        $trace=Join-Path $script:Batch.Logs "$logName.console.log"
        # Codex may have generated the image but been denied saving it into the batch (sandbox permission race):
        # take this job's own PNG (thread id from its trace) from Codex's generated_images and go on as normal.
        if(-not (Test-Path -LiteralPath $Request.Output)){
            $saved=''
            try{$saved=Find-CodexGeneratedImage $trace $callStarted}catch{}
            if($saved){
                Copy-Item -LiteralPath $saved -Destination $Request.Output -Force
                Write-Host "  [IMAGE-RECOVERED] Codex could not save into the batch; copied its generated image: $saved" -ForegroundColor Yellow
                [IO.File]::WriteAllText((Join-Path $script:Batch.Logs "$ItemId-recovered-from-codex-$Attempt.txt"),$saved)
                try{Assert-GeneratedImage $Request.Output; return $reply}catch{$validationError=$_.Exception.Message}
            }
        }
        $toolFailure=Get-CodexToolFailure $trace
        if($toolFailure){throw "$($toolFailure.Detail); Details: $trace"}
        if(-not (Test-Path -LiteralPath $Request.Output)){
            $replyInfo=([string]$reply).Trim() -replace '[\r\n]+',' '
            if($replyInfo){
                if($replyInfo.Length -gt 600){$replyInfo=$replyInfo.Substring(0,600)+'…'}
                throw "Output image not found; the AI replied but did not create a PNG, and there is no evidence of a tool error. [CAUSE:OUTPUT_MISSING] AI_REPLY: $replyInfo; Details: $trace"
            }
            throw "Output image not found; the cause is unclear, and there is no evidence of a tool error. [CAUSE:OUTPUT_MISSING] Details: $trace"
        }
        throw "$validationError The cause is unclear, and there is no evidence of a tool error. [CAUSE:OUTPUT_INVALID] Details: $trace"
    }
    return $reply
}

# Deliver the first technically valid result.
function Complete-ProductImage($Request, $Context, [string]$ItemId) {
    $output = $Request.Output
    Write-Host '  [IMAGE] Creating one complete scene...' -ForegroundColor Cyan
    $maxAttempts=3
    if($script:Config -and $script:Config.ContainsKey('ImageSubmissionAttempts')){$maxAttempts=[Math]::Max(1,[Math]::Min(5,[int]$script:Config.ImageSubmissionAttempts))}
    for ($attempt = 1; $attempt -le $maxAttempts; $attempt++) {
        Write-Host "  [IMAGE-ATTEMPT] $attempt/$maxAttempts" -ForegroundColor Cyan
        try{$reply = Invoke-ImageGeneration $Request $ItemId $attempt}
        catch{
            if($_.Exception.Message -notmatch '\[CAUSE:(AI_TIMEOUT|NETWORK|BUSY)\]' -or $attempt -eq $maxAttempts){throw}
            $cause=$Matches[1]
            # Kept so a retried failure can still be looked into.
            [IO.File]::WriteAllText((Join-Path $script:Batch.Logs "$ItemId-attempt-$attempt-error.txt"),$_.Exception.Message,[Text.UTF8Encoding]::new($false))
            if(Test-Path -LiteralPath $Request.Output){Copy-Item -LiteralPath $Request.Output -Destination (Join-Path $script:Batch.Logs "$ItemId-attempt-$attempt-generated.png") -Force}
            Write-Host "  [IMAGE-RETRY] $cause $($attempt+1)/$maxAttempts" -ForegroundColor Yellow
            $delay=3;if($script:Config.ContainsKey('AiRetryDelaySeconds')){$delay=[Math]::Max(0,[int]$script:Config.AiRetryDelaySeconds)}
            if($delay){Start-Sleep -Seconds $delay}
            continue
        }
        Assert-GeneratedImage $output
        # Sign products: the reply ends with 'SIGN SHOWS: <wording> | <emblem>' (sign-lit module); kept per item for the review text (03-write-review.ps1). No line = no file.
        $shows = [regex]::Match([string]$reply, '(?im)^\s*SIGN SHOWS:\s*(.+?)\s*$')
        $showsFile = Join-Path $script:Batch.Logs "$ItemId-sign-shows.txt"
        Remove-Item -LiteralPath $showsFile -Force -ErrorAction SilentlyContinue
        if ($shows.Success) { [IO.File]::WriteAllText($showsFile, $shows.Groups[1].Value.Trim(), [Text.UTF8Encoding]::new($false)) }
        # Only verified PNG delivery permits deleting this attempt's console trace.
        $logName=if($attempt -eq 1){"$ItemId-image.txt"}else{"$ItemId-image-retry-$attempt.txt"}
        Remove-Item -LiteralPath (Join-Path $script:Batch.Logs "$logName.console.log") -Force -ErrorAction SilentlyContinue
        $status=[ordered]@{status='awaiting_user_review';ai_image_qa_performed=$false;generation_attempt=$attempt;output=$output}
        [IO.File]::WriteAllText((Join-Path $script:Batch.Logs "$ItemId-review-status.json"),($status|ConvertTo-Json),[Text.UTF8Encoding]::new($false))
        Write-Host '  [AWAITING-REVIEW] Image ready for user review.' -ForegroundColor Cyan
        return $reply
    }
}
