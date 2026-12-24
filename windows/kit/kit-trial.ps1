# Trial of the PC tests in DayDesk-PC-tests.cmd: stopped and closed in the middle, and then from start to end. For a
# throwaway machine with Windows Server 2022 only, whose taskbar and Notepad are those of Windows 10.
param(
    [Parameter(Mandatory)] [string] $Setup,
    [Parameter(Mandatory)] [string] $StandIn,
    [Parameter(Mandatory)] [string] $OutFolder
)
$ErrorActionPreference = 'Stop'
. "$PSScriptRoot\..\trials\shared.ps1"
New-Item -ItemType Directory -Force $OutFolder | Out-Null
$log = Join-Path $OutFolder 'server.jsonl'
$answers = Join-Path $OutFolder 'answers.json'
$company = 'Trial Company Private Limited'
$notice = 'This PC is monitored'
$kit = Join-Path $PSScriptRoot 'DayDesk-PC-tests.cmd'
$folder = "$env:LOCALAPPDATA\DayDesk-PC-tests"
$onDesktop = Join-Path ([Environment]::GetFolderPath('Desktop')) 'DayDesk PC test results.txt'
$rules = [ordered]@{ site = [guid]::NewGuid(); video = [guid]::NewGuid(); word = [guid]::NewGuid() }
$told = @(
    @{ id = $rules.site; type = 'web'; minutes = 0; sites = @('example.com'); do = @{ block = $true } }
    @{ id = $rules.video; type = 'web'; minutes = 1; sites = @('youtube.com'); do = @{ warn = $true } }
    @{ id = $rules.word; type = 'word'; words = 'daydesktest'; do = @{ screenshot = $true } })
$pictures = @{ everyMinutes = 60; blur = $false }

function Get-Part([string] $Role) { Get-CimInstance Win32_Process -Filter "Name='powershell.exe'" | Where-Object { $_.CommandLine -match "kit\.ps1.* -Role $Role " } | Select-Object -First 1 }
function Get-Routes { @(Get-NetRoute -PolicyStore ActiveStore | Where-Object { $_.DestinationPrefix -in '0.0.0.0/0', '::/0' } | ForEach-Object { "$($_.DestinationPrefix) $($_.InterfaceIndex) $($_.NextHop) $($_.RouteMetric)" } | Sort-Object) -join '; ' }
function Test-Site { try { $c = New-Object Net.Sockets.TcpClient; $c.BeginConnect('example.com', 443, $null, $null).AsyncWaitHandle.WaitOne(5000) -and $c.Connected } catch { $false } finally { $c.Close() } }
function Get-Sign {
    foreach ($kind in 'Shell_TrayWnd', 'NotifyIconOverflowWindow') {
        $of = New-Object System.Windows.Automation.PropertyCondition([System.Windows.Automation.AutomationElement]::ClassNameProperty, $kind)
        $bar = [System.Windows.Automation.AutomationElement]::RootElement.FindFirst('Children', $of)
        if ($bar) { $bar.FindAll('Descendants', [System.Windows.Automation.Condition]::TrueCondition) | Where-Object { $_.Current.Name -match '^DayDesk(: Private time is on)?$' } | ForEach-Object { $_.Current.Name } }
    }
}
# A folder of the last run would say that this one has got further than it has.
function Start-Kit([string] $Only) {
    Remove-Item $folder -Recurse -Force -ErrorAction SilentlyContinue
    Remove-Item $onDesktop -ErrorAction SilentlyContinue
    $just = if ($Only) { " -Only `"$Only`"" }
    $words = "/c `"`"$kit`" -Trial$just`""
    $script:open = Start-Process cmd.exe -ArgumentList $words -PassThru
    if ($null -eq (Wait-For { Get-Window 'PC tests for DayDesk' } 60)) { Save-Screen 'no-kit.png'; throw 'The small window of the tests did not come.' }
    Save-Screen "start-$Only.png"
    Press-Button (Get-Window 'PC tests for DayDesk') 'Start'
}
function Test-Finished { Test-Path "$folder\clean.txt" }
function Close-Kit {
    $window = Get-Window 'PC tests for DayDesk'
    if ($window) { Wait-For { (Get-WindowTexts (Get-Window 'PC tests for DayDesk')) -contains 'Close' } 20 | Out-Null; Press-Button (Get-Window 'PC tests for DayDesk') 'Close' }
    $null -ne (Wait-For { $open.HasExited -and -not (Get-Part '\w+') } 60)
}
function Test-Left {
    @(
        if ((Get-Routes) -ne $routes) { "routes: $(Get-Routes)" }
        if (-not (Wait-For { Test-Site } 30)) { 'no internet' }
        if ((Get-Sign) -match 'Private') { 'Private time' }
        if (Test-Path "$folder\routes.xml") { 'routes.xml' }
        Get-CimInstance Win32_Process | Where-Object { $_.Name -in 'notepad.exe', 'chrome.exe' -and $_.CommandLine -like '*DayDesk-PC-tests*' } | ForEach-Object { $_.Name }
    ) -join ', '
}

try {
    if (Get-Service $service -ErrorAction SilentlyContinue) { throw 'DayDesk is already on this machine.' }
    $scanner = "$env:ProgramFiles\Windows Defender\MpCmdRun.exe"
    if (Test-Path $scanner) { $facts.defender = (& $scanner -Scan -ScanType 3 -File $kit -DisableRemediation 2>&1 | Out-String).Trim() }
    Set-Answer -Version 1 -Record $true -Interactive -Screenshots $pictures -Rules $told -IdleAfter 1
    Start-StandIn $StandIn $answers
    Start-Process $Setup -ArgumentList '--quiet', '--code', 'DEMO-ENROL-CODE', '--server', 'http://localhost:5080' -Wait
    Press-Button (Get-OpenWindow $notice) 'I have read this'
    Wait-For { Get-Sign } 30 | Out-Null
    $routes = Get-Routes
    $facts.routes = $routes

    # PROBE
    $probe = {
        foreach ($kind in 'Shell_TrayWnd', 'NotifyIconOverflowWindow') {
            $of = New-Object System.Windows.Automation.PropertyCondition([System.Windows.Automation.AutomationElement]::ClassNameProperty, $kind)
            $bar = [System.Windows.Automation.AutomationElement]::RootElement.FindFirst('Children', $of)
            "$kind there=$($null -ne $bar)"
            $h = [Probe]::FindWindowEx([IntPtr]::Zero, [IntPtr]::Zero, $kind, $null)
            "$kind handle=$h"
            if ($h -ne [IntPtr]::Zero) { [System.Windows.Automation.AutomationElement]::FromHandle($h).FindAll('Descendants', [System.Windows.Automation.Condition]::TrueCondition) | ForEach-Object { "  $($_.Current.ClassName) '$($_.Current.Name)' $($_.Current.ControlType.ProgrammaticName) off=$($_.Current.IsOffscreen) $($_.Current.BoundingRectangle)" } }
            if ($h -ne [IntPtr]::Zero) { [System.Windows.Automation.AutomationElement]::FromHandle($h).FindAll('Descendants', [System.Windows.Automation.Condition]::TrueCondition) | Where-Object { $_.Current.ClassName -eq 'ToolbarWindow32' } | ForEach-Object { "  bar '$($_.Current.Name)' handle $($_.Current.NativeWindowHandle) buttons $([Probe]::SendMessage([IntPtr]$_.Current.NativeWindowHandle, 0x418, [IntPtr]0, [IntPtr]0))" } }
        }
        foreach ($p in Get-Process DayDeskDeviceManager) { foreach ($w in [Probe]::WindowsOf($p.Id)) { foreach ($id in 0..3) { $rc = [Probe]::Rect($w, $id); if ($rc -notlike '-*') { "  icon of $($p.Id) window $w id $id : $rc" } } } }
    }
    Add-Type @'
using System; using System.Collections.Generic; using System.Runtime.InteropServices;
public static class Probe {
    [StructLayout(LayoutKind.Sequential)] struct Id { public int Size; public IntPtr Window; public uint Number; public Guid Guid; }
    [StructLayout(LayoutKind.Sequential)] struct Box { public int L, T, R, B; }
    delegate bool Each(IntPtr w, IntPtr x);
    [DllImport("shell32.dll")] static extern int Shell_NotifyIconGetRect(ref Id id, out Box box);
    [DllImport("user32.dll")] static extern bool EnumWindows(Each each, IntPtr x);
    [DllImport("user32.dll")] static extern int GetWindowThreadProcessId(IntPtr w, out int p);
    [DllImport("user32.dll")] public static extern IntPtr SendMessage(IntPtr w, int m, IntPtr a, IntPtr b);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern IntPtr FindWindowEx(IntPtr parent, IntPtr after, string kind, string name);
    public static List<IntPtr> WindowsOf(int process) { var all = new List<IntPtr>(); EnumWindows((w, x) => { int p; GetWindowThreadProcessId(w, out p); if (p == process) all.Add(w); return true; }, IntPtr.Zero); return all; }
    public static string Rect(IntPtr w, int n) { var id = new Id { Window = w, Number = (uint)n }; id.Size = Marshal.SizeOf(typeof(Id)); Box b; int r = Shell_NotifyIconGetRect(ref id, out b); return r < 0 ? "-" + r : r + " " + b.L + "," + b.T + "," + b.R + "," + b.B; }
}
'@
    $facts.probe = @(& $probe)
    $bar = [System.Windows.Automation.AutomationElement]::FromHandle([Probe]::FindWindowEx([IntPtr]::Zero, [IntPtr]::Zero, 'Shell_TrayWnd', $null))
    $bar.FindAll('Descendants', [System.Windows.Automation.Condition]::TrueCondition) | Where-Object { $_.Current.Name -match 'Chevron|hidden icons' } | Select-Object -First 1 | ForEach-Object { $_.GetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern).Invoke() }
    Start-Sleep -Seconds 1
    Save-Screen 'overflow.png'
    $facts.probeOpen = @(& $probe)
    if ($facts.probe) { throw 'probe' }

    # Stop, while Private time is on.
    Start-Kit 'Reminder'
    $facts.privateAfter = Wait-For { (Get-Sign) -match 'Private' } 90
    Start-Sleep -Seconds 8
    Save-Screen 'private.png'
    Press-Button (Get-Window 'PC tests for DayDesk') 'Stop'
    $facts.stoppedAfter = Wait-For { Test-Finished } 60
    $facts.leftByStop = Test-Left
    $checks['Stop ends Private time and closes what was opened'] = $null -ne $facts.privateAfter -and $null -ne $facts.stoppedAfter -and -not $facts.leftByStop
    $checks['and it says that it was stopped'] = (Get-Content $onDesktop -Raw) -match 'Stopped by hand'
    $checks['Close ends every part of it'] = Close-Kit

    # The window with the tests is closed while the internet is off.
    foreach ($part in 'Main', 'Net') {
        Start-Kit 'No internet'
        $off = Wait-For { (Get-Content "$folder\net-state.txt" -ErrorAction SilentlyContinue) -eq 'off' } 120
        $facts["offAfter$part"] = $off
        $gone = -not (Get-Routes)
        $ends = Get-Part $part
        Stop-Process -Id $ends.ProcessId -Force
        $facts["backAfter$part"] = Wait-For { (Get-Routes) -eq $routes } 30
        Wait-For { Test-Finished } 180 | Out-Null
        $facts["leftBy$part"] = Test-Left
        $checks["the internet comes back when $part is closed"] = $null -ne $off -and $gone -and $null -ne $facts["backAfter$part"] -and $facts["backAfter$part"] -lt 20 -and -not $facts["leftBy$part"]
        $checks["and every part ends after $part is closed"] = Close-Kit
    }

    # From start to end. What someone does on the website in between is done here when it waits for it.
    $begun = (Get-Date).ToUniversalTime()
    Start-Kit
    $facts.waitsAfter = Wait-For { (Test-Path "$folder\waiting.txt") -or (Test-Finished) } 2700
    Save-Screen 'waits.png'
    Set-Answer -Version 2 -Record $true -Screenshots $pictures -Rules $told -IdleAfter 1
    $facts.finishedAfter = Wait-For { Test-Finished } 900
    Start-Sleep -Seconds 2
    Save-Screen 'finished.png'
    $steps = @(Get-Content "$folder\steps.json" -Raw | ConvertFrom-Json | ForEach-Object { $_ })
    $facts.steps = @($steps | ForEach-Object { "$($_.from) $($_.to) $($_.step): $($_.result). $($_.said)" })
    $checks['all nine steps were done'] = $steps.Count -eq 9
    foreach ($step in $steps) { $checks["$($step.step): $($step.said)"] = $step.result -eq 'passed' }
    $facts.leftAtTheEnd = Test-Left
    $checks['everything is as it was'] = -not $facts.leftAtTheEnd
    $facts.onDesktop = @(Get-Content $onDesktop)
    $checks['the results are on the Desktop'] = $facts.onDesktop.Count -ge 10
    Copy-Item "$folder\pictures\*" $OutFolder -ErrorAction SilentlyContinue
    $checks['Close ends every part of it at the end'] = Close-Kit

    # What the website would have of it.
    Send-Now
    $checks['the word fired'] = @(Get-Uploads 'ruleFires' | Where-Object rule -eq $rules.word).Count -ge 1
    $checks['the blocked site fired'] = @(Get-Uploads 'ruleFires' | Where-Object { $_.rule -eq $rules.site -and $_.block -eq 'done' }).Count -ge 2
    $facts.notes = @(Get-Uploads 'ruleAnswers' | ForEach-Object note)
    $checks['the reason arrived'] = $facts.notes -contains 'test by the kit'
    $facts.idle = @(Get-Uploads 'idleAnswers')
    $checks['the answer after the pause arrived'] = $facts.idle.Count -eq 1
    $facts.prints = @(Get-Uploads 'prints')
    $checks['the print arrived'] = $facts.prints.Count -eq 1 -and $facts.prints[0].pages -eq 1 -and $facts.prints[0].document -match 'DayDesk print test'
    $keys = $steps | Where-Object step -eq 'Key count'
    $day = (Get-Date).ToString('yyyy-MM-dd')
    $first = ([datetime]"$day $($keys.said -replace '^.*from (\d\d:\d\d) to.*$', '$1')").ToUniversalTime()
    $last = ([datetime]"$day $($keys.said -replace '^.* to (\d\d:\d\d)\..*$', '$1')").ToUniversalTime()
    $facts.keyMinutes = @(Get-Uploads 'minutes' | Where-Object { ([datetimeoffset]$_.at).UtcDateTime -ge $first -and ([datetimeoffset]$_.at).UtcDateTime -le $last } | ForEach-Object { "$($_.at) $($_.keys)" })
    $facts.keys = (Get-Uploads 'minutes' | Where-Object { ([datetimeoffset]$_.at).UtcDateTime -ge $first -and ([datetimeoffset]$_.at).UtcDateTime -le $last } | Measure-Object keys -Sum).Sum
    $checks['1,000 keys are 1,000 in the minutes that it names'] = $facts.keys -eq 1000
    $checks['nothing of it looks like tampering'] = @(Get-Uploads 'events' | Where-Object kind -eq 'tamper').Count -eq 0
}
catch {
    $checks["stopped early: $_ $($_.ScriptStackTrace)"] = $false
    Save-Screen 'stopped.png'
}
finally {
    $ErrorActionPreference = 'Continue'
    Copy-Item "$folder\pictures\*", "$folder\steps.json", "$dataFolder\program.log" $OutFolder -ErrorAction SilentlyContinue
    $left = Remove-Program
    $checks["nothing stays behind $left"] = -not $left
    if ($server) { Stop-Process -Id $server.Id -ErrorAction SilentlyContinue }
    Write-Verdict
}
