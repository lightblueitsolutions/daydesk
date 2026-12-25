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
$other = $null
$others = Join-Path $OutFolder 'DayDeskSetup-OTHER-COMPANY.exe'
$answers = Join-Path $OutFolder 'answers.json'
$started = $false
$eventSource = "HKLM:\SYSTEM\CurrentControlSet\Services\EventLog\Application\$service"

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
    return @(Get-Content $log | Where-Object { $_ -match $Text -and $_ -match '"allowed":true' }).Count
}
function Test-StandIn {
    $client = New-Object Net.Sockets.TcpClient
    try { $client.Connect('localhost', 5080); return $true } catch { return $false } finally { $client.Dispose() }
}
function Remove-UninstallHelper {
    # Windows holds the helper's file for a moment after it closes, so this tries for a while.
    Wait-For {
        $found = @(Get-ChildItem $env:ProgramFiles -Filter 'DayDesk-uninstall-*' -Directory)
        $found | Remove-Item -Recurse -Force -ErrorAction SilentlyContinue
        @($found | Where-Object { Test-Path $_.FullName }).Count -eq 0
    } 30 | Out-Null
}
Add-Type -Namespace Win -Name Box -MemberDefinition @'
[DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern IntPtr FindWindow(string type, string title);
[DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern IntPtr FindWindowEx(IntPtr parent, IntPtr after, string type, string title);
[DllImport("user32.dll", CharSet = CharSet.Unicode, EntryPoint = "SendMessageW")] public static extern IntPtr Read(IntPtr window, uint message, IntPtr most, System.Text.StringBuilder text);
[DllImport("user32.dll")] public static extern bool PostMessage(IntPtr window, uint message, IntPtr first, IntPtr second);
'@
function Get-Message {
    # The words of the message at the end of the installer. A window with an icon has another part without text.
    $box = [Win.Box]::FindWindow('#32770', 'DayDesk Device Manager')
    $part = [IntPtr]::Zero
    while ($box -ne [IntPtr]::Zero) {
        $part = [Win.Box]::FindWindowEx($box, $part, 'Static', [NullString]::Value)
        if ($part -eq [IntPtr]::Zero) { return $null }
        $text = New-Object Text.StringBuilder 2000
        [Win.Box]::Read($part, 0x0D, [IntPtr] 2000, $text) | Out-Null
        if ($text.Length) { return "$text" }
    }
}
function Get-ServicePid { (Get-CimInstance Win32_Service -Filter "Name='$service'").ProcessId }

try {
    if ((Get-Service $service -ErrorAction SilentlyContinue) -or (Test-Path $programFolder) -or (Test-Path $listKey) -or (Test-Path $dataFolder)) {
        throw 'DayDesk is already on this PC. The trial did not start.'
    }
    Remove-UninstallHelper
    New-Item -ItemType Directory -Force $OutFolder | Out-Null
    Remove-Item $log -ErrorAction SilentlyContinue
    $results.defenderOn = (Get-MpComputerStatus).RealTimeProtectionEnabled
    $trialStart = Get-Date
    '{ "settings": { "version": 2, "record": false, "company": "Demo Exports" } }' | Out-File $answers -Encoding ascii
    $server = Start-Process $StandIn -ArgumentList '5080', "`"$log`"", '12', "`"$answers`"" -PassThru -WindowStyle Hidden
    if ($null -eq (Wait-For { Test-StandIn } 20)) { throw 'The stand-in server did not start. Nothing was installed.' }
    $started = $true

    # A folder made beforehand by someone else must not be trusted.
    New-Item -ItemType Directory $dataFolder | Out-Null
    & icacls.exe $dataFolder /grant '*S-1-5-32-545:(OI)(CI)F' | Out-Null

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

    # Server time is 12 minutes behind this PC in the trial; the events must follow the server.
    $tampers = @(Get-Content $log | ConvertFrom-Json | Where-Object { $_.path -like '*upload-batch' })
    $results.minutesEventsAreBehindPc = @($tampers | ForEach-Object { [math]::Round((([datetimeoffset] $_.at) - ([datetimeoffset] $_.body.events[0].at)).TotalMinutes) })

    $third = Get-ServicePid
    Start-Process "$programFolder\DayDeskDeviceManager.exe" -ArgumentList '--quiet' -Wait
    $results.keepsRunningWhenOpened = (Get-ServicePid) -eq $third

    $checkInsBefore = Get-Seen 'check-in'
    $over = Start-Process $Setup -ArgumentList '--quiet', '--server', 'http://localhost:5080' -PassThru -Wait
    $results.installOverExitCode = $over.ExitCode
    # A new check-in proves that it kept its key. Merely running doesn't.
    $results.runsAfterInstallOver = $null -ne (Wait-For { (Get-Seen 'check-in') -gt $checkInsBefore } 30)
    Start-Sleep -Seconds 3
    # Refused joins count too: a program that lost its key would ask again.
    $results.joinedOnce = @(Get-Content $log | Where-Object { $_ -match '/enrol' }).Count -eq 1
    $results.tamperAfterInstallOver = Get-Seen '"kind":"tamper"'

    # The installer of another company, opened by hand: this PC stays where it is, and whoever opened it reads so.
    Copy-Item $Setup $others
    $checkInsBefore = Get-Seen 'check-in'
    $other = Start-Process $others -ArgumentList '--server', 'http://localhost:5080' -PassThru
    Wait-For { $script:said = Get-Message; $said } 60 | Out-Null
    $results.otherInstallerSaid = $said
    [Win.Box]::PostMessage([Win.Box]::FindWindow('#32770', 'DayDesk Device Manager'), 0x10, [IntPtr]::Zero, [IntPtr]::Zero) | Out-Null
    $results.otherInstallerEnded = $other.WaitForExit(30000) -and $other.ExitCode -eq 0
    $results.staysAfterOtherInstaller = $null -ne (Wait-For { (Get-Seen 'check-in') -gt $checkInsBefore } 30)
    Start-Sleep -Seconds 3
    $results.joinedOnceAfterOtherInstaller = @(Get-Content $log | Where-Object { $_ -match '/enrol' }).Count -eq 1
    $results.tamperAfterOtherInstaller = Get-Seen '"kind":"tamper"'

    # An administrator takes the saved files away and names another server. The running program still knows its key.
    Get-ChildItem $dataFolder -Filter 'state.dat*' | Remove-Item -Force
    $checkInsBefore = Get-Seen 'check-in'
    $moved = Start-Process $Setup -ArgumentList '--quiet', '--code', 'OTHER-COMPANY', '--server', 'http://localhost:5081' -PassThru -Wait
    $results.moveExitCode = $moved.ExitCode
    $results.staysAfterMove = $null -ne (Wait-For { (Get-Seen 'check-in') -gt $checkInsBefore } 30)
    $results.joinedOnceAfterMove = @(Get-Content $log | Where-Object { $_ -match '/enrol' }).Count -eq 1

    $results.defenderDetections = @(Get-MpThreatDetection | Where-Object { $_.InitialDetectionTime -gt $trialStart } |
        ForEach-Object { "$($_.ThreatID): $($_.Resources -join ', ')" })
}
catch {
    $results.problem = "$_"
}
finally {
    # A problem while removing must still end in a written result.
    $ErrorActionPreference = 'Continue'
    if ($other -and -not $other.HasExited) { $other.Kill(); $other.WaitForExit(10000) | Out-Null }
    Remove-Item $others -ErrorAction SilentlyContinue
    if (-not $started) { }
    elseif (Test-Path $listKey) {
        # Without an approval nobody can, not even an administrator.
        $remove = Start-Process "$programFolder\DayDeskDeviceManager.exe" -ArgumentList 'uninstall', '--quiet' -PassThru -Wait
        $results.refusesWithoutApproval = $remove.ExitCode -eq 1 -and (Test-Path $listKey) -and (Get-Service $service).Status -eq 'Running'
        Invoke-RestMethod 'http://localhost:5080/stand-in/approve' -Method Post -Body '' | Out-Null
    }
    elseif (Test-Path $dataFolder) {
        Start-Process $Setup -ArgumentList 'uninstall', '--quiet' -Wait
    }
    if ($started) {
        $results.secondsUntilRemoved = Wait-For { -not (Test-Path $listKey) -and -not (Test-Path $programFolder) } 120
        # The uninstall helper goes at the next Windows start. The trial removes it now.
        Remove-UninstallHelper
    }
    $results.leftBehind = @(
        if (Get-Service $service -ErrorAction SilentlyContinue) { 'service' }
        if (Test-Path $listKey) { 'installed-programs entry' }
        if (Test-Path $programFolder) { $programFolder }
        if (Test-Path $dataFolder) { $dataFolder }
        if (Test-Path $eventSource) { 'event log source' }
        Get-Process DayDeskDeviceManager -ErrorAction SilentlyContinue | ForEach-Object { "process $($_.Id)" }
        Get-ChildItem $env:ProgramFiles -Filter 'DayDesk-uninstall-*' -Directory | ForEach-Object FullName
    )
    if ($server) { Stop-Process -Id $server.Id -ErrorAction SilentlyContinue }
    $failed = @(
        if ($results.problem) { "stopped early: $($results.problem)" }
        if ($results.installExitCode -ne 0) { 'install' }
        if ($null -eq $results.secondsToFirstCheckIn) { 'join within 2 minutes' }
        if ($results.listedAs -ne 'DayDesk Device Manager' -or $results.hiddenFromList) { 'listed under its real name' }
        if (($results.dataFolderOpenTo -join '|') -ne 'BUILTIN\Administrators|NT AUTHORITY\SYSTEM') { 'private data folder' }
        if ($results.tamperAfterInstall -ne 0) { 'no false tamper event' }
        if ($null -eq $results.secondsToRestartAfterKill -or -not $results.tamperSentAfterKill) { 'restart and event after a kill' }
        if ($null -eq $results.secondsToRestartAfterStop -or -not $results.tamperSentAfterStop) { 'restart and event after a stop' }
        if (@($results.minutesEventsAreBehindPc | Where-Object { $_ -ne 12 }).Count -or -not $results.minutesEventsAreBehindPc) { 'server time on events' }
        if (-not $results.keepsRunningWhenOpened) { 'keeps running when opened' }
        if ($results.installOverExitCode -ne 0 -or -not $results.runsAfterInstallOver -or -not $results.joinedOnce -or $results.tamperAfterInstallOver -ne 2) { 'install over an existing version' }
        if (-not $results.staysAfterOtherInstaller -or -not $results.joinedOnceAfterOtherInstaller -or $results.tamperAfterOtherInstaller -ne 2) { 'stays with its company when another company''s installer is opened' }
        if ("$($results.otherInstallerSaid)" -notlike '*still belongs to Demo Exports,*' -or -not $results.otherInstallerEnded) { 'says that the PC stays with its company' }
        if ($results.moveExitCode -ne 1 -or -not $results.staysAfterMove -or -not $results.joinedOnceAfterMove) { 'stays with its server, also when the saved files are gone' }
        if (-not $results.refusesWithoutApproval) { 'no removal without an approval' }
        if ($results.leftBehind.Count) { 'clean removal' }
    )
    $results.failed = $failed
    $results.verdict = if ($failed.Count) { 'FAIL' } else { 'PASS' }
    New-Item -ItemType Directory -Force $OutFolder | Out-Null
    $results | ConvertTo-Json -Depth 4 | Out-File (Join-Path $OutFolder 'result.json') -Encoding utf8
}
