# M14 trial: the menu in the taskbar, Private time, copies, the network and failed sign-ins. For a throwaway machine only.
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
$logon = '{0CCE9215-69AE-11D9-BED3-505054503030}'

Add-Type @'
using System; using System.Runtime.InteropServices; using System.Threading;
public static class Person {
    [DllImport("user32.dll")] static extern bool SetCursorPos(int x, int y);
    [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr window);
    [DllImport("user32.dll")] static extern void mouse_event(uint what, int x, int y, int data, IntPtr extra);
    [DllImport("advapi32.dll", CharSet = CharSet.Unicode, SetLastError = true)] static extern bool LogonUser(string name, string place, string password, int type, int provider, out IntPtr token);
    public static void ClickAt(double x, double y) { SetCursorPos((int)x, (int)y); Thread.Sleep(200); mouse_event(2, 0, 0, 0, IntPtr.Zero); Thread.Sleep(50); mouse_event(4, 0, 0, 0, IntPtr.Zero); }
    public static bool FailsToSignIn(string name) { IntPtr token; return !LogonUser(name, ".", "not the password", 2, 0, out token); }
}
'@
function Get-Noted { (auditpol /get /subcategory:$logon /r | ConvertFrom-Csv).'Inclusion Setting' }
function Click-On($Thing) { $box = $Thing.Current.BoundingRectangle; [Person]::ClickAt($box.X + $box.Width / 2, $box.Y + $box.Height / 2) }
# The button of an open window in the taskbar is named by its program too, and is no sign.
function Find-Named($In, [string] $Start) {
    $In.FindAll('Descendants', [System.Windows.Automation.Condition]::TrueCondition) |
        Where-Object { $_.Current.Name -like "$Start*" -and $_.Current.Name -notlike '*running window*' } | Select-Object -First 1
}
function Get-Top([string] $Class) {
    $named = New-Object System.Windows.Automation.PropertyCondition([System.Windows.Automation.AutomationElement]::ClassNameProperty, $Class)
    [System.Windows.Automation.AutomationElement]::RootElement.FindFirst('Children', $named)
}
# Windows keeps new signs behind its small arrow.
function Get-Sign {
    $bar = Get-Top 'Shell_TrayWnd'
    if ($sign = Find-Named $bar 'DayDesk') { return $sign }
    $more = Get-Top 'TopLevelWindowForOverflowXamlIsland'
    if (-not $more -or $more.Current.IsOffscreen) {
        if ($arrow = Find-Named $bar 'Show Hidden Icons') { Click-On $arrow }
        Start-Sleep -Seconds 1
        $more = Get-Top 'TopLevelWindowForOverflowXamlIsland'
    }
    if ($more) { return Find-Named $more 'DayDesk' }
}
function Open-Private {
    Wait-For { $script:sign = Get-Sign; $null -ne $sign } 20 | Out-Null
    if (-not $sign) { throw 'There is no DayDesk sign in the taskbar.' }
    $script:signName = $sign.Current.Name
    Click-On $sign
    Wait-For { Get-Window 'DayDesk' } 10 | Out-Null
    Start-Sleep -Milliseconds 500
    Save-Screen "menu-$(@(Get-ChildItem $OutFolder -Filter 'menu-*').Count + 1).png"
    $menu = Get-Window 'DayDesk'
    if (-not $menu) { throw 'The menu did not open.' }
    Press-Button $menu 'Private time'
    Wait-For { Get-Window 'Private time' } 10 | Out-Null
    return Get-Window 'Private time'
}
function Copy-Text([string] $Text) { Set-Clipboard $Text; Start-Sleep -Seconds 1 }

try {
    if (Get-Service $service -ErrorAction SilentlyContinue) { throw 'DayDesk is already on this machine.' }
    # As on most PCs: Windows writes down who signed in, and not who failed to.
    auditpol /set /subcategory:$logon /success:enable /failure:disable | Out-Null
    Set-Answer -Version 1 -Record $true -Interactive
    Start-StandIn $StandIn $answers
    Start-Process $Setup -ArgumentList '--quiet', '--code', 'DEMO-ENROL-CODE', '--server', 'http://localhost:5080' -Wait
    Wait-For { Get-Window $title } 60 | Out-Null
    Copy-Text 'before the notice'
    [Person]::FailsToSignIn($env:USERNAME) | Out-Null
    Start-Sleep -Seconds 10
    $facts.signBefore = (Get-Sign).Current.Name
    $checks['before the notice is confirmed there is no sign'] = -not $facts.signBefore
    $facts.waitingBefore = @(Get-ChildItem "$dataFolder\waiting" -ErrorAction SilentlyContinue | ForEach-Object Name)
    $checks['and nothing is kept'] = -not $facts.waitingBefore
    Save-Screen 'before.png'
    Press-Button (Get-Window $title) 'I have read this'
    Wait-For { (Get-Noted) -eq 'Success and Failure' } 30 | Out-Null
    $checks['Windows writes down who fails to sign in'] = (Get-Noted) -eq 'Success and Failure'
    Start-Sleep -Seconds 8

    Copy-Text 'Total value 18,450.00'
    [Person]::FailsToSignIn($env:USERNAME) | Out-Null
    Start-Sleep -Seconds 2
    [Person]::FailsToSignIn('MyPassword1') | Out-Null
    Start-Sleep -Seconds 3

    $window = Open-Private
    Save-Screen 'private-1.png'
    Press-Button $window 'Start private time'
    $began = Get-Date
    $checks['the window says that Private time is on'] = $null -ne (Wait-For { (Get-WindowTexts (Get-Window 'Private time')) -match 'Private time is on' } 10)
    Save-Screen 'private-2.png'
    Copy-Text 'only mine'
    [Person]::FailsToSignIn($env:USERNAME) | Out-Null
    Start-Process notepad.exe
    Start-Sleep -Seconds 65
    # An update is a new start of the program, and Private time goes on after it.
    Send-Now
    Copy-Text 'still only mine'
    # Someone writes in another program meanwhile, with the window closed. After 5 minutes they are reminded.
    $restarted = (Get-Helper | Sort-Object CreationDate | Select-Object -Last 1).CreationDate
    if ($open = Get-Window 'Private time') { Press-Button $open 'Close' }
    [System.Windows.Forms.Cursor]::Position = New-Object Drawing.Point 5, 5
    $other = Get-Process notepad | Where-Object { $_.MainWindowHandle -ne 0 } | Select-Object -First 1
    [Person]::SetForegroundWindow($other.MainWindowHandle) | Out-Null
    $before = [Person]::GetForegroundWindow()
    Wait-For { Get-Window 'Private time' } 330 | Out-Null
    $facts.remindedAfter = [math]::Round(((Get-Date) - $restarted).TotalSeconds)
    Start-Sleep -Seconds 1
    $checks['the reminder does not take the keyboard'] = $before -ne [IntPtr]::Zero -and [Person]::GetForegroundWindow() -eq $before
    $facts.reminder = Get-WindowTexts (Get-OpenWindow 'Private time')
    Save-Screen 'private-reminder.png'
    $checks['after 5 minutes a reminder says that Private time is on'] = $facts.remindedAfter -ge 295 -and $facts.remindedAfter -le 330 -and
        @($facts.reminder -match 'Private time is on').Count -ge 1 -and @($facts.reminder) -contains 'End private time'
    $checks['the reminder goes away by itself'] = $null -ne (Wait-For { -not (Get-Window 'Private time') } 40)
    $window = Open-Private
    $checks['the sign says that Private time is on'] = $signName -like '*Private time is on*'
    $checks['Private time goes on after a new start'] = @((Get-WindowTexts $window) -match 'Private time is on').Count -ge 1
    Press-Button $window 'End private time'
    $checks['the window says that it is over'] = $null -ne (Wait-For { (Get-WindowTexts (Get-Window 'Private time')) -match 'Private time ended. Capture is back on.' } 10)
    $facts.privateSeconds = [math]::Round(((Get-Date) - $began).TotalSeconds)
    Save-Screen 'private-3.png'
    Start-Sleep -Seconds 8
    $checks['and goes away by itself'] = $null -eq (Get-Window 'Private time')
    Copy-Text 'back at work'
    # A browser may try the Windows account by itself. Windows writes that down, and it is nobody's failed sign-in.
    $chrome = "$env:ProgramFiles\Google\Chrome\Application\chrome.exe"
    $browser = "--user-data-dir=$env:TEMP\tries", '--no-first-run', '--no-default-browser-check'
    Start-Process $chrome -ArgumentList ($browser + 'chrome://newtab') -WindowStyle Minimized
    Start-Sleep -Seconds 30
    Start-Process $chrome -ArgumentList ($browser + 'chrome://newtab') -WindowStyle Minimized
    Start-Sleep -Seconds 30
    Get-CimInstance Win32_Process -Filter "Name='chrome.exe'" | Where-Object CommandLine -like '*\tries*' | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
    $facts.tries = @(Get-WinEvent -FilterHashtable @{ LogName = 'Security'; Id = 4625; StartTime = $began.AddMinutes(-3) } -ErrorAction SilentlyContinue |
        ForEach-Object { "$($_.TimeCreated.ToString('HH:mm:ss')) type $($_.Properties[10].Value) reason $('{0:X8}' -f $_.Properties[9].Value) by $($_.Properties[18].Value)" })
    Send-Now
    Wait-For { @(Get-Uploads 'clipboard' | Where-Object text -eq 'back at work').Count } 60 | Out-Null

    $facts.clipboard = @(Get-Uploads 'clipboard' | ForEach-Object text)
    $checks['what was copied comes, and nothing from before the notice or from Private time'] = ($facts.clipboard -join '|') -eq 'Total value 18,450.00|back at work'
    $facts.signIns = @(Get-Uploads 'signIns' | ForEach-Object { "$($_.name)" })
    $checks['two failed sign-ins, and an unknown name is left out'] = ($facts.signIns -join '|') -eq "$env:USERNAME|"
    $back = (Get-Uploads 'privateTimes' | Where-Object to | Select-Object -First 1).to
    # The site counts Private time by whole minutes, and refuses a connection that begins in the last of them.
    $back = ([datetimeoffset]$back).UtcDateTime
    $fullMinute = [datetimeoffset]$back.AddTicks((600000000 - $back.Ticks % 600000000) % 600000000)
    $checks['nothing is noted in the rest of its last minute'] = @(Get-Uploads 'network' | Where-Object { [datetimeoffset]$_.from -ge [datetimeoffset]$back -and [datetimeoffset]$_.from -lt $fullMinute }).Count -eq 0
    $facts.network = @(Get-Uploads 'network' | ForEach-Object { "$($_.id) $($_.from) $($_.to) $($_.kind) $($_.name)" })
    $networks = @(Get-Uploads 'network' | Group-Object id)
    $checks['the network is there, and again after Private time'] = $networks.Count -ge 2 -and
        @(Get-Uploads 'network' | Where-Object { [datetimeoffset]$_.from -ge $fullMinute -and [datetimeoffset]$_.from -lt $fullMinute.AddSeconds(15) }).Count -ge 1 -and @($networks | Where-Object { $_.Group[0].kind -eq 'cable' }).Count -eq $networks.Count
    $facts.privateTimes = @(Get-Uploads 'privateTimes' | ForEach-Object { "$($_.id) $($_.from) $($_.to)" })
    $times = @(Get-Uploads 'privateTimes' | Group-Object id)
    $end = @($times | ForEach-Object { $_.Group } | Where-Object to)
    $checks['Private time comes once, with its beginning and its end'] = $times.Count -eq 1 -and $end.Count -eq 1 -and
        [math]::Abs((([datetimeoffset]$end[0].to) - ([datetimeoffset]$end[0].from)).TotalSeconds - $facts.privateSeconds) -lt 15
    $checks['nothing goes on in Private time'] = @(Get-Uploads 'network' | Where-Object { $_.to -and [datetimeoffset]$_.from -lt [datetimeoffset]$end[0].from -and [datetimeoffset]$_.to -gt ([datetimeoffset]$end[0].from).AddSeconds(2) }).Count -eq 0
    $facts.states = @(Get-Uploads 'minutes' | ForEach-Object { "$($_.at) $($_.state) $($_.keys)" })
    $checks['its minutes are private'] = @(Get-Uploads 'minutes' | Where-Object state -eq 'private').Count -ge 2
    $apps = @(Get-Uploads 'apps' | Where-Object { [datetimeoffset]$_.to -gt ([datetimeoffset]$end[0].from).AddSeconds(2) -and [datetimeoffset]$_.from -lt ([datetimeoffset]$end[0].to).AddSeconds(-2) })
    $facts.appsInPrivate = @($apps | ForEach-Object { "$($_.from) $($_.to) $($_.app)" })
    $checks['no app is noted in it'] = $apps.Count -eq 0
    $checks['what was only mine is nowhere'] = -not (Select-String -Path $log -Pattern 'only mine|before the notice')
    $checks['no USB storage is made up'] = @(Get-Uploads 'usb').Count -eq 0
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
    $facts.noted = Get-Noted
    $checks['Windows writes down what it did before'] = $facts.noted -eq 'Success'
    if ($server) { Stop-Process -Id $server.Id -ErrorAction SilentlyContinue }
    Get-Process notepad -ErrorAction SilentlyContinue | Stop-Process -ErrorAction SilentlyContinue
    Write-Verdict
}
