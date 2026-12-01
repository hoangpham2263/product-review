# Translate known pipeline milestones into user-facing events. Unknown/raw diagnostics stay in log files.
function ConvertTo-UiEvent([string]$Line, [int]$CurrentIndex = 0) {
    $line = ($Line -replace '\x1b\[[0-9;]*m', '').Trim()
    if (-not $line) { return }
    $event = [pscustomobject]@{ Kind = ''; Text = ''; Stage = ''; Index = $CurrentIndex; Total = 0; Done = 0; Seconds = 0; Path = ''; Rows = @(); TokensIn = 0; TokensCached = 0; TokensOut = 0; Backend = '' }
    if ($line -match '\(#(\d+)\)\s*$') { $event.Index = [int]$Matches[1] }
    if ($line -match '^Starting: (\d+) URLs') {
        $event.Kind = 'Start'; $event.Total = [int]$Matches[1]
        $event.Text = "Started creating $($event.Total) images."
    } elseif ($line -match '^\[(\d+)/(\d+)\] ') {
        $event.Kind = 'Item'; $event.Index = [int]$Matches[1]; $event.Total = [int]$Matches[2]; $event.Stage = 'Preparing'
    } elseif ($line -match '^Rows: ([\d,]+)$') {
        $event.Kind = 'Rows'; $event.Rows = @($Matches[1] -split ',' | ForEach-Object { [int]$_ })
    } elseif ($line -match '^Batch:\s*(.+)') {
        $event.Kind = 'Output'; $event.Path = $Matches[1].Trim()
    } elseif ($line -match '^\[TOKENS\] in=(\d+) cached=(\d+) out=(\d+)') {
        $event.Kind = 'Tokens'; $event.TokensIn = [long]$Matches[1]; $event.TokensCached = [long]$Matches[2]; $event.TokensOut = [long]$Matches[3]
    } elseif ($line -match '^\[AI-CALL\] (\S+)') {
        $event.Kind = 'Call'; $event.Backend = $Matches[1]
    } elseif ($line -match '^(AI model|Model AI|Review writing|Viết review): (.+)$') {
        $event.Kind = 'Info'; $event.Text = $line.Trim()
    } elseif ($line -match '^\[PRODUCT\]') {
        $event.Kind = 'Stage'; $event.Stage = 'Preparing'
    } elseif ($line -match '^\[CLASSIFY\]') {
        $event.Kind = 'Stage'; $event.Stage = 'Identifying the product'
    } elseif ($line -match '^\[MANUAL-REFERENCE\]') {
        $event.Kind='Stage';$event.Stage='Received the images you attached'
    } elseif ($line -match '^\[IMAGE\]') {
        $event.Kind = 'Stage'; $event.Stage = 'Generating the image'
    } elseif ($line -match '^\[REVIEW\]') {
        $event.Kind = 'Stage'; $event.Stage = 'Writing the review'
    } elseif ($line -match '^\[IMAGE-ATTEMPT\]\s*(\d+)/(\d+)') {
        $event.Kind='Stage';$event.Stage="Generating the image, submit $($Matches[1])/$($Matches[2])"
    } elseif ($line -match '^\[IMAGE-RETRY\]\s*(\S+)\s+(\d+)/(\d+)') {
        $event.Kind='Retry';$event.Stage="Retrying automatically, attempt $($Matches[2])/$($Matches[3])"
        $event.Text="Product $($event.Index): interrupted, retry $($Matches[2])/$($Matches[3])."
    } elseif ($line -match '^\[IMAGE-RECOVERED\]') {
        $event.Kind='Stage';$event.Stage='Checking the saved image'
    } elseif ($line -match '^\[AWAITING-REVIEW\]') {
        $event.Kind='Stage';$event.Stage='Image created'
    } elseif ($line -match '^\[DOWNLOAD-RETRY\]') {
        $event.Kind = 'Retry'; $event.Stage = 'Retrying to load the product page'
        $event.Text = "Product $($event.Index): page is slow, retrying to load it."
    } elseif ($line -match '^\[AI-CONNECTION\]') {
        $event.Kind = 'Retry'; $event.Stage = 'Connection interrupted'
        $event.Text = 'Lost the AI connection, waiting up to 60 seconds.'
    } elseif ($line -match '^\[AI-RESUMED\]') {
        $event.Kind = 'Retry'; $event.Stage = 'AI responded again'
    } elseif ($line -match '^\[AI-WAIT\] (\d+)/(\d+)s') {
        $event.Kind = 'Stage'; $event.Stage = "Waiting for AI $($Matches[1])/$($Matches[2]) s"
    } elseif ($line -match '^\[RETRY\]') {
        $event.Kind = 'Retry'; $event.Stage = 'Waiting for the service'
        $event.Text = 'The service is busy, retrying automatically.'
    } elseif ($line -match '^\[RESULT-(UPLOAD|RETRY)\]') {
        $event.Kind='Stage';$event.Stage='Uploading images to the results repo';$event.Text='Uploading images to the results repo (GitHub); the CSV only takes images that uploaded successfully.'
    } elseif ($line -match '^\[RESULT-RESUME\]') {
        $event.Kind='Stage';$event.Stage='Resuming delivery of saved images';$event.Text='Reusing the saved images and content, no AI call to generate them again.'
    } elseif ($line -match '^\[METADATA\]') {
        $event.Kind = 'Saving'; $event.Stage = 'Saving results'
    } elseif ($line -match '^\[OK\]') {
        if ($line -match '\[ITEM (\d+)\]') { $event.Index = [int]$Matches[1] }
        $event.Kind = 'Completed'; $event.Stage = 'Done'
        $event.Text = "Product $($event.Index): done."
    } elseif ($line -match '^WARNING:\s*(?:\[ITEM (\d+)\]\s*)?Failed;') {
        if ($Matches[1]) { $event.Index = [int]$Matches[1] }
        $event.Kind = 'Failed'; $event.Stage = 'Not finished'
        $event.Text = "Product $($event.Index): error, the link is kept to run again."
        if ($line -match '\[CAUSE:RESULT_CONFIG\]') {
            $event.Text='Could not reach the results repo (GitHub). Check your network; the CSV with local paths was not delivered.'
        } elseif ($line -match '\[CAUSE:RESULT_UPLOAD\]') {
            $event.Text='The image is saved but could not be uploaded to the results repo. Retry delivery to continue the upload without creating a new image.'
        } elseif ($line -match '\[CAUSE:PRODUCT_INPUT\]') {
            $event.Text = "Product $($event.Index): the attached images (original or review image) are missing or changed, attach them again."
        } elseif ($line -match '\[CAUSE:PRODUCT_TIMEOUT\]') {
            $event.Text = "Product $($event.Index): the page is too slow, try again later."
        } elseif ($line -match '\[CAUSE:PRODUCT_NETWORK\]') {
            $event.Text = "Product $($event.Index): could not open the page, check your network."
        } elseif ($line -match '\[CAUSE:PRODUCT_ACCESS\]') {
            $event.Text = "Product $($event.Index): the page blocks access, attach the product image."
        } elseif ($line -match '\[CAUSE:PRODUCT_NOT_FOUND\]') {
            $event.Text = "Product $($event.Index): product not found, check the link."
        } elseif ($line -match '\[CAUSE:PRODUCT_DOWNLOAD\]') {
            $event.Text = "Product $($event.Index): could not load the page, try again later."
        } elseif ($line -match '\[CAUSE:POLICY\]') {
            $event.Text = "Product $($event.Index): the AI refused to generate this image (it may violate a policy, no quota is used). Change the reference image, e.g. one with a real logo or brand text, then run again or use Codex."
        } elseif ($line -match '\[CAUSE:STORE_LOCKED\]') {
            $event.Text = "Product $($event.Index): the store is password protected, attach the product image."
        } elseif ($line -match '\[CAUSE:AUTH\]') {
            $event.Text = 'Not logged in to ChatGPT, open Settings.'
        } elseif ($line -match '\[CAUSE:QUOTA\]') {
            $event.Text = 'Out of quota, wait until it is granted again.'
            if($line -match 'HTTP\s+(\d{3})'){$event.Text+=" HTTP $($Matches[1])."}
            if($line -match 'Message:\s*([^;]+)'){$event.Text+=" $($Matches[1].Trim())"}
            if($line -match 'Reset:\s*([^;]+)'){$event.Text+=" Resets: $($Matches[1].Trim())."}
        } elseif ($line -match '\[CAUSE:OUTPUT_MISSING\]') {
            $event.Text = 'No PNG image received; the cause is unclear. The log and link are kept for checking.'
            if($line -match 'AI_REPLY:\s*(.+?); Details:'){$event.Text='The AI did not create an image. AI reply: '+$Matches[1]}
        } elseif ($line -match '\[CAUSE:OUTPUT_INVALID\]') {
            $event.Text = 'The PNG file is corrupt; the cause is unclear. The log and link are kept for checking.'
        } elseif ($line -match '\[CAUSE:TOOL_ERROR\]') {
            $event.Text = 'The image tool reported an error. The original error is kept in the log, the link is kept to run again.'
        } elseif ($line -match '\[CAUSE:AI_TIMEOUT\]') {
            $event.Text = 'The AI timed out, the link is kept to run again.'
        } elseif ($line -match '\[CAUSE:PROCESS_ACTIVE\]') {
            $event.Text = 'An earlier AI run has not stopped, the link is kept to avoid duplicates.'
        } elseif ($line -match '\[CAUSE:NETWORK\]') {
            $event.Text = 'No network, check your Internet and run again.'
        } elseif ($line -match '\[CAUSE:BUSY\]') {
            $event.Text = 'The service is busy, try again later.'
        } elseif ($line -match 'No product reference found|Invalid reference image URL') {
            $event.Text = "Product $($event.Index): could not read the product image, check the link."
        } elseif ($line -match 'Image technical validation failed') {
            $event.Text="Product $($event.Index): the image file is corrupt, the link is kept to run again."
        }
    } elseif ($line -match '^Done: (\d+)/(\d+) exported in (\d+)s') {
        $event.Kind = 'Summary'; $event.Done = [int]$Matches[1]; $event.Total = [int]$Matches[2]; $event.Seconds = [int]$Matches[3]
        $event.Text = "Done $($event.Done)/$($event.Total) images."
    } elseif ($line -match '^WARNING: Invalid') {
        $event.Kind = 'Warning'; $event.Text = 'Some links are invalid.'
    } elseif ($line -match '^No product URLs') {
        $event.Kind = 'Warning'; $event.Text = 'No product links to process.'
    }
    if ($event.Kind) { return $event }
}
