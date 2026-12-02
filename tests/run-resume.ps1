. (Join-Path $PSScriptRoot 'helpers.ps1')
$ErrorActionPreference='Stop'
$root=Split-Path $PSScriptRoot -Parent
. (Join-Path $root 'src/bootstrap.ps1')
function Assert($Value,[string]$Message){if(-not $Value){throw $Message}}
$temp=Join-Path $TestWorkspaceRoot ('resume-'+[Guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $temp|Out-Null
# Fake backend shared by both parts: image step (Complete-ProductImage) and review step (New-Review) are logged per item.
$mocks=@'
function Read-ProductInput($Item,[string]$ItemId){ [pscustomobject]@{Reference=(Join-Path $script:Batch.Refs "dl-$ItemId.png");Context=@{}} }
function Get-ReviewPhoto($ItemId,$Context){ 'review-photo' }
function New-ProductImageRequest($Reference,$ItemId,$Context,$ReviewPhoto){ [pscustomobject]@{Output=(Join-Path $script:Batch.Images "$ItemId.png");Images=@();Prompt=''} }
function Save-ProductReferenceBundle($Item,[string]$ItemId,$Context,$Request){
    $refs=Join-Path $script:Batch.Refs $ItemId;New-Item -ItemType Directory -Path $refs -Force|Out-Null
    Copy-Item -LiteralPath $script:Config.PngTemplate -Destination (Join-Path $refs '01-product.png')
    Write-FeedbackJson (Join-Path $refs 'manifest.json') ([ordered]@{item_id=$ItemId;product_url=$Item.Url;output="../../images/$ItemId.png";images=@(@{file='01-product.png';role='product';sha256=(Get-BytesHash ([IO.File]::ReadAllBytes($script:Config.PngTemplate)))})})
    [pscustomobject]@{ProductPath=(Join-Path $refs '01-product.png')}
}
function Complete-ProductImage($Request,$Context,[string]$ItemId){
    Add-Content -LiteralPath (Join-Path $script:Config.LogDir 'images.log') -Value $Request.Output
    Start-Sleep -Milliseconds 200
    Copy-Item -LiteralPath $script:Config.PngTemplate -Destination $Request.Output
}
function New-Review($Image,[string]$ItemId,$Context){
    Add-Content -LiteralPath (Join-Path $script:Config.LogDir 'reviews.log') -Value $ItemId
    if($script:Config.FailReview){throw 'simulated stop during the review'}
    Start-Sleep -Milliseconds ([int]$script:Config.ReviewMs)
    "review of $ItemId"
}
'@
try{
    $png=Join-Path $temp 'template.png';New-TestPng $png 2 2
    $mockFile=Join-Path $temp 'mocks.ps1';[IO.File]::WriteAllText($mockFile,$mocks,[Text.UTF8Encoding]::new($true))
    # ---- Part 1: real Invoke-ProductItem, local run (no result store): stopped during the review keeps the image ----
    $logs=Join-Path $temp 'p1';New-Item -ItemType Directory -Path $logs|Out-Null
    $script:Config=@{DeliveryRoot=(Join-Path $temp 'pending');ManualReferences=@{entries=@()};PngTemplate=$png;LogDir=$logs;FailReview=$true;ReviewMs=0;ImageBackend='fake'}
    . $mockFile
    $script:Batch=New-Batch (Join-Path $temp 'out1')
    $item=[pscustomobject]@{Url='https://shop.test/products/mug';Handle='mug'}
    $failed=$false;try{Invoke-ProductItem $item '001-mug'|Out-Null}catch{$failed=$true}
    Assert $failed 'Review failure was swallowed.'
    Assert (@(Get-ChildItem $script:Config.DeliveryRoot -Filter '*.json').Count -eq 1) 'The finished image was not saved when the review stopped.'
    # next run (a new batch): the image is reused, only the review runs
    $script:Batch=New-Batch (Join-Path $temp 'out1');$script:Config.FailReview=$false
    $row=Invoke-ProductItem $item '001-mug'
    Assert ((@(Get-Content (Join-Path $logs 'images.log')).Count) -eq 1) 'Resume generated the image again.'
    Assert ($row.body -eq 'review of 001-mug' -and (Test-Path -LiteralPath $row.photo_path) -and $row.photo_url -eq $row.photo_path) 'Resumed row has no image, review or local link.'
    Assert (-not $row.PSObject.Properties['stage']) 'Resumed row still carries the image-stage flag.'
    # a third call (e.g. cache kept until the link is complete) reuses image AND review
    $script:Batch=New-Batch (Join-Path $temp 'out1')
    $again=Invoke-ProductItem $item '001-mug'
    Assert ($again.body -eq $row.body -and (@(Get-Content (Join-Path $logs 'reviews.log')).Count) -eq 2) 'Finished item was redone.'
    Write-Host 'PASS part 1: stopped during review keeps the image; resume writes only the review; finished item is not redone.'

    # ---- Part 2: the real coordinator in a child process, killed mid-batch (Stop), then run again ----
    $dir=Join-Path $temp 'p2';$logs2=Join-Path $dir 'logs';New-Item -ItemType Directory -Path $logs2 -Force|Out-Null
    $list=Join-Path $dir 'urls.txt';[IO.File]::WriteAllLines($list,[string[]]@(1..6|ForEach-Object{"https://shop.test/products/p$_"}))
    $child=Join-Path $dir 'child.ps1'
    $childCode=@"
`$ErrorActionPreference='Stop'
. '$root/src/bootstrap.ps1'
. '$mockFile'
`$script:Config=@{DeliveryRoot='$dir/pending';ManualReferences=@{entries=@()};PngTemplate='$($png.Replace([char]92,[char]47))';LogDir='$logs2';FailReview=`$false;ReviewMs=2500;ImageBackend='fake'}
Invoke-BatchWorkflow '$dir' '$list' '$dir/out' 2 (@(`$script:WorkflowModuleFiles)+@('$mockFile'))
"@
    [IO.File]::WriteAllText($child,$childCode,[Text.UTF8Encoding]::new($true))
    $p=Start-Process powershell.exe -ArgumentList @('-NoProfile','-ExecutionPolicy','Bypass','-File',$child) -PassThru -WindowStyle Hidden -RedirectStandardError (Join-Path $dir 'child.err') -RedirectStandardOutput (Join-Path $dir 'child.out')
    # wait until the first pair is done and the next two are in their review, then Stop (kill the process tree)
    for($i=0;$i -lt 300 -and @(Get-Content $list|Where-Object{$_.Trim()}).Count -gt 4;$i++){Start-Sleep -Milliseconds 100}
    Start-Sleep -Milliseconds 900
    if(-not $p.HasExited){Stop-Process -Id $p.Id -Force}else{throw ("Child ended early: "+(Get-Content (Join-Path $dir "child.err") -Raw)+(Get-Content (Join-Path $dir "child.out") -Raw))}
    $p.WaitForExit()
    $left=@(Get-Content $list|Where-Object{$_.Trim()})
    $img1=@(Get-Content (Join-Path $logs2 'images.log')).Count
    Assert ($left.Count -ge 2 -and $left.Count -le 4) "Queue after Stop holds $($left.Count) links, expected the unfinished ones."
    Assert (($left|Select-Object -Unique).Count -eq $left.Count) 'Queue lost or duplicated a link.'
    $doneBefore=6-$left.Count
    $p=Start-Process powershell.exe -ArgumentList @('-NoProfile','-ExecutionPolicy','Bypass','-File',$child) -PassThru -WindowStyle Hidden -Wait
    Assert ($p.ExitCode -eq 0) "Resume run failed: exit $($p.ExitCode)."
    Assert (@(Get-Content $list|Where-Object{$_.Trim()}).Count -eq 0) 'Queue not empty after the resume run.'
    $imgLog=@(Get-Content (Join-Path $logs2 'images.log')|ForEach-Object{[IO.Path]::GetFileName($_)})
    Assert ($imgLog.Count -eq 6 -and ($imgLog|Select-Object -Unique).Count -eq 6) "Images were generated $($imgLog.Count) times for 6 links: finished or in-flight images were redone."
    $revLog=@(Get-Content (Join-Path $logs2 'reviews.log')|ForEach-Object{($_ -replace '^\d+-','')})
    foreach($n in 1..6){Assert (@($revLog|Where-Object{$_ -eq "p$n"}).Count -ge 1) "p$n never got a review."}
    $rows=@(Get-ChildItem (Join-Path $dir 'out') -Recurse -Filter results.json|ForEach-Object{@(Get-Content $_.FullName -Raw|ConvertFrom-Json)}|ForEach-Object{$_}).Count
    Assert ($rows -eq 6) "Results across the two batches hold $rows rows, expected 6 (nothing lost)."
    Write-Host "PASS part 2: Stop after $doneBefore finished left $($left.Count) queued; resume ran only those; 6 images generated once each, 6 results kept."
}finally{
    $resolved=[IO.Path]::GetFullPath($temp);$allowed=[IO.Path]::GetFullPath($TestWorkspaceRoot).TrimEnd('\')+'\'
    if($resolved.StartsWith($allowed,[StringComparison]::OrdinalIgnoreCase) -and (Split-Path $resolved -Leaf) -like 'resume-*'){Remove-Item -LiteralPath $resolved -Recurse -Force}
}
