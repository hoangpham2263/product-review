# Result images go to the GitHub repo hoangpham2263/product-review-results through the product-review-api Worker
# (worker/ at the repo root), which holds the GitHub token: the app needs no password. PR_RESULTS_API points tests
# at a local stand-in.
$script:ResultsApiUrl = 'https://product-review-api.hoangpham2263.workers.dev'

function Get-ResultStore {
    $url = if ($env:PR_RESULTS_API) { $env:PR_RESULTS_API } else { $script:ResultsApiUrl }
    return @{ ApiUrl = $url.TrimEnd('/') }
}

function Assert-ResultStoreReady {
    $store=$script:Config.Results
    if(-not $store){throw '[CAUSE:RESULT_CONFIG] No results repo to export public links.'}
    try{
        $status=Invoke-RestMethod -Uri "$($store.ApiUrl)/api/status" -TimeoutSec 30
        if(-not $status.ok){throw '[CAUSE:RESULT_CONFIG] The GitHub results repo is not ready.'}
    }catch{
        if($_.Exception.Message -match '\[CAUSE:RESULT_CONFIG\]'){throw}
        throw '[CAUSE:RESULT_CONFIG] Could not check the results repo. Check your network connection before running.'
    }
}

# Upload one PNG and return its public link for the CSV.
function Publish-ResultImage([string]$Path, [string]$BatchId, [string]$Product) {
    $store = $script:Config.Results
    if(-not $store){throw '[CAUSE:RESULT_CONFIG] No results repo yet.'}
    $query = 'batch={0}&name={1}&product={2}' -f [Uri]::EscapeDataString($BatchId), [Uri]::EscapeDataString([IO.Path]::GetFileName($Path)), [Uri]::EscapeDataString($Product)
    $bytes=[IO.File]::ReadAllBytes($Path)
    for($attempt=1;$attempt -le 3;$attempt++){
        $tag=if($script:ResultUploadIndex){"  (#$script:ResultUploadIndex)"}else{''}
        Write-Host "  [RESULT-UPLOAD] $attempt/3$tag" -ForegroundColor Cyan
        try{
            $result=Invoke-RestMethod -Uri "$($store.ApiUrl)/api/images?$query" -Method Post -ContentType 'image/png' -Body $bytes -TimeoutSec 120
            $uri=$null
            if(-not [Uri]::TryCreate([string]$result.url,[UriKind]::Absolute,[ref]$uri) -or $uri.Scheme -ne 'https' -or -not $uri.Host){throw '[CAUSE:RESULT_UPLOAD] The server did not return a public HTTPS image link.'}
            return [string]$result.url
        }catch{
            $code=0
            if($_.Exception.Response){try{$code=[int]$_.Exception.Response.StatusCode}catch{}}
            if($_.Exception.Message -match '\[CAUSE:RESULT_UPLOAD\]'){throw}
            if($attempt -eq 3 -or ($code -ge 400 -and $code -lt 500 -and $code -notin @(408,409,429))){throw "[CAUSE:RESULT_UPLOAD] Uploading the image to the results repo did not succeed (HTTP $code). The image is saved; retry delivery to continue the upload without creating a new image."}
            Write-Host "  [RESULT-RETRY] $($attempt+1)/3 HTTP $code$tag" -ForegroundColor Cyan
            Start-Sleep -Seconds $attempt
        }
    }
}
