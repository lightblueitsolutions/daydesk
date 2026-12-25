# M2 trial: two people of one PC, signed in to Windows at once, who take turns at it. The second one is no administrator.
# For a throwaway machine only.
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
$title = 'This computer is monitored'
$removal = 'Uninstall DayDesk Device Manager'
$second = 'trialsecond'
# A folder that both can write in.
$both = "$env:PUBLIC\trial"
$winlogon = 'HKLM:\SOFTWARE\Microsoft\Windows NT\CurrentVersion\Winlogon'
$signsInBefore = Get-ItemProperty $winlogon
# Windows for a desk lets one person at a time in, and Windows Server more.
$isForOne = (Get-CimInstance Win32_OperatingSystem).ProductType -eq 1

function Get-Fingerprint([string] $Sid) { -join ([Security.Cryptography.SHA256]::Create().ComputeHash([Text.Encoding]::UTF8.GetBytes($Sid)) | ForEach-Object { $_.ToString('x2') }) }
function Get-SessionOf([string] $Person) {
    Get-CimInstance Win32_Process -Filter "Name='explorer.exe'" | Where-Object { (Invoke-CimMethod $_ -MethodName GetOwner).User -eq $Person } | Select-Object -First 1 -ExpandProperty SessionId
}
function Get-HelperOf([string] $Person) { Get-Helper | Where-Object { (Invoke-CimMethod $_ -MethodName GetOwner).User -eq $Person } }
# Signs the second person in. On Windows for a desk the first one leaves the screen, and the machine lets the second one in
# by itself. On Windows Server it is Windows' own Remote Desktop to this same machine. The password lives as long as the trial.
function New-Second {
    $word = [Guid]::NewGuid().ToString('N').Substring(0, 10) + 'aA1!'
    New-LocalUser $second -Password (ConvertTo-SecureString $word -AsPlainText -Force) | Out-Null
    foreach ($group in 'S-1-5-32-545', 'S-1-5-32-555') { Add-LocalGroupMember -SID $group -Member $second }
    # No first-day questions, and no page of news.
    $policy = 'HKLM:\SOFTWARE\Policies\Microsoft\Windows\OOBE'
    New-Item $policy -Force | Set-ItemProperty -Name DisablePrivacyExperience -Value 1
    # Nor the black "Almost there" of a first day, which lies over everything.
    Set-ItemProperty 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Policies\System' EnableFirstLogonAnimation 0 -Type DWord
    if ($isForOne) {
        foreach ($entry in @{ DefaultUserName = $second; DefaultDomainName = $env:COMPUTERNAME; DefaultPassword = $word; AutoAdminLogon = '1'; ForceAutoLogon = '1' }.GetEnumerator()) {
            Set-ItemProperty $winlogon $entry.Key $entry.Value
        }
        tsdiscon.exe console
        $came = Wait-For { Get-SessionOf $second } 120
        Set-ItemProperty $winlogon AutoAdminLogon '0'
        Remove-ItemProperty $winlogon DefaultPassword, ForceAutoLogon
        if ($null -eq $came) { throw 'The second person could not sign in.' }
        Start-Sleep -Seconds 10
        return
    }
    Set-ItemProperty 'HKLM:\SYSTEM\CurrentControlSet\Control\Terminal Server' fDenyTSConnections 0
    Set-ItemProperty 'HKLM:\SYSTEM\CurrentControlSet\Control\Terminal Server\WinStations\RDP-Tcp' UserAuthentication 0
    Start-Service TermService
    $client = 'HKCU:\Software\Microsoft\Terminal Server Client'
    if (-not (Test-Path $client)) { New-Item $client | Out-Null }
    Set-ItemProperty $client AuthenticationLevelOverride 0 -Type DWord
    # This machine signs its first person in by itself, so they would be back at once.
    Set-ItemProperty $winlogon AutoAdminLogon '0'
    cmdkey /generic:TERMSRV/127.0.0.2 /user:$second /pass:$word | Out-Null
    $script:far = Start-Process mstsc.exe -ArgumentList '/v:127.0.0.2', '/w:1024', '/h:768' -PassThru
    if ($null -eq (Wait-For { Get-SessionOf $second } 90)) { Save-Screen 'no-second.png'; throw 'The second person could not sign in.' }
    Start-Sleep -Seconds 10
}
# Whose turn it is at the PC itself, as with "Switch user": one leaves, and the other comes.
function Switch-To([string] $Person) {
    $console = "^[ >]console\s+(\S+)\s+\d+\s+Active"
    $there = (query.exe session) -match $console
    if ($there -and "$there" -match $console -and $Matches[1] -eq $Person) { return }
    if ($there) { tsdiscon.exe console }
    Wait-For { -not ((query.exe session) -match $console) } 20 | Out-Null
    # Only Windows' own account may bring someone back without a password.
    $session = Get-SessionOf $Person
    $name = 'DayDesk trial, switch'
    Register-ScheduledTask $name -Force -User 'SYSTEM' -RunLevel Highest -Action (New-ScheduledTaskAction 'cmd.exe' "/c tscon.exe $session /dest:console /v > `"$both\switch.txt`" 2>&1") | Out-Null
    Start-ScheduledTask $name
    $took = Wait-For { (query.exe session) -match "^[ >]console\s+$Person\s+\d+\s+Active" } 20
    Unregister-ScheduledTask $name -Confirm:$false
    if ($null -eq $took) { throw "It did not become the turn of ${Person}: $(Get-Content "$both\switch.txt" -ErrorAction SilentlyContinue) $(query.exe session)" }
    Start-Sleep -Seconds 3
}
# Runs something in the Windows session of the second person, with that person's own rights, and gives back what it says.
function As-Second([scriptblock] $Do, [int] $Seconds = 90) {
    $script:turn++
    $file = "$both\$turn.ps1"
    $said = "$both\$turn.json"
    Set-Content $file -Encoding UTF8 @(
        "`$OutFolder = '$both'; `$log = '$both\none'; . '$both\shared.ps1'"
        "`$service = '$service'; `$title = '$title'; `$removal = '$removal'"
        "try { `$answer = & {$Do} } catch { `$answer = `"PROBLEM `$_ `$(`$_.ScriptStackTrace)`" }"
        "ConvertTo-Json @(`$answer) -Depth 5 | Set-Content '$said.part' -Encoding UTF8; Move-Item '$said.part' '$said'")
    $name = "DayDesk trial, $turn"
    $as = New-ScheduledTaskPrincipal -UserId $second -LogonType Interactive
    Register-ScheduledTask $name -Force -Principal $as -Action (New-ScheduledTaskAction 'powershell.exe' "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$file`"") | Out-Null
    Start-ScheduledTask $name
    $took = Wait-For { Test-Path $said } $Seconds
    Unregister-ScheduledTask $name -Confirm:$false
    if ($null -eq $took) { throw "The second person's part $turn did not end." }
    $answer = Get-Content $said -Raw -Encoding UTF8 | ConvertFrom-Json
    if ("$answer" -like 'PROBLEM*') { throw "$answer" }
    return $answer
}

try {
    if (Get-Service $service -ErrorAction SilentlyContinue) { throw 'DayDesk is already on this machine.' }
    New-Item -ItemType Directory -Force $both | Out-Null
    Copy-Item "$PSScriptRoot\shared.ps1" $both
    Set-Answer -Version 1 -Record $true -Interactive -Screenshots @{ everyMinutes = 1; blur = $false }
    Start-StandIn $StandIn $answers
    Start-Process $Setup -ArgumentList '--quiet', '--code', 'DEMO-ENROL-CODE', '--server', 'http://localhost:5080' -Wait
    if ($null -eq (Wait-For { Get-Window $title } 90)) { throw 'The first person got no notice.' }
    Press-Button (Get-OpenWindow $title) 'I have read this'
    Wait-For { @(Get-Uploads 'notices').Count -eq 1 } 20 | Out-Null
    $mine = Get-Fingerprint ([Security.Principal.WindowsIdentity]::GetCurrent().User.Value)

    New-Second
    $theirs = Get-Fingerprint (Get-LocalUser $second).SID.Value
    Switch-To $second
    $facts.sessions = @(query.exe session)
    $facts.secondsToNotice = As-Second { Wait-For { Get-Window $title } 90 } 120
    As-Second { Close-Start; Save-Screen 'notice-of-the-second.png' } | Out-Null
    $checks['the second person gets a notice of their own'] = $null -ne $facts.secondsToNotice -and @(Get-Uploads 'notices').Count -eq 1
    $checks['each has a helper with their own rights'] = @(Get-HelperOf $second).Count -eq 1 -and @(Get-HelperOf $env:USERNAME).Count -eq 1
    As-Second { Start-Process charmap.exe; Start-Sleep -Seconds 8; Get-Process charmap | Stop-Process } | Out-Null
    $confirmedAt = [datetimeoffset]::UtcNow
    As-Second { Press-Button (Get-OpenWindow $title) 'I have read this' } | Out-Null
    Wait-For { @(Get-Uploads 'notices').Count -eq 2 } 20 | Out-Null
    $notices = @(Get-Uploads 'notices')
    $checks['each confirmation has its own account'] = $notices.Count -eq 2 -and $notices[0].account -eq $mine -and $notices[1].account -eq $theirs

    # The second one works for a while.
    # A minute of a PC goes to one account, the one that had most of it. So this begins in a minute of their own.
    Start-Sleep -Seconds (61 - (Get-Date).Second)
    $workedFrom = [datetimeoffset]::UtcNow
    As-Second {
        Open-Program 'notepad.exe'
        Start-Sleep -Seconds 2
        [Hands]::Type(27, 0)
        Start-Sleep -Seconds 100
        Get-Process notepad -ErrorAction SilentlyContinue | Stop-Process
    } 150 | Out-Null

    # Without administrator's rights nobody ends it, reads what it keeps, or removes it.
    $facts.tries = As-Second {
        function Test-It([scriptblock] $Try) { try { & $Try | Out-Null; $true } catch { $false } }
        $all = @(Get-Process DayDeskDeviceManager | Where-Object SessionId -eq 0)
        [ordered]@{
            stops = Test-It { Stop-Service $service -ErrorAction Stop }
            ends = Test-It { $all | Stop-Process -Force -ErrorAction Stop }
            lists = Test-It { Get-ChildItem "$env:ProgramData\DayDesk" -ErrorAction Stop }
            reads = Test-It { [IO.File]::ReadAllBytes("$env:ProgramData\DayDesk\state.dat") }
            deletes = Test-It { Remove-Item "$env:ProgramFiles\DayDesk\DayDeskDeviceManager.exe" -Force -ErrorAction Stop }
            seesOne = $all.Count
        }
    }
    $checks['someone without rights can not stop, read or delete it'] = $facts.tries.seesOne -ge 1 -and
        -not ($facts.tries.stops -or $facts.tries.ends -or $facts.tries.lists -or $facts.tries.reads -or $facts.tries.deletes) -and (Get-Service $service).Status -eq 'Running'

    # Back to the first one.
    $workedTo = [datetimeoffset]::UtcNow
    Switch-To $env:USERNAME
    $backAt = [datetimeoffset]::UtcNow
    Open-Program 'charmap.exe'
    Start-Sleep -Seconds 75
    Get-Process charmap -ErrorAction SilentlyContinue | Stop-Process
    Send-Now
    $apps = @(Get-Uploads 'apps')
    $minutes = @(Get-Uploads 'minutes')
    $facts.apps = @($apps | ForEach-Object { "$($_.account.Substring(0, 6)) $($_.app) $($_.from) $($_.to)" })
    $facts.keys = @($minutes | Group-Object account | ForEach-Object { "$($_.Name.Substring(0, 6)) $(($_.Group | Measure-Object keys -Sum).Sum)" })
    # What was open before the confirmation, or was told of a moment before it, is nowhere.
    $checks['nothing of the second one comes from before they confirmed it'] = @($apps | Where-Object { $_.account -eq $theirs -and ($_.app -match 'Character Map' -or [datetimeoffset] $_.from -lt $confirmedAt) }).Count -eq 0 -and
        @($minutes | Where-Object { $_.account -eq $theirs -and [datetimeoffset] $_.at -lt $confirmedAt.AddMinutes(-1) }).Count -eq 0
    $between = @($apps | Where-Object { [datetimeoffset] $_.to -gt $workedFrom -and [datetimeoffset] $_.from -lt $workedTo })
    $checks['what the second one did is under the second one'] = @($between | Where-Object { $_.account -eq $theirs -and $_.app -match 'Notepad' }).Count -ge 1
    $checks['nothing is noted of the first one meanwhile'] = @($between | Where-Object account -eq $mine).Count -eq 0
    $checks['and after the change it is the first one again'] = @($apps | Where-Object { [datetimeoffset] $_.to -gt $backAt.AddSeconds(10) -and $_.account -eq $mine -and $_.app -match 'Character Map' }).Count -ge 1 -and
        @($apps | Where-Object { [datetimeoffset] $_.from -gt $backAt -and $_.account -eq $theirs }).Count -eq 0
    $checks['the keys are counted for whoever pressed them'] = ($minutes | Where-Object account -eq $theirs | Measure-Object keys -Sum).Sum -eq 27 -and
        -not ($minutes | Where-Object account -eq $mine | Measure-Object keys -Sum).Sum
    $checks['neither is asked for the notice again'] = -not (Get-Window $title) -and @(Get-Uploads 'notices').Count -eq 2
    $checks['the change is no stop'] = @(Get-Uploads 'events').Count -eq 0

    # The second one removes it, without administrator's rights and with the approver's code.
    Switch-To $second
    $facts.removal = As-Second {
        $command = (Get-ItemProperty 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\DayDeskDeviceManager').UninstallString
        Start-Process ($command -split '"')[1] -ArgumentList 'uninstall'
        function Set-Box([string] $Text) {
            $kind = New-Object System.Windows.Automation.PropertyCondition([System.Windows.Automation.AutomationElement]::ControlTypeProperty, [System.Windows.Automation.ControlType]::Edit)
            (Get-OpenWindow $removal).FindFirst('Descendants', $kind).GetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern).SetValue($Text)
        }
        function Wait-Text([string] $Text) { $null -ne (Wait-For { (Get-WindowTexts (Get-Window $removal)) -contains $Text } 20) }
        Wait-For { Get-Window $removal } 30 | Out-Null
        Set-Box '40128338'
        Press-Button (Get-OpenWindow $removal) 'Send code to approver'
        $asked = Wait-Text 'We emailed a 6-digit code to the approver. Ask them for it.'
        Set-Box '271604'
        Press-Button (Get-OpenWindow $removal) 'Approve and uninstall'
        $approved = Wait-Text 'Approved. Uninstall is running.'
        Save-Screen 'removal-by-the-second.png'
        # Windows' question for an administrator would be this program.
        [ordered]@{ asked = $asked; approved = $approved; windowsAsks = [bool](Get-Process consent -ErrorAction SilentlyContinue) }
    } 120
    $checks['the code is enough to remove it, without an administrator'] = $facts.removal.asked -and $facts.removal.approved -and -not $facts.removal.windowsAsks -and
        $null -ne (Wait-For { -not (Test-Path $listKey) -and -not (Test-Path $programFolder) } 120)
}
catch {
    $checks["stopped early: $_ $($_.ScriptStackTrace)"] = $false
    $facts.sessionsAtTheEnd = @(query.exe session)
    try { As-Second { Save-Screen 'stopped.png' } 20 | Out-Null } catch { }
}
finally {
    $ErrorActionPreference = 'Continue'
    Copy-Item "$dataFolder\program.log" $OutFolder -ErrorAction SilentlyContinue
    try { if (Get-SessionOf $env:USERNAME) { Switch-To $env:USERNAME } } catch { $facts.notBack = "$_" }
    if ($session = Get-SessionOf $second) { logoff.exe $session }
    if ($far) { Stop-Process -Id $far.Id -ErrorAction SilentlyContinue }
    foreach ($entry in 'DefaultUserName', 'DefaultDomainName', 'DefaultPassword', 'AutoAdminLogon', 'ForceAutoLogon') {
        if ($null -ne $signsInBefore.$entry) { Set-ItemProperty $winlogon $entry $signsInBefore.$entry }
        else { Remove-ItemProperty $winlogon $entry -ErrorAction SilentlyContinue }
    }
    if (-not $isForOne) {
        cmdkey /delete:TERMSRV/127.0.0.2 | Out-Null
        Set-ItemProperty 'HKLM:\SYSTEM\CurrentControlSet\Control\Terminal Server' fDenyTSConnections 1
    }
    Remove-LocalUser $second -ErrorAction SilentlyContinue
    Copy-Item "$both\*.png" $OutFolder -ErrorAction SilentlyContinue
    Remove-Item $both -Recurse -Force -ErrorAction SilentlyContinue
    $left = Remove-Program
    $checks["nothing stays behind $left"] = -not $left
    if ($server) { Stop-Process -Id $server.Id -ErrorAction SilentlyContinue }
    Write-Verdict
}
