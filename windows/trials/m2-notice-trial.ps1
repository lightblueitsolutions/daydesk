# M2 trial: the monitoring notice, the Windows account and the hardware. For a throwaway machine only.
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
$title = 'This PC is monitored'

function Set-Answer([int] $Version, [bool] $Record) {
    $settings = @{ version = $Version; record = $Record }
    if ($Record) {
        $settings += @{
            idleAfterMinutes = 5; company = $company; noticeVersion = 1; wholePcSignals = $true; accounts = @()
            otherAccounts = @{ record = $true; mode = 'background'; privateTime = $false; screenshots = $null }
        }
    }
    @{ settings = $settings } | ConvertTo-Json -Depth 6 | Out-File $answers -Encoding ascii
}
# PowerShell hands one thing back as itself, not as a list of one, so wrap each call in @( ) before counting.
function Get-Uploads([string] $Part) { @(Get-Messages 'upload-batch' | ForEach-Object { $_.body.$Part } | Where-Object { $_ }) }

try {
    if (Get-Service $service -ErrorAction SilentlyContinue) { throw 'DayDesk is already on this machine.' }
    Set-Answer -Version 1 -Record $false
    Start-StandIn $StandIn $answers
    Start-Process $Setup -ArgumentList '--quiet', '--code', 'DEMO-ENROL-CODE', '--server', 'http://localhost:5080' -Wait
    Wait-For { @(Get-Messages 'check-in').Count -gt 0 } 30 | Out-Null
    Start-Sleep -Seconds 8
    $checks['an Unassigned PC runs nothing in the account and names nobody'] =
        -not (Get-Helper) -and -not (Get-Window $title) -and -not (Get-Messages 'check-in' | Where-Object { $_.body.account })

    Set-Answer -Version 2 -Record $true
    $facts.secondsToNotice = Wait-For { Get-Window $title } 90
    $window = Get-Window $title
    $checks['the notice shows within a minute and a half'] = $null -ne $window
    Start-Sleep -Seconds 1
    Save-Screen 'notice.png'
    $room = [System.Windows.Forms.Screen]::PrimaryScreen.WorkingArea
    $place = $window.Current.BoundingRectangle
    $checks['the whole notice is in sight'] = $place.Top -ge $room.Top -and $place.Bottom -le $room.Bottom -and $place.Left -ge $room.Left -and $place.Right -le $room.Right
    $texts = (Get-WindowTexts $window) -join "`n"
    $facts.notice = $texts
    $checks["the notice names the customer from its own record"] = $texts -match [regex]::Escape($company) -and $texts -notmatch 'Demo Exports'
    $helper = Get-Helper
    $checks['the helper runs as the person who is signed in'] = (Invoke-CimMethod $helper -MethodName GetOwner).User -eq $env:USERNAME
    $checks['nothing was confirmed before the button was pressed'] = @(Get-Uploads 'notices').Count -eq 0

    $sid = [Security.Principal.WindowsIdentity]::GetCurrent().User.Value
    $hash = [Security.Cryptography.SHA256]::Create().ComputeHash([Text.Encoding]::UTF8.GetBytes($sid))
    $print = -join ($hash | ForEach-Object { $_.ToString('x2') })
    Wait-For { Get-Messages 'check-in' | Where-Object { $_.body.account } } 20 | Out-Null
    $named = @(Get-Messages 'check-in' | ForEach-Object { $_.body.account } | Where-Object { $_ })
    $checks['the account is named by its fingerprint'] = $named.Count -gt 0 -and $named[-1].fingerprint -eq $print -and $named[-1].name -eq "$env:COMPUTERNAME\$env:USERNAME"
    $checks['the security number is never sent'] = -not (Select-String -Path $log -SimpleMatch $sid)

    # Another program that asks the notice to close, as taskkill does without /F.
    & taskkill.exe /PID $helper.ProcessId | Out-Null
    Start-Sleep -Seconds 3
    $window = Get-Window $title
    $checks['the notice stays when another program closes it'] = $null -ne $window -and (Get-Helper).ProcessId -eq $helper.ProcessId -and
        @(Get-Uploads 'notices').Count -eq 0

    Press-Button $window 'I have read this'
    $facts.secondsToConfirmation = Wait-For { @(Get-Uploads 'notices').Count -gt 0 } 20
    $notices = @(Get-Uploads 'notices')
    $checks['the confirmation arrives within seconds, once'] = $notices.Count -eq 1 -and $notices[0].version -eq 1 -and $notices[0].account -eq $print
    $checks['the notice is gone'] = -not (Get-Window $title)

    $hardware = @(Get-Uploads 'hardware')
    $facts.hardware = $hardware
    $checks['the hardware arrives'] = $hardware.Count -eq 1 -and $hardware[0].windows -match 'Windows' -and $hardware[0].memoryMb -gt 1000 -and
        $hardware[0].processor -and @($hardware[0].displays).Count -eq 1 -and $hardware[0].displays[0].width -ge 800

    $first = (Get-Helper).ProcessId
    Stop-Process -Id $first -Force
    $facts.secondsToNewHelper = Wait-For { $now = (Get-Helper).ProcessId; $now -and $now -ne $first } 40
    $checks['a helper that someone ends comes back and is reported'] = $null -ne $facts.secondsToNewHelper -and
        $null -ne (Wait-For { @(Get-Uploads 'events').Count -eq 1 } 20)
    Start-Sleep -Seconds 5
    $checks['the notice is not asked for twice'] = -not (Get-Window $title) -and @(Get-Uploads 'notices').Count -eq 1

    # An update while the helper runs: it comes back, and nobody is blamed.
    $before = (Get-Helper).ProcessId
    Start-Process $Setup -ArgumentList '--quiet', '--server', 'http://localhost:5080' -Wait
    $facts.secondsToHelperAfterUpdate = Wait-For { $now = (Get-Helper).ProcessId; $now -and $now -ne $before } 60
    Start-Sleep -Seconds 5
    $checks['after an update the helper is back, without a notice or an event'] = $null -ne $facts.secondsToHelperAfterUpdate -and
        -not (Get-Window $title) -and @(Get-Uploads 'events').Count -eq 1
    $checks['the old program is gone'] = @(Get-ChildItem $programFolder).Count -eq 1

    Set-Answer -Version 3 -Record $false
    $facts.secondsToEnd = Wait-For { -not (Get-Helper) } 90
    $checks['the helper ends when the PC may no longer record'] = $null -ne $facts.secondsToEnd
    $checks['that is not reported as tampering'] = @(Get-Uploads 'events').Count -eq 1
}
catch {
    $checks["stopped early: $_ $($_.ScriptStackTrace)"] = $false
}
finally {
    $ErrorActionPreference = 'Continue'
    Copy-Item "$dataFolder\program.log" $OutFolder -ErrorAction SilentlyContinue
    $left = Remove-Program
    $checks["nothing stays behind $left"] = -not $left
    if ($server) { Stop-Process -Id $server.Id -ErrorAction SilentlyContinue }
    Write-Verdict
}
