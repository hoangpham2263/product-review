. (Join-Path $PSScriptRoot 'helpers.ps1')
$ErrorActionPreference='Stop'
$root=Split-Path $PSScriptRoot -Parent
. (Join-Path $root 'src/bootstrap.ps1')
function Assert($Value,[string]$Message){if(-not $Value){throw $Message}}
$temp=Join-Path $TestWorkspaceRoot ('threads-'+[Guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $temp|Out-Null
$server=$null
try{
    # Fixture worker module: a fake backend per item (1.5 s), the real Invoke-BatchWorkflow coordinator, the real Invoke-MuseImage for 'muse'.
    $fixture=Join-Path $temp 'worker.ps1'
    $code=@'
function Invoke-ProductItem($Item,[string]$ItemId){
    $started=[DateTime]::UtcNow.Ticks
    $image=Join-Path $script:Batch.Images "$ItemId.png"
    if($script:Config.ImageBackend -eq 'muse'){ Invoke-MuseImage 'test' @() $image | Out-Null }
    else { Start-Sleep -Milliseconds 1500; Copy-Item -LiteralPath $script:Config.PngTemplate -Destination $image }
    [IO.File]::WriteAllText((Join-Path $script:Config.TimesDir "$ItemId.txt"),"$started $([DateTime]::UtcNow.Ticks)")
    [pscustomobject]@{product_handle=$Item.Handle;rating='';author='';email='';body='ok';created_at='';verified_purchase='true';photo_url=$image.Replace([char]92,[char]47);photo_path=$image.Replace([char]92,[char]47)}
}
'@
    [IO.File]::WriteAllText($fixture,$code,[Text.UTF8Encoding]::new($true))
    $png=Join-Path $temp 'template.png';New-TestPng $png 2 2
    $portFile=Join-Path $temp 'port.txt';$stats=Join-Path $temp 'stats.json'
    $server=Start-Process node -ArgumentList @((Join-Path $PSScriptRoot 'fake-muse-server.mjs'),'1500',$portFile,$stats) -PassThru -WindowStyle Hidden
    for($i=0;$i -lt 50 -and -not (Test-Path $portFile);$i++){Start-Sleep -Milliseconds 100}
    Assert (Test-Path $portFile) 'Fake Muse server did not start.'
    $env:MUSE_ROUTER_BASE='http://127.0.0.1:'+(Get-Content $portFile -Raw).Trim();$env:MUSE_ROUTER_KEY='test-key'
    $peaks=@{}
    foreach($case in @(@('muse',4,8),@('muse',8,16),@('codex',4,8),@('codex',8,16))){
        $backend,$threads,$count=$case
        $dir=Join-Path $temp "$backend-$threads";$times=Join-Path $dir 'times';New-Item -ItemType Directory -Path $times -Force|Out-Null
        $script:Config=@{ImageBackend=$(if($backend -eq 'muse'){'muse'}else{'fake-codex'});TimesDir=$times;PngTemplate=$png}
        $list=Join-Path $dir 'urls.txt';[IO.File]::WriteAllLines($list,[string[]]@(1..$count|ForEach-Object{"https://shop.test/products/p$_"}))
        Invoke-BatchWorkflow $dir $list (Join-Path $dir 'out') $threads (@($script:WorkflowModuleFiles)+@($fixture))
        $spans=@(Get-ChildItem $times -Filter '*.txt'|ForEach-Object{$a=(Get-Content $_.FullName -Raw).Trim().Split(' ');[pscustomobject]@{S=[long]$a[0];E=[long]$a[1]}})
        Assert ($spans.Count -eq $count) "$backend/$threads : $($spans.Count) of $count items ran."
        $peak=0;foreach($s in $spans){$n=@($spans|Where-Object{$_.S -le $s.S -and $_.E -gt $s.S}).Count;if($n -gt $peak){$peak=$n}}
        $peaks["$backend/$threads"]=$peak
        Assert ($peak -eq $threads) "$backend Threads=$threads ran $peak at a time."
        Assert ((Get-Content $list|Where-Object{$_.Trim()}).Count -eq 0) 'Queue not empty after a finished run.'
    }
    $server_stats=Get-Content $stats -Raw|ConvertFrom-Json
    Assert ($server_stats.peak -eq 8) "Fake Muse server saw peak $($server_stats.peak), expected 8."
    # run-images.ps1 accepts a high Threads value for muse (no hidden clamp, no ValidateRange stop): it only fails later, on the missing list.
    $msg='';try{& (Join-Path $root 'src/run-images.ps1') -List (Join-Path $temp 'none.txt') -OutDir (Join-Path $temp 'o') -ThrottleLimit 64 -ImageBackend muse -LocalOnly}catch{$msg=$_.Exception.Message}
    Assert ($msg -match 'URL list not found') "ThrottleLimit 64 was refused: $msg"
    $src=Get-Content (Join-Path $root 'src/run-images.ps1') -Raw
    Assert ($src -notmatch "ThrottleLimit -gt") 'run-images.ps1 still caps ThrottleLimit.'
    Write-Host ('PASS: peak concurrency '+(($peaks.GetEnumerator()|Sort-Object Name|ForEach-Object{"$($_.Name)=$($_.Value)"}) -join ', ')+'; fake Muse server peak '+$server_stats.peak)
}finally{
    if($server){Stop-Process -Id $server.Id -Force -ErrorAction SilentlyContinue}
    Remove-Item Env:MUSE_ROUTER_BASE,Env:MUSE_ROUTER_KEY -ErrorAction SilentlyContinue
    $resolved=[IO.Path]::GetFullPath($temp);$allowed=[IO.Path]::GetFullPath($TestWorkspaceRoot).TrimEnd('\')+'\'
    if($resolved.StartsWith($allowed,[StringComparison]::OrdinalIgnoreCase) -and (Split-Path $resolved -Leaf) -like 'threads-*'){Remove-Item -LiteralPath $resolved -Recurse -Force}
}
