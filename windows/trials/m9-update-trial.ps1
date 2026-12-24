# M9 trial: the program updates itself. It takes no file but the one with the right fingerprint, says nothing to the person,
# and goes back to the version before when the new one doesn't stay on.
param(
    [Parameter(Mandatory)] [string] $Setup,
    [Parameter(Mandatory)] [string] $StandIn,
    [Parameter(Mandatory)] [string] $OutFolder,
    [string] $Newer = "$env:RUNNER_TEMP\setup-newer\DayDeskDeviceManager.exe"
)
$ErrorActionPreference = 'Stop'
. "$PSScriptRoot\shared.ps1"
New-Item -ItemType Directory -Force $OutFolder | Out-Null
$log = Join-Path $OutFolder 'server.jsonl'
$answers = Join-Path $OutFolder 'answers.json'
$company = 'Trial Company Private Limited'
$notes = "$dataFolder\updates"
$server = $null

function Get-ServicePid { (Get-CimInstance Win32_Service -Filter "Name='$service'").ProcessId }
# Nothing for the blink in which the update has taken the old file away and not yet put the new one there.
function Get-InstalledVersion {
    try { ([Diagnostics.FileVersionInfo]::GetVersionInfo("$programFolder\DayDeskDeviceManager.exe").FileVersion -split '\.')[0..2] -join '.' }
    catch [IO.FileNotFoundException] { $null }
}
function Get-VersionsHeard { @(Get-Messages 'check-in' | ForEach-Object { $_.body.programVersion }) }
function Get-Tampers { @(Get-Uploads 'events' | Where-Object { $_.kind -eq 'tamper' } | ForEach-Object id | Sort-Object -Unique).Count }
function Get-Fetches { @(Get-Content $log -Encoding UTF8 | ConvertFrom-Json | Where-Object { $_.path -eq '/programs' }) }
function Get-Updater { @(Get-Process DayDeskUpdate -ErrorAction SilentlyContinue) }
# What the site says from now on. The version stays offered until a check-in carries it, as on the site.
function Set-Offer([string] $Fingerprint, [string] $SilentFor) {
    Set-Answer 2 $true -Commands @(@{ name = 'update'; version = '0.2.0'; sha256 = $Fingerprint })
    if ($SilentFor) {
        $told = Get-Content $answers -Raw | ConvertFrom-Json
        $told | Add-Member silentFor $SilentFor
        $told | ConvertTo-Json -Depth 8 | Out-File $answers -Encoding ascii
    }
}

try {
    if (Get-Service $service -ErrorAction SilentlyContinue) { throw 'DayDesk is already on this machine.' }
    New-Item -ItemType Directory -Force (Join-Path $OutFolder 'programs') | Out-Null
    $file = Join-Path $OutFolder 'programs\0.2.0.exe'
    Copy-Item $Newer $file
    $right = (Get-FileHash $file -Algorithm SHA256).Hash.ToLower()

    # 1. Another fingerprint than the site said.
    Set-Offer ('0' * 64)
    Start-StandIn $StandIn $answers
    Start-Process $Setup -ArgumentList '--quiet', '--code', 'DEMO-ENROL-CODE', '--server', 'http://localhost:5080' -Wait
    $facts.secondsToRefuse = Wait-For { Test-Path "$notes\failed.txt" } 180
    $checks.'a file with the wrong fingerprint is fetched but not installed' = $null -ne $facts.secondsToRefuse -and
        @(Get-Fetches).Count -eq 1 -and (Get-InstalledVersion) -eq '0.1.0' -and @(Get-ChildItem $notes -Filter '*.part').Count -eq 0
    Start-Sleep -Seconds 70
    $checks.'it is not fetched again the same day' = @(Get-Fetches).Count -eq 1

    # 2. The right file, but the new version never reaches the site and is ended twice, as one that crashes is.
    Set-Offer $right '0.2.0'
    # The program goes by the answer it had, up to a minute old. With the note gone too early it would refuse the wrong one again.
    $heard = @(Get-VersionsHeard).Count
    Wait-For { @(Get-VersionsHeard).Count -ge $heard + 2 } 150 | Out-Null
    $first = Get-ServicePid
    Remove-Item "$notes\failed.txt"
    $facts.secondsToFirstTry = Wait-For { (Get-InstalledVersion) -eq '0.2.0' -and (Get-Service $service).Status -eq 'Running' -and (Get-ServicePid) -ne $first } 240
    $checks.'the new version takes the place of the one before' = $null -ne $facts.secondsToFirstTry
    if ($null -eq $facts.secondsToFirstTry) { throw 'The new version was never installed, so going back can not be tried.' }
    # What Windows does before anything else when it starts: each file, then its new place.
    $waiting = @((Get-ItemProperty 'HKLM:\SYSTEM\CurrentControlSet\Control\Session Manager').PendingFileRenameOperations)
    $kept = @(0..($waiting.Count - 1) | Where-Object { $waiting[$_] -like '*\before.exe' -and $waiting[$_ + 1] -like '*\DayDesk\DayDeskDeviceManager.exe' -and (Test-Path ($waiting[$_] -replace '^.*?\\\?\?\\')) })
    $facts.atTheNextStart = @($waiting | Where-Object { $_ -match 'DayDesk' })
    $checks.'a restart now would bring the version before back' = $kept.Count -eq 1
    foreach ($time in 1, 2) {
        $now = Get-ServicePid
        Stop-Process -Id $now -Force
        Wait-For { (Get-Service $service).Status -eq 'Stopped' } 10 | Out-Null
        if ($time -eq 1) { Wait-For { $new = Get-ServicePid; $new -and $new -ne $now } 30 | Out-Null; Start-Sleep -Seconds 3 }
    }
    $before = @(Get-VersionsHeard).Count
    $facts.secondsToGoBack = Wait-For { (Get-InstalledVersion) -eq '0.1.0' -and @(Get-VersionsHeard).Count -gt $before -and @(Get-VersionsHeard)[-1] -eq '0.1.0' } 90
    $checks.'the version before comes back when the new one does not stay on' = $null -ne $facts.secondsToGoBack
    $checks.'the list of programs shows the version that is there' = (Get-ItemProperty $listKey).DisplayVersion -eq '0.1.0'
    Wait-For { (Get-Tampers) -gt 0 } 60 | Out-Null
    Wait-For { @(Get-Updater).Count -eq 0 } 60 | Out-Null
    $actions = (& sc.exe qfailure $service) -join ' '
    $checks.'Windows still starts the program again when it stops' = @([regex]::Matches($actions, 'RESTART')).Count -eq 3
    $fetched = @(Get-Fetches).Count
    Start-Sleep -Seconds 70
    $checks.'the site hears once that a version stopped' = (Get-Tampers) -eq 1
    $checks.'the version that did not work is left alone' = @(Get-Fetches).Count -eq $fetched -and (Get-InstalledVersion) -eq '0.1.0'

    # 3. Everything is right.
    Set-Offer $right
    $tampers = Get-Tampers
    $watch = [Diagnostics.Stopwatch]::StartNew()
    Remove-Item "$notes\failed.txt"
    $windows = @()
    Wait-For {
        $script:windows += @([System.Windows.Automation.AutomationElement]::RootElement.FindAll('Children', [System.Windows.Automation.Condition]::TrueCondition) |
            Where-Object { $_.Current.Name -match 'update' -or $_.Current.ProcessId -in @(Get-Updater | ForEach-Object Id) } | ForEach-Object { $_.Current.Name })
        @(Get-VersionsHeard) -contains '0.2.0' -and @(Get-VersionsHeard)[-1] -eq '0.2.0'
    } 300 | Out-Null
    $facts.secondsToUpdate = [math]::Round($watch.Elapsed.TotalSeconds)
    $checks.'the site hears of the new version within 10 minutes' = @(Get-VersionsHeard)[-1] -eq '0.2.0' -and $facts.secondsToUpdate -lt 600
    $checks.'the list of programs shows the new version' = (Get-ItemProperty $listKey).DisplayVersion -eq '0.2.0' -and (Get-ItemProperty $listKey).DisplayName -eq 'DayDesk Device Manager'
    $checks.'the part that installs is gone after it' = $null -ne (Wait-For { @(Get-Updater).Count -eq 0 } 60)
    Start-Sleep -Seconds 20
    $checks.'an update is no stop' = (Get-Tampers) -eq $tampers
    $checks.'the PC joined once' = @(Get-Messages 'enrol').Count -eq 1
    $checks.'no window shows' = @($windows).Count -eq 0
    $checks.'the file store never sees the key' = @(Get-Fetches | Where-Object { $_.showedTheKey }).Count -eq 0
    $kept = @(Get-ChildItem $env:ProgramFiles -Filter 'DayDesk-update-*' -Directory)
    $people = @($kept | ForEach-Object { (Get-Acl $_.FullName).Access } | ForEach-Object { "$($_.IdentityReference)" } | Sort-Object -Unique)
    $facts.updateFolderOpenTo = $people
    $checks.'only administrators can write where the update begins' = $kept.Count -gt 0 -and @($people | Where-Object { $_ -notin 'BUILTIN\Administrators', 'NT AUTHORITY\SYSTEM' }).Count -eq 0
    $facts.leftInUpdateFolders = @($kept | Get-ChildItem | ForEach-Object Name)
    $checks.'the version before is not kept for longer' = @($kept | Get-ChildItem -Filter 'before*').Count -eq 0
}
catch {
    $checks["stopped early: $_ $($_.ScriptStackTrace)"] = $false
}
finally {
    $ErrorActionPreference = 'Continue'
    if (Test-Path "$dataFolder\program.log") { $facts.programLog = @(Get-Content "$dataFolder\program.log" | Select-Object -Last 20 | ForEach-Object { "$_" }) }
    $facts.fetches = @(Get-Fetches | ForEach-Object { "$($_.at)" })
    $left = @(Remove-Program) + @(Get-ChildItem $env:ProgramFiles -Filter 'DayDesk-update-*' -Directory | ForEach-Object FullName)
    $checks.'the updated program can be removed' = $left.Count -eq 0
    $facts.left = $left
    Wait-For { @(Get-Updater).Count -eq 0 } 30 | Out-Null
    Get-ChildItem $env:ProgramFiles -Filter 'DayDesk-update-*' -Directory | Remove-Item -Recurse -Force -ErrorAction SilentlyContinue
    if ($server) { Stop-Process -Id $server.Id -Force -ErrorAction SilentlyContinue }
    Remove-Item (Join-Path $OutFolder 'programs') -Recurse -Force -ErrorAction SilentlyContinue
    Write-Verdict
}
