# M7 trial: work without internet, and a removal that someone at the company has to approve. For a throwaway machine only.
param(
    [Parameter(Mandatory)] [string] $Setup,
    [Parameter(Mandatory)] [string] $StandIn,
    [Parameter(Mandatory)] [string] $OutFolder
)
$ErrorActionPreference = 'Stop'
. "$PSScriptRoot\shared.ps1"
New-Item -ItemType Directory -Force $OutFolder | Out-Null
$log = Join-Path $OutFolder 'server.jsonl'
$answers = Join-Path $OutFolder 'answers.json'
$company = 'Trial Company Private Limited'
$title = 'Uninstall DayDesk Device Manager'
$notice = 'This computer is monitored'
Add-Type -Namespace Trial -Name Hand -MemberDefinition '[DllImport("user32.dll")] public static extern void mouse_event(uint what, int x, int y, uint data, UIntPtr extra);'

function Open-Removal {
    # The command from Windows' list of installed programs.
    $command = (Get-ItemProperty $listKey).UninstallString
    $script:window = Start-Process ($command -split '"')[1] -ArgumentList 'uninstall' -PassThru
    if ($null -eq (Wait-For { Get-Window $title } 30)) { throw 'The uninstall window did not open.' }
}
function Set-Box([string] $Text) {
    $kind = New-Object System.Windows.Automation.PropertyCondition([System.Windows.Automation.AutomationElement]::ControlTypeProperty, [System.Windows.Automation.ControlType]::Edit)
    $box = (Get-OpenWindow $title).FindFirst('Descendants', $kind)
    $box.GetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern).SetValue($Text)
}
function Wait-Text([string] $Text) { $null -ne (Wait-For { (Get-WindowTexts (Get-Window $title)) -contains $Text } 20) }
function Get-Minutes([datetimeoffset] $From, [datetimeoffset] $To) { @(Get-Uploads 'minutes' | Where-Object { [datetimeoffset] $_.at -ge $From -and [datetimeoffset] $_.at -le $To }) }

try {
    if (Get-Service $service -ErrorAction SilentlyContinue) { throw 'DayDesk is already on this machine.' }
    Set-Answer -Version 1 -Record $true
    Start-StandIn $StandIn $answers
    Start-Process $Setup -ArgumentList '--quiet', '--code', 'DEMO-ENROL-CODE', '--server', 'http://localhost:5080' -Wait
    Wait-For { Get-Window $notice } 60 | Out-Null
    Press-Button (Get-OpenWindow $notice) 'I have read this'
    Start-Sleep -Seconds 3

    # ---- ways around the approval, for an administrator
    function Test-Refused([string] $Program, [string[]] $Arguments) {
        $try = Start-Process $Program -ArgumentList $Arguments -PassThru -Wait
        $try.ExitCode -eq 1 -and (Get-Service $service).Status -eq 'Running' -and (Test-Path $listKey) -and (Test-Path "$programFolder\DayDeskDeviceManager.exe")
    }
    $checks['a quiet uninstall is refused'] = Test-Refused "$programFolder\DayDeskDeviceManager.exe" 'uninstall', '--quiet'
    $checks['the last step alone is refused'] = Test-Refused $Setup 'uninstall-finish', '999999', '--quiet'
    $checks['the approved step without an approval is refused'] = Test-Refused $Setup 'uninstall-approved', '--quiet'
    $checks['the program can not be sent to another server'] = Test-Refused $Setup '--quiet', '--server', 'http://localhost:5081'
    Rename-Item "$dataFolder\state.dat" 'state.away'
    if (Test-Path "$dataFolder\state.dat.previous") { Rename-Item "$dataFolder\state.dat.previous" 'previous.away' }
    $checks['a missing file does not make it free'] = Test-Refused $Setup 'uninstall', '--quiet'
    if (-not (Test-Path "$dataFolder\state.dat")) { Rename-Item "$dataFolder\state.away" 'state.dat' } else { Remove-Item "$dataFolder\state.away" }
    Remove-Item "$dataFolder\previous.away" -ErrorAction SilentlyContinue

    # ---- without internet
    Stop-Process -Id $server.Id
    $offlineFrom = [datetimeoffset]::UtcNow
    Open-Removal
    Save-Screen 'uninstall-1.png'
    $checks['it asks for an approver'] = Wait-Text 'Uninstalling needs approval from someone at your company.'
    Set-Box '40128338'
    Press-Button (Get-OpenWindow $title) 'Send code to approver'
    $checks['without internet it is refused'] = Wait-Text 'Uninstall not approved. 4 tries left this hour.'
    Press-Button (Get-OpenWindow $title) 'Cancel'
    Wait-For { $window.HasExited } 10 | Out-Null
    while (([datetimeoffset]::UtcNow - $offlineFrom).TotalSeconds -lt 190) {
        [System.Windows.Forms.Cursor]::Position = New-Object Drawing.Point((200 + (Get-Random 200)), (200 + (Get-Random 200)))
        Start-Sleep -Seconds 5
    }
    $offlineTo = [datetimeoffset]::UtcNow
    $checks['what waits on the disk can not be read'] = @(Get-ChildItem "$dataFolder\waiting" -File).Count -ge 1 -and
        -not (Get-ChildItem "$dataFolder\waiting" -File | Select-String -Pattern 'account', 'minutes' -SimpleMatch)
    Start-StandIn $StandIn $answers -KeepLog
    $facts.minutesFromOffline = 0
    $checks['the work without internet arrives when it is back'] = $null -ne (Wait-For { (Get-Minutes $offlineFrom.AddMinutes(-1) $offlineTo).Count -ge 3 } 420)
    $facts.minutesFromOffline = @(Get-Minutes $offlineFrom.AddMinutes(-1) $offlineTo | ForEach-Object { $_.at })
    $told = @(Get-Messages 'uninstall-request' | Where-Object { $_.body.offline })
    $checks['the try without internet is told later, with its time'] = $told.Count -eq 1 -and $told[0].body.approver -eq '40128338' -and
        [math]::Abs((([datetimeoffset] $told[0].body.at) - $offlineFrom).TotalSeconds) -lt 60

    # ---- wrong and right
    Open-Removal
    Set-Box '40999999'
    Press-Button (Get-OpenWindow $title) 'Send code to approver'
    $checks['a wrong User ID gets no hint'] = Wait-Text 'Uninstall not approved. 4 tries left this hour.'
    Save-Screen 'uninstall-2.png'
    Set-Box '40128338'
    Press-Button (Get-OpenWindow $title) 'Send code to approver'
    $checks['the right one gets a box for the code'] = Wait-Text 'We emailed a 6-digit code to the approver. Ask them for it.'
    $from = @(Get-Messages 'check-in').Count
    Start-Sleep -Seconds 12
    $checks['while it waits the program checks in every 5 seconds'] = @(Get-Messages 'check-in').Count - $from -ge 2
    Set-Box '000000'
    Press-Button (Get-OpenWindow $title) 'Approve and uninstall'
    $checks['a wrong code is refused'] = Wait-Text 'Uninstall not approved. 2 tries left this hour.'
    Save-Screen 'uninstall-3.png'
    $checks['nothing was removed yet'] = (Get-Service $service).Status -eq 'Running'
    # The last minutes of work must arrive too. Someone stands in the program's folder all the while.
    # A minute that has just begun counts only with some input, so the mouse is moved in it.
    $lastWork = [datetimeoffset]::UtcNow
    [Trial.Hand]::mouse_event(1, 3, 3, 0, [UIntPtr]::Zero)
    Start-Sleep -Seconds 3
    $stander = Start-Process "$env:SystemRoot\System32\cmd.exe" -ArgumentList '/k' -WorkingDirectory $dataFolder -PassThru -WindowStyle Minimized
    Set-Box '271604'
    Press-Button (Get-OpenWindow $title) 'Approve and uninstall'
    $checks['the right code starts the removal'] = Wait-Text 'Approved. Uninstall is running.'
    Save-Screen 'uninstall-4.png'
    $facts.secondsUntilRemoved = Wait-For { -not (Test-Path $listKey) -and -not (Test-Path $programFolder) } 120
    $checks['it removes itself, with nobody else to help'] = $null -ne $facts.secondsUntilRemoved
    $checks['the window says so at the end'] = $null -ne (Wait-For { Get-Window 'DayDesk Device Manager' } 20)
    Save-Screen 'uninstall-5.png'

    $all = @(Get-Content $log -Encoding UTF8 | ConvertFrom-Json)
    $ids = @($all | Where-Object { $_.path -eq '/api/device/uninstall-request' -and -not $_.body.offline } | ForEach-Object { $_.body.id } | Sort-Object -Unique)
    $done = @(Get-Messages 'uninstall-done')
    $checks['it says goodbye with the number of the removal'] = $done.Count -eq 1 -and $ids.Count -eq 1 -and $done[0].body.id -eq $ids[0]
    $apps = @($all | Where-Object { $_.allowed -and $_.path -eq '/api/device/upload-batch' -and $_.at -le $done[0].at } | ForEach-Object { $_.body.apps } | Where-Object { $_ })
    $minutes = @($all | Where-Object { $_.allowed -and $_.path -eq '/api/device/upload-batch' -and $_.at -le $done[0].at } | ForEach-Object { $_.body.minutes } | Where-Object { $_ })
    $lastSent = @($apps | ForEach-Object { [datetimeoffset] $_.to } | Sort-Object)[-1]
    $lastMinute = @($minutes | ForEach-Object { [datetimeoffset] $_.at } | Sort-Object)[-1]
    $facts.lastWork = $lastWork.ToString('o')
    $facts.lastWorkSent = $lastSent.ToString('o')
    $facts.lastMinuteSent = $lastMinute.ToString('o')
    $checks['the last work was sent before that'] = $lastSent -ge $lastWork
    $checks['so was the minute that had only begun'] = $lastMinute -gt $lastWork.AddMinutes(-1)
    # Whoever is told to stop still holds the folder for a moment.
    if ($stander -and -not $stander.HasExited) { Stop-Process -Id $stander.Id; $null = $stander.WaitForExit(10000) }
    if (Test-Path $dataFolder) {
        $facts.leftOfTheData = @(Get-ChildItem $dataFolder -Recurse -Force | ForEach-Object { $_.FullName })
        $checks['an open folder keeps nothing but itself'] = $facts.leftOfTheData.Count -eq 0
        Remove-Item $dataFolder -Force
    }
    if ($window -and -not $window.HasExited) { Press-Button (Get-OpenWindow 'DayDesk Device Manager') 'OK' }
}
catch {
    $checks["stopped early: $_ $($_.ScriptStackTrace)"] = $false
}
finally {
    $ErrorActionPreference = 'Continue'
    Copy-Item "$dataFolder\program.log" $OutFolder -ErrorAction SilentlyContinue
    Get-Content "$OutFolder\program.log" -ErrorAction SilentlyContinue | Select-Object -Last 30
    if ($stander -and -not $stander.HasExited) { Stop-Process -Id $stander.Id -ErrorAction SilentlyContinue }
    if ($window -and -not $window.HasExited) { Stop-Process -Id $window.Id -ErrorAction SilentlyContinue }
    Start-Sleep -Seconds 2
    $left = Remove-Program
    $checks["nothing stays behind $left"] = -not $left
    if ($server) { Stop-Process -Id $server.Id -ErrorAction SilentlyContinue }
    Write-Verdict
}
