# M1 trial on a real PC: install, listed, stays alive, removed. Needs administrator rights.
# Always removes the program at the end. Never touches antivirus settings.
param(
    [Parameter(Mandatory)] [string] $Setup,
    [Parameter(Mandatory)] [string] $StandIn,
    [Parameter(Mandatory)] [string] $OutFolder
)
$ErrorActionPreference = 'Stop'
$service = 'DayDeskDeviceManager'
$listKey = "HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\$service"
$programFolder = "$env:ProgramFiles\DayDesk"
$dataFolder = "$env:ProgramData\DayDesk"
$log = Join-Path $OutFolder 'server.jsonl'
$results = [ordered]@{}
$server = $null

function Wait-For([scriptblock] $Test, [int] $Seconds) {
    $watch = [Diagnostics.Stopwatch]::StartNew()
    while ($watch.Elapsed.TotalSeconds -lt $Seconds) {
        if (& $Test) { return [math]::Round($watch.Elapsed.TotalSeconds, 1) }
        Start-Sleep -Milliseconds 250
    }
    return $null
}
function Get-Seen([string] $Text) {
    if (-not (Test-Path $log)) { return 0 }
    return @(Get-Content $log | Where-Object { $_ -match $Text }).Count
}
function Get-ServicePid { (Get-CimInstance Win32_Service -Filter "Name='$service'").ProcessId }

try {
    if ((Get-Service $service -ErrorAction SilentlyContinue) -or (Test-Path $programFolder)) {
        throw 'DayDesk is already on this PC. The trial did not start.'
    }
    New-Item -ItemType Directory -Force $OutFolder | Out-Null
    Remove-Item $log -ErrorAction SilentlyContinue
    $results.defenderOn = (Get-MpComputerStatus).RealTimeProtectionEnabled
    $trialStart = Get-Date
    $server = Start-Process $StandIn -ArgumentList '5080', "`"$log`"", '12' -PassThru -WindowStyle Hidden

    $install = Start-Process $Setup -ArgumentList '--quiet', '--code', 'DEMO-ENROL-CODE', '--server', 'http://localhost:5080' -PassThru -Wait
    $results.installExitCode = $install.ExitCode
    $results.secondsToFirstCheckIn = Wait-For { (Get-Seen 'check-in') -gt 0 } 30
    $results.listedAs = (Get-ItemProperty $listKey).DisplayName
    $results.hiddenFromList = $null -ne (Get-ItemProperty $listKey).PSObject.Properties['SystemComponent']
    $results.serviceName = (Get-Service $service).DisplayName
    $results.dataFolderOpenTo = @((Get-Acl $dataFolder).Access | ForEach-Object { "$($_.IdentityReference)" } | Sort-Object -Unique)
    $results.tamperAfterInstall = Get-Seen '"kind":"tamper"'

    $first = Get-ServicePid
    Stop-Process -Id $first -Force
    $results.secondsToRestartAfterKill = Wait-For { $now = Get-ServicePid; $now -and $now -ne $first } 30
    $results.tamperSentAfterKill = $null -ne (Wait-For { (Get-Seen '"kind":"tamper"') -eq 1 } 20)

    $second = Get-ServicePid
    Stop-Service $service
    $results.secondsToRestartAfterStop = Wait-For { $now = Get-ServicePid; $now -and $now -ne $second } 30
    $results.tamperSentAfterStop = $null -ne (Wait-For { (Get-Seen '"kind":"tamper"') -eq 2 } 20)

    $results.defenderDetections = @(Get-MpThreatDetection | Where-Object { $_.InitialDetectionTime -gt $trialStart } |
        ForEach-Object { "$($_.ThreatID): $($_.Resources -join ', ')" })
}
catch {
    $results.problem = "$_"
}
finally {
    # Remove it the way a person would: with the command from the installed-programs list.
    if (Test-Path $listKey) {
        $remove = Start-Process "$programFolder\DayDeskDeviceManager.exe" -ArgumentList 'uninstall', '--quiet' -PassThru -Wait
        $results.uninstallExitCode = $remove.ExitCode
    }
    elseif (Test-Path $dataFolder) {
        Start-Process $Setup -ArgumentList 'uninstall', '--quiet' -Wait
    }
    $results.secondsUntilFolderGone = Wait-For { -not (Test-Path $programFolder) } 30
    $results.leftBehind = @(
        if (Get-Service $service -ErrorAction SilentlyContinue) { 'service' }
        if (Test-Path $listKey) { 'installed-programs entry' }
        if (Test-Path $programFolder) { $programFolder }
        if (Test-Path $dataFolder) { $dataFolder }
        Get-Process DayDeskDeviceManager -ErrorAction SilentlyContinue | ForEach-Object { "process $($_.Id)" }
        Get-ChildItem $env:TEMP -Filter 'DayDesk-uninstall-*' -Directory | ForEach-Object { "$($_.FullName) (goes at the next Windows start)" }
    )
    if ($server) { Stop-Process -Id $server.Id -ErrorAction SilentlyContinue }
    $results | ConvertTo-Json -Depth 4 | Out-File (Join-Path $OutFolder 'result.json') -Encoding utf8
}
