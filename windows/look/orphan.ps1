$ErrorActionPreference = 'Continue'
$OutFolder = "$env:RUNNER_TEMP\trial\orphan"; New-Item -ItemType Directory -Force $OutFolder | Out-Null
. "$PSScriptRoot\..\trials\shared.ps1"
$log = Join-Path $OutFolder 'server.jsonl'; $answers = Join-Path $OutFolder 'answers.json'; $company = 'Trial Company Private Limited'
Set-Answer -Version 1 -Record $true -Interactive
Start-StandIn "$env:RUNNER_TEMP\stand-in\StandInServer.exe" $answers
Start-Process "$env:RUNNER_TEMP\setup\DayDeskDeviceManager.exe" -ArgumentList '--quiet', '--code', 'DEMO-ENROL-CODE', '--server', 'http://localhost:5080' -Wait
Wait-For { Get-Window 'This PC is monitored' } 60 | Out-Null
Press-Button (Get-OpenWindow 'This PC is monitored') 'I have read this'
Start-Sleep 5
$old = @()
foreach ($round in 0..11) {
    $before = @(Get-Helper | ForEach-Object ProcessId)
    $main = (Get-CimInstance Win32_Service -Filter "Name='$service'").ProcessId
    Stop-Process -Id $main -Force; $old += $before
    if ($null -eq (Wait-For { (Get-Service $service).Status -eq 'Stopped' } 10)) { 'not stopped' }
    Start-Service $service -ErrorAction SilentlyContinue
    $took = Wait-For { $script:new = @(Get-Helper | Where-Object { $_.ProcessId -notin $old }); $new.Count -gt 0 } 40
    Start-Sleep -Milliseconds (@(0, 200, 400, 700, 1000, 1500, 2000, 3000, 4500, 6000, 8000, 12000)[$round])
    "round $round helper $($new[0].ProcessId) after $took"
}
Start-Sleep 45
"ORPHAN now $(@(Get-Helper | ForEach-Object { "$($_.ProcessId) from $($_.CreationDate)" }) -join '; ')"
"ORPHAN old ones left: $(@(Get-Helper | Where-Object { $_.ProcessId -in $old } | ForEach-Object ProcessId) -join ', ')"
foreach ($p in @(Get-Helper | Where-Object { $_.ProcessId -in $old })) { "ORPHAN $($p.ProcessId)"; Get-Process -Id $p.ProcessId | ForEach-Object { $_.Threads | Group-Object ThreadState, WaitReason | Select-Object Count, Name; "cpu $($_.CPU)"; $_.Modules.ModuleName -join ' ' } }
Get-Content "$dataFolder\program.log" | Select-Object -Last 20
exit 0
