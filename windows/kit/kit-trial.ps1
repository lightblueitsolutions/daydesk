# Trial of the PC tests in DayDesk-PC-tests.cmd: stopped and closed in the middle, and then from start to end. For a
# throwaway machine only: Windows Server 2022, whose taskbar and Notepad are those of Windows 10, or Windows 11. The
# website's own pages stand in the folder "site" of OutFolder (windows/kit/site).
param(
    [Parameter(Mandatory)] [string] $Setup,
    [Parameter(Mandatory)] [string] $StandIn,
    [Parameter(Mandatory)] [string] $OutFolder,
    [Parameter(Mandatory)] [ValidateSet('stopped', 'whole', 'rest', 'other')] [string] $Part
)
$ErrorActionPreference = 'Stop'
. "$PSScriptRoot\..\trials\shared.ps1"
New-Item -ItemType Directory -Force $OutFolder | Out-Null
$log = Join-Path $OutFolder 'server.jsonl'
$answers = Join-Path $OutFolder 'answers.json'
$company = 'Trial Company Private Limited'
$notice = 'This computer is monitored'
$kit = Join-Path $PSScriptRoot 'DayDesk-PC-tests.cmd'
$folder = "$env:LOCALAPPDATA\DayDesk-PC-tests"
$netFolder = "$env:ProgramFiles\DayDesk-PC-tests"
$atSignIn = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\RunOnce'
$onDesktop = Join-Path ([Environment]::GetFolderPath('Desktop')) 'DayDesk PC test results.txt'
$isEleven = [Environment]::OSVersion.Version.Build -ge 22000
$bars = 'Shell_TrayWnd', $(if ($isEleven) { 'TopLevelWindowForOverflowXamlIsland' } else { 'NotifyIconOverflowWindow' })
$signName = '^(DayDesk )?DayDesk(: Private time is on)?\s*$'
$siteAt = 'http://localhost:5080'
$rules = [ordered]@{ site = [guid]::NewGuid(); video = [guid]::NewGuid(); word = [guid]::NewGuid() }
$told = @(
    @{ id = $rules.site; type = 'web'; minutes = 0; sites = @('example.com'); do = @{ block = $true } }
    @{ id = $rules.video; type = 'web'; minutes = 1; sites = @('youtube.com'); do = @{ warn = $true } }
    @{ id = $rules.word; type = 'word'; words = 'daydesktest'; do = @{ screenshot = $true } })
$pictures = @{ everyMinutes = 60; blur = $false }

Add-Type @'
using System; using System.Runtime.InteropServices;
public static class Hand {
    [DllImport("user32.dll")] static extern bool SetCursorPos(int x, int y);
    [DllImport("user32.dll")] static extern void mouse_event(uint what, int x, int y, uint data, IntPtr extra);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern IntPtr FindWindow(string kind, string name);
    [DllImport("user32.dll")] static extern IntPtr SendMessageTimeout(IntPtr window, uint what, IntPtr a, IntPtr b, uint how, uint longest, out IntPtr answer);
    // What Windows asks each window before it ends.
    public static bool LetsWindowsEnd(string title) { IntPtr answer; return SendMessageTimeout(FindWindow(null, title), 0x11, IntPtr.Zero, IntPtr.Zero, 2, 5000, out answer) != IntPtr.Zero && answer == (IntPtr)1; }
    public static void ClickAt(int x, int y) { SetCursorPos(x, y); System.Threading.Thread.Sleep(200); mouse_event(2, 0, 0, 0, IntPtr.Zero); mouse_event(4, 0, 0, 0, IntPtr.Zero); }
}
'@
function Get-Part([string] $Role) { Get-CimInstance Win32_Process -Filter "Name='powershell.exe'" | Where-Object { $_.CommandLine -match "kit\.ps1.* -Role $Role " } | Select-Object -First 1 }
function Get-Routes { @(Get-NetRoute -PolicyStore ActiveStore | Where-Object { $_.DestinationPrefix -in '0.0.0.0/0', '::/0' } | ForEach-Object { "$($_.DestinationPrefix) $($_.InterfaceIndex) $($_.NextHop) $($_.RouteMetric)" } | Sort-Object) -join '; ' }
function Test-Site { try { $c = New-Object Net.Sockets.TcpClient; $c.BeginConnect('example.com', 443, $null, $null).AsyncWaitHandle.WaitOne(5000) -and $c.Connected } catch { $false } finally { $c.Close() } }
# Behind Windows' small arrow a sign has no name until that is open. Only for when the tests aren't at work.
function Read-Sign {
    $names = foreach ($kind in $bars) {
        $bar = Get-Top $kind
        if ($bar -and -not $bar.Current.IsOffscreen) { Get-WindowTexts $bar | Where-Object { $_ -match $signName } }
    }
    if ($names) { "$(@($names)[0])".Trim() }
}
function Get-Sign {
    foreach ($try in 1..$(if ($isEleven) { 5 } else { 2 })) {
        if ($name = Read-Sign) { return $name }
        if ($isEleven) {
            if ($arrow = Find-Named (Get-Top 'Shell_TrayWnd') 'Show Hidden Icons') { Click-On $arrow }
            # A slow machine takes its time to open them, and one more click before that closes them again.
            Wait-For { Read-Sign } 5 | Out-Null
            if ($name = Read-Sign) { return $name }
            continue
        }
        $of = New-Object System.Windows.Automation.PropertyCondition([System.Windows.Automation.AutomationElement]::ClassNameProperty, 'Shell_TrayWnd')
        Press-Button ([System.Windows.Automation.AutomationElement]::RootElement.FindFirst('Children', $of)) 'Notification Chevron'
        Start-Sleep -Seconds 1
    }
    if ($isEleven) {
        Save-Screen 'no-sign.png'
        $facts.noSign = @(foreach ($kind in $bars) { if ($bar = Get-Top $kind) { "$kind, out of sight: $($bar.Current.IsOffscreen): $(@(Get-WindowTexts $bar) -join ' | ')" } })
    }
}
# Signs come and go, and the others move then: once a click for this one went to the clock. So it is looked for until it
# is what stands at its place.
function Click-Sign {
    $script:at = $null
    $isThere = Wait-For {
        Get-Sign | Out-Null
        foreach ($kind in $bars) {
            $bar = Get-Top $kind
            $sign = if ($bar) { $bar.FindAll('Descendants', [System.Windows.Automation.Condition]::TrueCondition) | Where-Object { $_.Current.Name -match $signName } | Select-Object -First 1 }
            if ($sign) { break }
        }
        if (-not $sign) { return $false }
        $box = $sign.Current.BoundingRectangle
        $script:at = New-Object System.Windows.Point ($box.X + $box.Width / 2), ($box.Y + $box.Height / 2)
        $there = [System.Windows.Automation.AutomationElement]::FromPoint($at)
        $around = [System.Windows.Automation.TreeWalker]::RawViewWalker.GetParent($there)
        $what = if ($isEleven -and $around -and $around.Current.Name -match '^DayDesk') { $around.Current.Name } else { $there.Current.Name }
        $facts.signs += @("$at $what")
        # Windows 11 sometimes knows only the place in which all of them stand.
        $what -match '^DayDesk' -or ($isEleven -and $what -eq 'System tray overflow window.')
    } 20
    if ($null -eq $isThere) { Save-Screen 'no-sign.png'; throw "The DayDesk sign isn't at its place: $at" }
    [Hand]::ClickAt([int]$at.X, [int]$at.Y)
}
# Windows shows a new sign beside its arrow and moves it behind that a little later. Once it did so between the look and the
# click, and the click went to the arrow.
function Open-Private {
    foreach ($try in 1..3) {
        Click-Sign
        if ($null -ne (Wait-For { Get-Window 'DayDesk' } 6)) { break }
        $facts.signs += @('no menu')
    }
    Start-Sleep -Milliseconds 500
    Press-Button (Get-OpenWindow 'DayDesk') 'Private time'
    Get-OpenWindow 'Private time'
}
# A folder of the last run would say that this one has got further than it has.
function Start-Kit([string] $Only, [string[]] $Last, [string] $Press = 'Start') {
    Remove-Item $folder -Recurse -Force -ErrorAction SilentlyContinue
    Remove-Item $onDesktop -ErrorAction SilentlyContinue
    if ($Last) { $Last | Out-File $onDesktop -Encoding utf8 }
    $just = if ($Only) { " -Only `"$Only`"" }
    $words = "/c `"`"$kit`" -Trial -Site $siteAt$just`""
    $script:open = Start-Process cmd.exe -ArgumentList $words -PassThru
    if ($null -eq (Wait-For { Get-Window 'PC tests for DayDesk' } 60)) { Save-Screen 'no-kit.png'; throw 'The small window of the tests did not come.' }
    Save-Screen "start-$Only.png"
    $written = New-Object System.Windows.Automation.PropertyCondition([System.Windows.Automation.AutomationElement]::IsTextPatternAvailableProperty, $true)
    Wait-For {
        $script:saidBefore = "$((Get-Window 'PC tests for DayDesk').FindAll('Descendants', $written) | ForEach-Object { $_.GetCurrentPattern([System.Windows.Automation.TextPattern]::Pattern).DocumentRange.GetText(-1) })"
        $saidBefore -match 'Before you press Start'
    } 20 | Out-Null
    Press-Button (Get-Window 'PC tests for DayDesk') $Press
    # Without one of these steps nobody has to sign in.
    if ($Press -eq 'Start' -and -not $Last -and $Only -notmatch 'Reminder') { Sign-In }
}
# What a person does once, by hand. The made-up site asks for no password.
function Sign-In {
    if ($null -eq (Wait-For { Test-Path "$folder\waiting.txt" } 120)) { Save-Screen 'no-sign-in.png'; throw 'The tests did not ask for the sign-in.' }
    # The page for a second factor has "Sign out" too, and nobody is signed in there yet.
    foreach ($name in 'Sign in', 'Continue') {
        $came = Wait-For {
            $window = Get-SiteBrowser | Where-Object { $_.CommandLine -notlike '*--type=*' } |
                ForEach-Object { Get-Process -Id $_.ProcessId -ErrorAction SilentlyContinue } | Where-Object { $_.MainWindowHandle -ne 0 } | Select-Object -First 1
            $button = if ($window) {
                $named = New-Object System.Windows.Automation.AndCondition(
                    (New-Object System.Windows.Automation.PropertyCondition([System.Windows.Automation.AutomationElement]::NameProperty, $name)),
                    (New-Object System.Windows.Automation.PropertyCondition([System.Windows.Automation.AutomationElement]::ControlTypeProperty, [System.Windows.Automation.ControlType]::Button)))
                [System.Windows.Automation.AutomationElement]::FromHandle($window.MainWindowHandle).FindFirst('Descendants', $named)
            }
            if (-not $button) { return $false }
            if ($name -eq 'Continue') { Start-Sleep -Seconds 10 }
            $button.GetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern).Invoke()
            return $true
        } 60
        Save-Screen "$name.png"
        if ($null -eq $came) { throw "The website did not show `"$name`"." }
    }
}
function Get-SiteBrowser { Get-CimInstance Win32_Process | Where-Object { $_.Name -in 'chrome.exe', 'msedge.exe' -and $_.CommandLine -like '*DayDesk-PC-tests\website*' } }
function Get-Website { Invoke-RestMethod "$siteAt/stand-in/site" }
# Back as a company has it: nobody's mode is their own, 5 minutes, the test rules off, and other rules as they were.
function Test-Website {
    $now = Get-Website
    $facts.website += @($now | ConvertTo-Json -Compress)
    -not $now.mode.'Anjali Thomas' -and $now.idle -eq 5 -and -not $now.rules.'Test Block' -and -not $now.rules.'Test Warning' -and -not $now.rules.'Test word' -and $now.rules.'Somebody''s own rule'
}
# The tests may be writing the file at that moment, and must be able to.
function Read-Lines([string] $Path) {
    $file = [IO.FileStream]::new($Path, 'Open', 'Read', 'ReadWrite, Delete')
    try {
        $text = [IO.StreamReader]::new($file)
        while ($null -ne ($line = $text.ReadLine())) { $line }
    }
    finally { $file.Dispose() }
}
function Get-Said { if (Test-Path $onDesktop) { Read-Lines $onDesktop } }
# What the tests noted of the taskbar and of the browser.
function Save-Notes { foreach ($name in 'signs', 'browser') { if (Test-Path "$folder\$name.txt") { $facts["$name seen"] = @(Read-Lines "$folder\$name.txt") } } }
function Test-Finished { Test-Path "$folder\clean.txt" }
function Close-Kit {
    $window = Get-Window 'PC tests for DayDesk'
    if ($window) { Wait-For { (Get-WindowTexts (Get-Window 'PC tests for DayDesk')) -contains 'Close' } 20 | Out-Null; Press-Button (Get-Window 'PC tests for DayDesk') 'Close' }
    $null -ne (Wait-For { $open.HasExited -and -not (Get-Part '\w+') } 60)
}
$openedByWindows = Join-Path $OutFolder 'opened-by-windows.txt'
$somebodyElse = "cmd.exe /c echo opened> `"$openedByWindows`""
# When Windows 11 opens it late, the tests write it down again a minute later. In that minute nothing stands there.
function Get-Next {
    $facts.nextAfter += @(Wait-For { (Get-Item $atSignIn).Property -contains 'DayDesk PC tests, put back' } 100)
    (Get-ItemProperty $atSignIn).'DayDesk PC tests, put back'
}
function Test-Left([string] $Sign = 'DayDesk') {
    @(
        if ((Get-Routes) -ne $routes) { "routes: $(Get-Routes)" }
        if ($null -eq (Wait-For { Test-Site } 30)) { 'no internet' }
        if (($there = ("$(Get-Sign)".Trim())) -ne $Sign) { "sign: $there" }
        if (Test-Path "$folder\private-time.txt") { 'private-time.txt' }
        if ((Get-Item $atSignIn).Property -match 'DayDesk') { 'what runs at the next sign-in' }
        # Windows 11 opens these minutes after the sign-in, also those that came meanwhile. Then it wasn't the tests. It takes
        # each one off its list first and opens it after that, one after another, so the file can come later.
        if ((Get-Item $atSignIn).Property -notcontains 'Somebody else') { $facts['Windows opened it after'] = "$(Wait-For { Test-Path $openedByWindows } 90)" }
        if (Test-Path $openedByWindows) { Remove-Item $openedByWindows; Set-ItemProperty $atSignIn -Name 'Somebody else' -Value $somebodyElse }
        if ((Get-Item $atSignIn).Property -notcontains 'Somebody else') { "what another program had for the next sign-in is gone" }
        if (Test-Path "$netFolder\routes.xml") { 'routes.xml' }
        Get-CimInstance Win32_Process | Where-Object { $_.Name -in 'notepad.exe', 'chrome.exe', 'msedge.exe' -and $_.CommandLine -like '*DayDesk-PC-tests*' } | ForEach-Object { $_.Name }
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
    if (-not (Test-Path $atSignIn)) { New-Item $atSignIn | Out-Null }
    Set-ItemProperty $atSignIn -Name 'Somebody else' -Value $somebodyElse
    $facts.routes = $routes

    if ($Part -eq 'stopped') {
        # Stop, while Private time is on.
        Start-Kit 'Reminder in'
        # Its own Notepad opens when Private time has begun.
        $facts.privateAfter = Wait-For { Test-Path "$folder\private.txt" } 90
        Start-Sleep -Seconds 5
        Save-Screen 'private.png'
        Save-Notes
        foreach ($title in 'PC tests for DayDesk', 'private - DayDesk test') { $checks["Windows may end while this is open: $title"] = [Hand]::LetsWindowsEnd($title) }
        Press-Button (Get-Window 'PC tests for DayDesk') 'Stop'
        $facts.stoppedAfter = Wait-For { Test-Finished } 60
        $facts.saidByStop = @(Get-Said)
        $facts.leftByStop = Test-Left
        $checks['Stop ends Private time and closes what was opened'] = $null -ne $facts.privateAfter -and $null -ne $facts.stoppedAfter -and -not $facts.leftByStop
        $checks['and it says that it was stopped'] = (Get-Content $onDesktop -Raw) -match 'Stopped by hand'
        $checks['Close ends every part of it'] = Close-Kit

        # Someone's own Private time is none of its business.
        Open-Private | Out-Null
        Press-Button (Get-OpenWindow 'Private time') 'Start private time'
        Wait-For { (Get-WindowTexts (Get-Window 'Private time')) -match 'Private time is on' } 15 | Out-Null
        Start-Sleep -Seconds 2
        Press-Button (Get-OpenWindow 'Private time') 'Close'
        Start-Kit 'Reminder in'
        Wait-For { Test-Finished } 90 | Out-Null
        $facts.saidInPrivate = @(Get-Said)
        $facts.ownPrivate = Get-Sign
        $checks['Private time that somebody else began goes on'] = "$($facts.saidInPrivate)" -match 'End it first' -and $facts.ownPrivate -like '*Private time is on'
        Close-Kit | Out-Null
        Open-Private | Out-Null
        Start-Sleep -Milliseconds 1500
        Press-Button (Get-OpenWindow 'Private time') 'End private time'
        Start-Sleep -Seconds 10

        # The tests are killed in Private time. And once more together with what looks after them, as when the PC restarts:
        # then Windows opens what stands there for the next sign-in.
        foreach ($how in 'alone', 'with everything') {
            Start-Kit 'Reminder in'
            $on = Wait-For { Test-Path "$folder\private.txt" } 90
            Start-Sleep -Seconds 5
            $next = Get-Next
            $facts["next $how"] = $next
            $ends = @((Get-Part 'Main').ProcessId; if ($how -ne 'alone') { Get-CimInstance Win32_Process -Filter "Name='powershell.exe'" | Where-Object { $_.CommandLine -match ' -Role Net|kit\.ps1" -Folder "[^"]*"\s+-Trial' } | ForEach-Object ProcessId })
            Stop-Process -Id $ends -Force
            if ($how -eq 'alone') { $back = Close-Kit }
            else {
                Start-Sleep -Seconds 3
                $still = Get-Sign
                Start-Process cmd.exe -ArgumentList "/c `"$next`"" -Wait
                $back = $still -like '*Private time is on'
            }
            $facts["left $how"] = Test-Left
            $checks["Private time ends when the tests are killed $how"] = $null -ne $on -and $back -and -not $facts["left $how"]
        }

        # What was kept before a restart is old, and never used.
        New-Item -ItemType Directory -Force $netFolder | Out-Null
        [pscustomobject]@{ DestinationPrefix = '0.0.0.0/0'; InterfaceIndex = (Get-NetRoute -DestinationPrefix '0.0.0.0/0')[0].InterfaceIndex; NextHop = '10.1.0.77'; RouteMetric = 5 } | Export-Clixml "$netFolder\routes.xml"
        (Get-Item "$netFolder\routes.xml").LastWriteTime = (Get-Date).AddDays(-30)

        # Each part is closed while the internet is off: the tests, the window that began them, what switches it off, and
        # that together with what looks after it. Only then the internet stays off, and the tests have to say so.
        foreach ($closed in 'Main', 'Open', 'Net', 'Net and NetCare') {
            Start-Kit 'No internet'
            # Before that the tests set the website up.
            $off = Wait-For { (Get-Content "$folder\net-state.txt" -ErrorAction SilentlyContinue) -eq 'off' } 300
            $facts["off after $closed"] = $off
            $gone = -not (Get-Routes)
            $now = Get-Website
            $changed = $now.idle -eq 1 -and $now.rules.'Test Block'
            if ($closed -eq 'Open') { Get-CimInstance Win32_Process -Filter "Name='powershell.exe'" | Where-Object { $_.CommandLine -match 'kit\.ps1" -Folder "[^"]*"\s+-Trial' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force } }
            else { $ends = @($closed -split ' and ' | ForEach-Object { (Get-Part $_).ProcessId } | Sort-Object); Stop-Process -Id $ends -Force }
            if ($closed -eq 'Net and NetCare') {
                # GitHub gives a machine up that stays without internet. The tests don't know that it is back.
                $gone = -not (Get-Routes)
                foreach ($route in Import-Clixml "$netFolder\routes.xml") { New-NetRoute -PolicyStore ActiveStore -DestinationPrefix $route.DestinationPrefix -InterfaceIndex $route.InterfaceIndex -NextHop $route.NextHop -RouteMetric $route.RouteMetric | Out-Null }
                $checks['without both the internet stays off'] = $gone
            }
            else {
                $facts["back after $closed"] = Wait-For { (Get-Routes) -eq $routes } 60
                $checks["the internet comes back when $closed is closed"] = $null -ne $off -and $gone -and $null -ne $facts["back after $closed"] -and $facts["back after $closed"] -lt 30
            }
            if ($closed -ne 'Open') { Wait-For { Test-Finished } 400 | Out-Null } else { Wait-For { -not (Get-Part '\w+') } 90 | Out-Null }
            $facts["said by $closed"] = @(Get-Said)
            Save-Notes
            if ($closed -like 'Net*') { $checks["it isn't called tested when $closed is closed"] = "$($facts["said by $closed"])" -match 'No internet - NOT passed' }
            if ($closed -eq 'Net and NetCare') {
                $checks['it says when the internet is still off'] = "$($facts["said by $closed"])" -match 'Restart the PC' -and "$($facts["said by $closed"])" -notmatch 'is put back'
                Remove-Item $netFolder -Recurse -Force
            }
            $facts["left by $closed"] = Test-Left
            $checks["the website is put back when $closed is closed"] = $changed -and (Test-Website)
            $checks["nothing is left when $closed is closed"] = -not $facts["left by $closed"]
            $checks["and every part ends after $closed is closed"] = if ($closed -eq 'Open') { -not (Get-Part '\w+') } else { Close-Kit }
        }

        # The PC restarts while the website is changed: its window is gone then, and only words can help.
        Start-Kit 'Quiet mode'
        $facts.quietAfter = Wait-For { (Get-Website).mode.'Anjali Thomas' -eq 'background' } 300
        $next = Get-Next
        # Windows 11 opens that minutes after the sign-in now and then, when the tests are at work already.
        Remove-ItemProperty $atSignIn -Name 'DayDesk PC tests, put back'
        Start-Process cmd.exe -ArgumentList "/c `"$next`"" -Wait
        $checks['what Windows opens late at a sign-in leaves the tests alone'] = (Get-ItemProperty $atSignIn).'DayDesk PC tests, put back' -eq $next -and @(Get-SiteBrowser).Count -gt 0 -and $null -ne (Get-Part 'Main') -and (Get-Website).mode.'Anjali Thomas' -eq 'background'
        Get-CimInstance Win32_Process -Filter "Name='powershell.exe'" | Where-Object { $_.CommandLine -match ' -Role Main |kit\.ps1" -Folder "[^"]*"\s+-Trial' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }
        Get-SiteBrowser | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
        Start-Sleep -Seconds 2
        Start-Process cmd.exe -ArgumentList "/c `"$next`"" -Wait
        $facts.told = "$(Get-Content "$folder\told.txt" -ErrorAction SilentlyContinue)"
        $checks['after a restart it says what to put back on the website'] = $null -ne $facts.quietAfter -and $facts.told -match 'User Master, Anjali Thomas, "Monitoring mode": "From role"\. Company Defaults, "Idle after": 5\. Rules: switch off'
        $checks['and also on the Desktop'] = "$(Get-Said)" -match 'PUT THIS BACK'
        Invoke-RestMethod "$siteAt/stand-in/site" -Method Post -Body '{"mode":{"Anjali Thomas":null}}' | Out-Null
        Wait-For { Get-Sign } 180 | Out-Null
        $facts.leftByRestart = Test-Left
        $checks['nothing is left of that'] = -not $facts.leftByRestart
    }
    elseif ($Part -eq 'rest') {
        # Only these steps are left from the last run, on a PC that has no printer for PDF. It has one for paper, and three
        # that must be left alone: a shared one, which is the usual one, one in the network and a paused one.
        $version = (Get-ItemProperty 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\DayDeskDeviceManager').DisplayVersion
        Get-Printer | Remove-Printer
        Add-PrinterDriver -Name 'Generic / Text Only'
        Add-Printer -Name 'Trial Paper' -DriverName 'Generic / Text Only' -PortName 'LPT1:'
        Add-Printer -Name 'Trial Shared' -DriverName 'Generic / Text Only' -PortName 'LPT2:' -Shared -ShareName 'TrialShared'
        Add-PrinterPort -Name 'IP_127.0.0.1' -PrinterHostAddress '127.0.0.1'
        Add-Printer -Name 'Trial Network' -DriverName 'Generic / Text Only' -PortName 'IP_127.0.0.1'
        Add-Printer -Name 'Trial Paused' -DriverName 'Generic / Text Only' -PortName 'LPT3:'
        Get-CimInstance Win32_Printer -Filter "Name='Trial Paused'" | Invoke-CimMethod -MethodName Pause | Out-Null
        (New-Object -ComObject WScript.Network).SetDefaultPrinter('Trial Shared')
        $facts.printers = @(Get-CimInstance Win32_Printer | ForEach-Object { "$($_.Name): $($_.PortName), local $($_.Local), shared $($_.Shared), network $($_.Network), offline $($_.WorkOffline), usual $($_.Default), state $($_.ExtendedPrinterStatus)" })
        $last = "DayDesk $version, Windows $([Environment]::OSVersion.Version) on $env:COMPUTERNAME, 25 Dec 2026", '02:47:52 to 02:48:14 Reminder in Private time - NOT passed. The menu did not open.'
        $before = 'Word on the screen', 'Blocked website', 'Blocked website in Edge', 'Warning', 'Question after a pause', 'Key count', 'No internet', 'Program ended', 'Quiet mode', 'Steady mouse', 'Long work', 'Lock and restart'
        foreach ($name in $before) {
            $last += "02:50:00 to 02:51:00 $name - $(if ($name -match '^(Word|Key|No|Program|Steady|Long|Lock)') { 'done, look at the website' } else { 'passed' }). As in the last run."
        }
        $last += '02:52:38 to 02:52:39 Print - NOT passed. No printer.', '03:20:00 to 03:20:01 No reminder after the end - NOT passed. Not done.'
        # Two PCs of one person can share a Desktop. What passed on the other one says nothing about this one.
        foreach ($pc in $env:COMPUTERNAME, 'SOMEBODY-ELSE') {
            Start-Kit -Last ($last -replace " on $env:COMPUTERNAME,", " on $pc,") -Press 'Close'
            $facts["words before Start for $pc"] = $saidBefore
            Wait-For { Test-Finished } 60 | Out-Null
            Close-Kit | Out-Null
        }
        $checks['only results of this PC count'] = $facts["words before Start for $env:COMPUTERNAME"] -match 'Only what has not passed on this PC yet: Reminder' -and $facts['words before Start for SOMEBODY-ELSE'] -notmatch 'Only what'
        Start-Kit -Last $last -Press 'Close'
        Wait-For { Test-Finished } 60 | Out-Null
        $checks['closed before Start, it leaves the results of the last run'] = "$(Get-Said)" -eq "$last"
        $checks['and it closes'] = Close-Kit
        Start-Kit -Last $last
        $facts.finishedAfter = Wait-For { Test-Finished } 1500
        Save-Screen 'finished.png'
        $facts.steps = @(Get-Content "$folder\steps.json" -Raw | ConvertFrom-Json | ForEach-Object { $_ } | ForEach-Object { "$($_.from) $($_.to) $($_.step): $($_.result). $($_.said)" })
        $facts.howTheSignOpened = @(Get-Content "$folder\signs.txt" -ErrorAction SilentlyContinue)
        $facts.onDesktop = @(Get-Said)
        $checks['only what is left was done'] = $facts.steps.Count -eq 3 -and "$($facts.steps)" -match 'Reminder in Private time: passed.*Print: done, look at the website.*No reminder after the end: passed'
        $checks['the sign was opened by a click that is told to the taskbar'] = "$($facts.steps)" -match 'The sign: told, '
        $checks['nobody was asked about the internet'] = -not (Test-Path $netFolder)
        $checks['the results of both runs are on the Desktop'] = @($facts.onDesktop -match 'As in the last run\. \(on 25 Dec 2026\)$').Count -eq $before.Count -and $facts.onDesktop.Count -eq $before.Count + 4
        Copy-Item "$folder\pictures\*" $OutFolder -ErrorAction SilentlyContinue
        $facts.leftAtTheEnd = Test-Left
        $checks['everything is as it was'] = -not $facts.leftAtTheEnd
        $checks['Close ends every part of it at the end'] = Close-Kit
        Send-Now
        $facts.prints = @(Get-Uploads 'prints')
        $checks['all 9 prints arrived, each with one page and its picture'] = @($facts.prints | Where-Object { $_.pages -eq 1 -and $_.pageImages } | Group-Object document).Count -eq 9 -and $facts.prints.Count -eq 9
        $checks['and all by the one printer that may be used'] = @($facts.prints | Where-Object printer -ne 'Trial Paper').Count -eq 0
        $checks['no paper was printed'] = @(Get-CimInstance Win32_PrintJob).Count -eq 0
    }
    elseif ($Part -eq 'other') {
        # Someone signs in to a real company by mistake. Nothing of it may be touched.
        Invoke-RestMethod "$siteAt/stand-in/site" -Method Post -Body (@{ company = 'Trial Exports Private Limited' } | ConvertTo-Json) | Out-Null
        $saved = { @(Get-Content $log -Encoding UTF8 | ConvertFrom-Json | Where-Object path -eq '/stand-in/site').Count }
        $before = & $saved
        Start-Kit 'Quiet mode'
        $facts.finishedAfter = Wait-For { Test-Finished } 400
        Save-Screen 'other.png'
        Save-Notes
        $facts.said = @(Get-Said)
        $checks['another company is not touched'] = (& $saved) -eq $before -and "$($facts.said)" -match 'not Demo Exports, so nothing was touched'
        $checks['and Quiet mode is not called tested'] = "$($facts.said)" -match 'Quiet mode - NOT passed\. Not done'
        $facts.left = Test-Left
        $checks['nothing is left of it'] = -not $facts.left
        $checks['and it closes'] = Close-Kit
    }
    else {
        # From start to end, with nobody at the machine after the sign-in.
        $begun = (Get-Date).ToUniversalTime()
        Start-Kit
        # GitHub gives a machine up that is without internet for some minutes, so here it is off for 45 seconds only. What
        # stands for the website is off from the key count on, and DayDesk is without it for as long as it needs to notice.
        $here = { Test-Finished }
        Wait-For { (Test-Path "$folder\keys.txt") -or (& $here) } 2100 | Out-Null
        Stop-Process -Id $server.Id
        Wait-For { (Get-Content "$folder\net-state.txt" -ErrorAction SilentlyContinue) -eq 'off' -or (& $here) } 420 | Out-Null
        Save-Screen 'at-the-cut.png'
        Wait-For { (Get-Content "$folder\net-state.txt" -ErrorAction SilentlyContinue) -ne 'off' } 120 | Out-Null
        Start-StandIn $StandIn $answers -KeepLog
        $facts.finishedAfter = Wait-For { Test-Finished } 2400
        Start-Sleep -Seconds 2
        Save-Screen 'finished.png'
        Save-Notes
        $steps = @(Get-Content "$folder\steps.json" -Raw | ConvertFrom-Json | ForEach-Object { $_ })
        $facts.steps = @($steps | ForEach-Object { "$($_.from) $($_.to) $($_.step): $($_.result). $($_.said)" })
        $checks['every step was done'] = $steps.Count -eq 14
        foreach ($step in $steps) { $checks["$($step.step): $($step.said)"] = $step.result -eq $(if ($step.step -in 'Word on the screen', 'Print', 'Key count', 'No internet', 'Program ended', 'Steady mouse', 'Long work') { 'done, look at the website' } else { 'passed' }) }
        $checks['the website is put back'] = Test-Website
        Copy-Item "$folder\pictures\*" $OutFolder -ErrorAction SilentlyContinue
        $checks['Close ends every part of it at the end'] = Close-Kit

        # This machine can't be restarted. What Windows opens at the next sign-in is opened here, first as it is, and then with
        # a note that says the tests were on an earlier day, as after a restart.
        $next = (Get-ItemProperty $atSignIn).'DayDesk PC tests, after the restart'
        $facts.next = $next
        $note = [IO.File]::ReadAllText("$folder\after.json")
        $facts.restart = $note
        $checks['Windows would have restarted, and it could be called off'] = ($note | ConvertFrom-Json).answer -eq 0 -and ($note | ConvertFrom-Json).calledOff
        Start-Process cmd.exe -ArgumentList "/c `"$next`"" -Wait
        $checks['without a restart it does not say that there was one'] = "$(Get-Said)" -match 'Lock and restart - NOT passed\. Windows was not restarted'
        $older = $note | ConvertFrom-Json
        $older.boot = ([datetime]$older.boot).AddDays(-1).ToString('o')
        $older.locked = $true
        $older | ConvertTo-Json | Set-Content "$folder\after.json"
        Start-Process cmd.exe -ArgumentList "/c `"$next`"" -Wait
        $checks['after a restart it finds DayDesk at work'] = "$(@(Get-Said)[-1])" -match 'Lock and restart - done, look at the website'
        # As Windows does it.
        Remove-ItemProperty $atSignIn -Name 'DayDesk PC tests, after the restart'
        $facts.leftAtTheEnd = Test-Left
        $checks['everything is as it was'] = -not $facts.leftAtTheEnd
        $facts.onDesktop = @(Get-Said)
        $checks['the results are on the Desktop'] = $facts.onDesktop.Count -ge 17

        # What the website would have of it.
        Send-Now
        $offline = $steps | Where-Object step -eq 'No internet'
        $day = (Get-Date).ToString('yyyy-MM-dd')
        $offTimes = [regex]::Matches($offline.said, '\d\d:\d\d:\d\d') | ForEach-Object { ([datetime]"$day $($_.Value)").ToUniversalTime() }
        # A minute has the time at which it began.
        $facts.offlineMinutes = @(Get-Uploads 'minutes' | Where-Object { ([datetimeoffset]$_.at).UtcDateTime -gt $offTimes[0].AddMinutes(-1) -and ([datetimeoffset]$_.at).UtcDateTime -le $offTimes[1] } | ForEach-Object { "$($_.at) $($_.keys)" })
        $checks['the work without internet arrived'] = $facts.offlineMinutes.Count -ge 1 -and "$($facts.offlineMinutes)" -match ' [1-9]\d+'
        $checks['the word fired'] = @(Get-Uploads 'ruleFires' | Where-Object rule -eq $rules.word).Count -ge 1
        $checks['the blocked site fired'] = @(Get-Uploads 'ruleFires' | Where-Object { $_.rule -eq $rules.site -and $_.block -eq 'done' }).Count -ge 2
        $facts.notes = @(Get-Uploads 'ruleAnswers' | ForEach-Object note)
        $checks['the reason arrived'] = $facts.notes -contains 'test by the kit'
        $facts.idle = @(Get-Uploads 'idleAnswers')
        $checks['the answer after the pause arrived'] = $facts.idle.Count -eq 1
        $facts.prints = @(Get-Uploads 'prints')
        $checks['the print arrived'] = @($facts.prints | Where-Object document -match 'DayDesk print test').Count -eq 1
        $checks['and all 8 small ones'] = @($facts.prints | Where-Object document -match '^DayDesk small print [1-8]$' | Group-Object document).Count -eq 8 -and $facts.prints.Count -eq 9
        $checks['each with one page and its picture'] = @($facts.prints | Where-Object { $_.pages -ne 1 -or -not $_.pageImages }).Count -eq 0
        $keys = $steps | Where-Object step -eq 'Key count'
        $first = ([datetime]"$day $($keys.said -replace '^.*from (\d\d:\d\d) to.*$', '$1')").ToUniversalTime()
        $last = ([datetime]"$day $($keys.said -replace '^.* to (\d\d:\d\d)\..*$', '$1')").ToUniversalTime()
        $facts.keyMinutes = @(Get-Uploads 'minutes' | Where-Object { ([datetimeoffset]$_.at).UtcDateTime -ge $first -and ([datetimeoffset]$_.at).UtcDateTime -le $last } | ForEach-Object { "$($_.at) $($_.keys)" })
        $facts.keys = (Get-Uploads 'minutes' | Where-Object { ([datetimeoffset]$_.at).UtcDateTime -ge $first -and ([datetimeoffset]$_.at).UtcDateTime -le $last } | Measure-Object keys -Sum).Sum
        $checks['1,000 keys are 1,000 in the minutes that it names'] = $facts.keys -eq 1000
        $checks['only the end of the program looks like tampering'] = @(Get-Uploads 'events' | Where-Object kind -eq 'tamper').Count -eq 1
    }
}
catch {
    $checks["stopped early: $_ $($_.ScriptStackTrace)"] = $false
    Save-Screen 'stopped.png'
    Save-Notes
    $facts.saidAtTheEnd = @(Get-Said)
}
finally {
    $ErrorActionPreference = 'Continue'
    Copy-Item "$folder\pictures\*", "$folder\steps.json", "$dataFolder\program.log" $OutFolder -ErrorAction SilentlyContinue
    $left = Remove-Program
    $checks["nothing stays behind $left"] = -not $left
    if ($server) { Stop-Process -Id $server.Id -ErrorAction SilentlyContinue }
    Write-Verdict
}
