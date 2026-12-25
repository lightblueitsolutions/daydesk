# M16 trial: an alert on the person's own PC with its dispute, and the question after idle time. For a throwaway machine only.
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
$alertTitle = 'Alert on your account'
$idleTitle = 'Welcome back'

Add-Type @'
using System; using System.Runtime.InteropServices;
public static class Hand {
    [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr window);
    [DllImport("user32.dll")] static extern void mouse_event(uint what, int x, int y, int data, IntPtr extra);
    public static void Move() { mouse_event(1, 7, 3, 0, IntPtr.Zero); }
}
'@
function New-Alert([string] $Title, [string] $Text) {
    @{ name = 'alert'; id = [guid]::NewGuid().ToString(); at = (Get-Date).ToUniversalTime().ToString('o'); title = $Title; text = $Text }
}
function Write-In($Window, [string] $Text) {
    $boxes = New-Object System.Windows.Automation.PropertyCondition([System.Windows.Automation.AutomationElement]::ControlTypeProperty, [System.Windows.Automation.ControlType]::Edit)
    $Window.FindFirst('Descendants', $boxes).GetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern).SetValue($Text)
}
# Nobody touches anything for longer than the settings allow, and then a hand is back at the mouse.
function Leave-AndComeBack {
    [Hand]::Move()
    Start-Sleep -Seconds 75
    [Hand]::Move()
}

try {
    if (Get-Service $service -ErrorAction SilentlyContinue) { throw 'DayDesk is already on this machine.' }
    $alert = New-Alert 'Late start' 'First activity 09:58, shift starts 09:30.'
    Set-Answer -Version 1 -Record $true -Interactive -IdleAfter 1 -Commands $alert
    Start-StandIn $StandIn $answers
    Start-Process $Setup -ArgumentList '--quiet', '--code', 'DEMO-ENROL-CODE', '--server', 'http://localhost:5080' -Wait
    Wait-For { Get-Window $title } 60 | Out-Null
    Start-Sleep -Seconds 5
    $checks['no alert shows before the notice is confirmed'] = -not (Get-Window $alertTitle)
    Press-Button (Get-Window $title) 'I have read this'

    # Someone writes in another program meanwhile, and goes on doing so.
    Start-Process notepad.exe
    Wait-For { Get-Process notepad -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowHandle -ne 0 } } 30 | Out-Null
    $other = Get-Process notepad | Where-Object { $_.MainWindowHandle -ne 0 } | Select-Object -First 1
    [Hand]::SetForegroundWindow($other.MainWindowHandle) | Out-Null
    $before = [Hand]::GetForegroundWindow()
    $facts.alertAfter = Wait-For { Get-Window $alertTitle } 90
    Start-Sleep -Seconds 1
    $checks['the alert does not take the keyboard'] = $before -ne [IntPtr]::Zero -and [Hand]::GetForegroundWindow() -eq $before
    $window = Get-OpenWindow $alertTitle
    Save-Screen 'alert.png'
    $facts.alertTexts = Get-WindowTexts $window
    $checks['the alert says what it is'] = @($facts.alertTexts) -contains "Late start $([char]0xB7) First activity 09:58, shift starts 09:30."
    Write-In $window 'I was at the bank for the company deposit.'
    Press-Button $window 'Send dispute'
    $facts.disputeAfter = Wait-For { @(Get-Uploads 'disputes').Count } 30
    $dispute = @(Get-Uploads 'disputes')
    $facts.dispute = $dispute
    $checks['the dispute is there within seconds, with the alert that it is about'] = $facts.disputeAfter -lt 15 -and $dispute.Count -eq 1 -and
        $dispute[0].alert -eq $alert.id -and $dispute[0].comment -eq 'I was at the bank for the company deposit.' -and $dispute[0].account -match '^[0-9a-f]{64}$'
    $checks['the person hears that it was sent'] = $null -ne (Wait-For { $w = Get-Window $alertTitle; $w -and (Get-WindowTexts $w) -contains 'Dispute sent to your manager' } 8)
    Save-Screen 'alert-sent.png'
    $checks['the window goes away by itself'] = $null -ne (Wait-For { -not (Get-Window $alertTitle) } 10)

    # The site says it for 10 minutes. The program starts again in them.
    Send-Now
    Start-Sleep -Seconds 70
    $checks['the same alert never shows twice'] = -not (Get-Window $alertTitle)

    [Hand]::SetForegroundWindow($other.MainWindowHandle) | Out-Null
    $before = [Hand]::GetForegroundWindow()
    Leave-AndComeBack
    $facts.questionAfter = Wait-For { Get-Window $idleTitle } 15
    Start-Sleep -Seconds 1
    $checks['nor does the question'] = [Hand]::GetForegroundWindow() -eq $before
    $window = Get-OpenWindow $idleTitle
    Save-Screen 'idle.png'
    $facts.idleTexts = Get-WindowTexts $window
    # Windows gives the sentence more than once: as the text, and as the name of the choices under it.
    $checks['whoever comes back is asked'] = @($facts.idleTexts | Where-Object { $_ -match '^You were away \dm \(\d\d:\d\d.\d\d:\d\d\)\. What were you doing\?$' } | Select-Object -Unique).Count -eq 1
    Press-Button $window 'Phone call'
    Write-In $window 'With the transporter'
    Save-Screen 'idle-picked.png'
    Press-Button $window 'Save'
    Wait-For { @(Get-Uploads 'idleAnswers').Count } 30 | Out-Null
    Save-Screen 'idle-saved.png'
    $told = @(Get-Uploads 'idleAnswers')
    $facts.idleAnswer = $told
    $took = if ($told) { (([datetimeoffset]$told[0].to) - ([datetimeoffset]$told[0].from)).TotalSeconds }
    $checks['the answer is there with its time and its note'] = $told.Count -eq 1 -and $told[0].answer -eq 'phone_call' -and $told[0].note -eq 'With the transporter' -and $took -ge 70 -and $took -lt 90

    # In Background mode nothing of this shows.
    Set-Answer -Version 2 -Record $true -IdleAfter 1 -Commands (New-Alert 'Long idle' 'Idle for 40 minutes (limit 30)')
    Start-Sleep -Seconds 65
    Leave-AndComeBack
    Start-Sleep -Seconds 5
    Save-Screen 'background.png'
    $checks['in Background mode nothing shows'] = -not (Get-Window $alertTitle) -and -not (Get-Window $idleTitle)
    $checks['and nothing more is told'] = @(Get-Uploads 'idleAnswers').Count -eq 1 -and @(Get-Uploads 'disputes').Count -eq 1
}
catch {
    $checks["stopped early: $_ $($_.ScriptStackTrace)"] = $false
    Save-Screen 'stopped.png'
}
finally {
    $ErrorActionPreference = 'Continue'
    Copy-Item "$dataFolder\program.log" $OutFolder -ErrorAction SilentlyContinue
    $left = Remove-Program
    $checks["nothing stays behind $left"] = -not $left
    Get-Process notepad -ErrorAction SilentlyContinue | Stop-Process -ErrorAction SilentlyContinue
    if ($server) { Stop-Process -Id $server.Id -ErrorAction SilentlyContinue }
    Write-Verdict
}
