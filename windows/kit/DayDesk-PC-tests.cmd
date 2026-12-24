<# :
@echo off
title PC tests for DayDesk: leave this window open
set "KIT=%LOCALAPPDATA%\DayDesk-PC-tests"
if not exist "%KIT%" mkdir "%KIT%"
copy /y "%~f0" "%KIT%\kit.ps1" >nul
powershell -NoProfile -ExecutionPolicy Bypass -File "%KIT%\kit.ps1" -Folder "%KIT%" %*
exit /b
#>
# Tests the DayDesk Device Manager on the PC on which it is installed, in plain sight: it moves the mouse, types into
# windows of its own, and says in a small window what it does. Stop ends it at any time. It asks for no password, PIN
# or key, reads nothing that belongs to anyone, and sends nothing: DayDesk itself records what happens, as always.
# What it changes for a while, it puts back: Private time, and the way to the internet, for which Windows asks once.
# The lines above are for Windows' command window, which hands the rest to PowerShell.
param(
    [string] $Folder,
    [ValidateSet('Open', 'Main', 'Net', 'NetCare', 'Tidy')] [string] $Role = 'Open',
    [int] $Main,
    # For GitHub's throwaway machine: no internet for less than a minute only, and pictures of each step.
    [switch] $Trial,
    # Only the steps whose name has this.
    [string] $Only
)
$ErrorActionPreference = 'Stop'
$routesFile = Join-Path $Folder 'routes.xml'
$netState = Join-Path $Folder 'net-state.txt'
$netAsk = Join-Path $Folder 'net-ask.txt'
$cleanFile = Join-Path $Folder 'clean.txt'
$shell = 'powershell.exe'
function Get-Call([string] $As, [int] $Of) {
    $call = "-NoProfile -ExecutionPolicy Bypass -File `"$Folder\kit.ps1`" -Folder `"$Folder`" -Role $As -Main $Of"
    if ($Trial) { $call += ' -Trial' }
    if ($Only) { $call += " -Only `"$Only`"" }
    return $call
}
function Test-Runs([int] $Id) { $null -ne (Get-Process -Id $Id -ErrorAction SilentlyContinue) }

# ---- The way to the internet. Only what Windows uses now is changed, and nothing that it keeps: a restart brings it back too.

function Restore-Routes {
    if (-not (Test-Path $routesFile)) { return }
    foreach ($route in @(Import-Clixml $routesFile)) {
        $there = Get-NetRoute -PolicyStore ActiveStore -DestinationPrefix $route.DestinationPrefix -InterfaceIndex $route.InterfaceIndex -NextHop $route.NextHop -ErrorAction SilentlyContinue
        if (-not $there) {
            New-NetRoute -PolicyStore ActiveStore -DestinationPrefix $route.DestinationPrefix -InterfaceIndex $route.InterfaceIndex -NextHop $route.NextHop -RouteMetric $route.RouteMetric -ErrorAction SilentlyContinue | Out-Null
        }
    }
    if (-not (Get-NetRoute -PolicyStore ActiveStore -DestinationPrefix '0.0.0.0/0' -ErrorAction SilentlyContinue)) { ipconfig.exe /renew | Out-Null }
    Remove-Item $routesFile -ErrorAction SilentlyContinue
}
function Remove-Routes {
    Get-NetRoute -PolicyStore ActiveStore -ErrorAction SilentlyContinue | Where-Object { $_.DestinationPrefix -in '0.0.0.0/0', '::/0' } |
        Remove-NetRoute -Confirm:$false -ErrorAction SilentlyContinue
}

if ($Role -eq 'Net') {
    $Host.UI.RawUI.WindowTitle = 'PC tests for DayDesk: internet off and on'
    Write-Host 'This window switches the internet off for the test without internet, and on again. It closes by itself.'
    Restore-Routes
    Start-Process $shell -ArgumentList (Get-Call 'NetCare' $PID) -WindowStyle Minimized
    Set-Content $netState 'on'
    try {
        while (Test-Runs $Main) {
            if (Test-Path $netAsk) {
                # The one thing that can be asked for, and never for longer than 20 minutes.
                $seconds = 0
                [int]::TryParse([string](Get-Content $netAsk -TotalCount 1), [ref] $seconds) | Out-Null
                $until = (Get-Date).AddSeconds([Math]::Max(5, [Math]::Min(1200, $seconds)))
                @(Get-NetRoute -PolicyStore ActiveStore | Where-Object { $_.DestinationPrefix -in '0.0.0.0/0', '::/0' } |
                    Select-Object DestinationPrefix, InterfaceIndex, NextHop, RouteMetric) | Export-Clixml $routesFile
                try {
                    Remove-Routes
                    Set-Content $netState 'off'
                    while ((Get-Date) -lt $until -and (Test-Path $netAsk) -and (Test-Runs $Main)) {
                        Start-Sleep -Milliseconds 500
                        # A router tells its way anew every few minutes.
                        Remove-Routes
                    }
                }
                finally {
                    Restore-Routes
                    Remove-Item $netAsk -ErrorAction SilentlyContinue
                    Set-Content $netState 'on'
                }
            }
            Start-Sleep -Milliseconds 300
        }
    }
    finally { Restore-Routes }
    exit
}
if ($Role -eq 'NetCare') {
    # In case someone closes the window above while the internet is off.
    $Host.UI.RawUI.WindowTitle = 'PC tests for DayDesk: looks after the internet'
    while (Test-Runs $Main) { Start-Sleep -Milliseconds 500 }
    Restore-Routes
    # The tests are deleted with their folder when they are over, and until then they read here that it is back.
    if (Test-Path $netState) { Set-Content $netState 'on' }
    exit
}

if ($Role -eq 'Open') {
    Write-Host 'PC tests for DayDesk. Leave this window open: it puts everything back when the tests end in any other way.'
    $one = New-Object Threading.Mutex($false, 'Local\DayDesk-PC-tests')
    if (-not $one.WaitOne(0)) { Write-Host 'The tests are already open.'; Start-Sleep -Seconds 5; exit }
    # After a restart in the middle of the last run.
    if (-not (Test-Path $cleanFile) -and (Test-Path $netState)) { Start-Process $shell -ArgumentList (Get-Call 'Tidy' $PID) -WindowStyle Minimized -Wait }
    Remove-Item $cleanFile, $netState, $netAsk -ErrorAction SilentlyContinue
    Set-Content $netState 'none'
    $tests = Start-Process $shell -ArgumentList (Get-Call 'Main' $PID) -PassThru
    $tests.WaitForExit()
    if (-not (Test-Path $cleanFile)) {
        Write-Host 'The tests were closed. Putting everything back...'
        Start-Process $shell -ArgumentList (Get-Call 'Tidy' $PID) -WindowStyle Minimized -Wait
    }
    if (-not $Trial) { Get-ChildItem $Folder -ErrorAction SilentlyContinue | Remove-Item -Recurse -Force -ErrorAction SilentlyContinue }
    exit
}

# ---- What Main and Tidy need: windows, the mouse and the keyboard

$Host.UI.RawUI.WindowTitle = 'PC tests for DayDesk: runs the tests'
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes, System.Windows.Forms, System.Drawing
Add-Type @'
using System; using System.Runtime.InteropServices; using System.Text;
public static class Pc {
    [StructLayout(LayoutKind.Sequential)] struct Input { public int Kind; public Body B; }
    [StructLayout(LayoutKind.Explicit)] struct Body { [FieldOffset(0)] public Mouse M; [FieldOffset(0)] public Key K; }
    [StructLayout(LayoutKind.Sequential)] struct Mouse { public int X, Y; public uint Data, Flags, Time; public IntPtr Extra; }
    [StructLayout(LayoutKind.Sequential)] struct Key { public ushort Code, Place; public uint Flags, Time; public IntPtr Extra; }
    [DllImport("user32.dll")] static extern uint SendInput(uint count, Input[] what, int size);
    [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
    [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
    [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr window);
    [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] public static extern bool MoveWindow(IntPtr window, int x, int y, int width, int height, bool draw);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern IntPtr FindWindowEx(IntPtr parent, IntPtr after, string kind, string name);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr window, StringBuilder text, int longest);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern IntPtr SendMessage(IntPtr window, int message, IntPtr longest, StringBuilder text);
    [DllImport("kernel32.dll")] public static extern IntPtr GetConsoleWindow();
    [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr window, int how);
    [DllImport("kernel32.dll")] public static extern uint SetThreadExecutionState(uint what);
    [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr window);
    [StructLayout(LayoutKind.Sequential)] struct Sign { public int Size; public IntPtr Window; public uint Number; public Guid Guid; }
    [StructLayout(LayoutKind.Sequential)] struct Box { public int Left, Top, Right, Bottom; }
    delegate bool Each(IntPtr window, IntPtr extra);
    [DllImport("shell32.dll")] static extern int Shell_NotifyIconGetRect(ref Sign sign, out Box box);
    [DllImport("user32.dll")] static extern bool EnumWindows(Each each, IntPtr extra);
    [DllImport("user32.dll")] static extern int GetWindowThreadProcessId(IntPtr window, out int process);
    // Whether one of these programs has a sign near the clock, also behind the small arrow. It opens nothing.
    public static bool HasSign(int[] processes) {
        bool has = false;
        EnumWindows((window, extra) => {
            int process; GetWindowThreadProcessId(window, out process);
            if (Array.IndexOf(processes, process) >= 0) {
                for (uint number = 1; number <= 50 && !has; number++) {
                    var sign = new Sign { Window = window, Number = number }; sign.Size = Marshal.SizeOf(typeof(Sign));
                    Box box; has = Shell_NotifyIconGetRect(ref sign, out box) >= 0;
                }
            }
            return !has;
        }, IntPtr.Zero);
        return has;
    }
    static void Send(Input one) { SendInput(1, new[] { one }, Marshal.SizeOf(typeof(Input))); }
    public static void Press(int key) {
        Send(new Input { Kind = 1, B = new Body { K = new Key { Code = (ushort)key } } });
        System.Threading.Thread.Sleep(15);
        Send(new Input { Kind = 1, B = new Body { K = new Key { Code = (ushort)key, Flags = 2 } } });
    }
    public static void Nudge(int x, int y) { Send(new Input { B = new Body { M = new Mouse { X = x, Y = y, Flags = 1 } } }); }
    public static void Click() {
        Send(new Input { B = new Body { M = new Mouse { Flags = 2 } } });
        System.Threading.Thread.Sleep(60);
        Send(new Input { B = new Body { M = new Mouse { Flags = 4 } } });
    }
    public static string Title(IntPtr window) { var text = new StringBuilder(500); GetWindowText(window, text, 500); return text.ToString(); }
    public static string TextOf(IntPtr notepad) {
        var text = new StringBuilder(20000);
        SendMessage(FindWindowEx(notepad, IntPtr.Zero, "Edit", null), 0x000D, (IntPtr)20000, text);
        return text.ToString();
    }
}
'@
[Pc]::SetProcessDPIAware() | Out-Null
# Not begun as a small one: Windows would then do the same to the window with the Stop button.
[Pc]::ShowWindow([Pc]::GetConsoleWindow(), 6) | Out-Null
$sync = [hashtable]::Synchronized(@{ stop = $false; start = $false; now = ''; next = ''; lines = ''; done = $false; closed = $false })
$tidying = $Role -eq 'Tidy'
$still = $false
$endedAt = $null
$random = New-Object Random
$heads = "DayDesk $([char]0xB7) Heads up"
$pads = New-Object Collections.ArrayList

function Rest([double] $Seconds) {
    $watch = [Diagnostics.Stopwatch]::StartNew()
    $nudgeAt = $random.Next(18, 40)
    while ($watch.Elapsed.TotalSeconds -lt $Seconds) {
        if ($sync.stop -and -not $tidying) { throw 'Stopped' }
        # A pause of a minute would bring the question what the person was doing. The mouse is moved at no fixed pace.
        if (-not $still -and -not $tidying -and $watch.Elapsed.TotalSeconds -gt $nudgeAt) {
            $by = $random.Next(2, 6)
            [Pc]::Nudge($by, 0); Start-Sleep -Milliseconds 40; [Pc]::Nudge(-$by, 0)
            $nudgeAt += $random.Next(18, 40)
        }
        Start-Sleep -Milliseconds 150
    }
}
function Wait-For([scriptblock] $Test, [double] $Seconds) {
    $watch = [Diagnostics.Stopwatch]::StartNew()
    do {
        if (& $Test) { return [Math]::Max(0.1, [Math]::Round($watch.Elapsed.TotalSeconds, 1)) }
        Rest 0.5
    } while ($watch.Elapsed.TotalSeconds -lt $Seconds)
    return $null
}
function Get-Window([string] $Title) {
    $named = New-Object System.Windows.Automation.PropertyCondition([System.Windows.Automation.AutomationElement]::NameProperty, $Title)
    [System.Windows.Automation.AutomationElement]::RootElement.FindFirst('Children', $named)
}
function Get-Texts($Window) {
    if ($null -eq $Window) { return '' }
    try { return (@($Window.FindAll('Descendants', [System.Windows.Automation.Condition]::TrueCondition) | ForEach-Object { $_.Current.Name }) -join ' | ') } catch { return '' }
}
function Find-Named($In, [string] $Name) {
    $named = New-Object System.Windows.Automation.PropertyCondition([System.Windows.Automation.AutomationElement]::NameProperty, $Name)
    $In.FindFirst('Descendants', $named)
}
function Press-Button($Window, [string] $Name) {
    $button = if ($Window) { Find-Named $Window $Name }
    if (-not $button) { throw "There is no button '$Name'." }
    $button.GetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern).Invoke()
}
function Click-On($Thing) {
    $box = $Thing.Current.BoundingRectangle
    [Pc]::SetCursorPos([int]($box.X + $box.Width / 2), [int]($box.Y + $box.Height / 2)) | Out-Null
    Start-Sleep -Milliseconds 250
    [Pc]::Click()
    Start-Sleep -Milliseconds 250
}
function Move-Away { [Pc]::SetCursorPos(620, 260) | Out-Null; [Pc]::Nudge(1, 0) }

# The DayDesk sign near the clock. Windows keeps new signs behind its small arrow, and tells their names only while that is open.
function Test-Sign { [Pc]::HasSign(@(Get-Process DayDeskDeviceManager -ErrorAction SilentlyContinue | ForEach-Object Id)) }
function Get-Bar([string] $Kind) { [Pc]::FindWindowEx([IntPtr]::Zero, [IntPtr]::Zero, $Kind, $null) }
function Find-In([IntPtr] $Bar, [string] $Names) {
    if (-not [Pc]::IsWindowVisible($Bar)) { return }
    [System.Windows.Automation.AutomationElement]::FromHandle($Bar).FindAll('Descendants', [System.Windows.Automation.Condition]::TrueCondition) |
        Where-Object { $_.Current.Name -match $Names -and -not $_.Current.IsOffscreen } | Select-Object -First 1
}
function Switch-Arrow {
    $arrow = Find-In (Get-Bar 'Shell_TrayWnd') '^(Notification Chevron|Show hidden icons|Hide)$'
    if ($arrow) { Click-On $arrow; Start-Sleep -Milliseconds 700 }
}
function Find-Sign {
    $name = '^DayDesk(: Private time is on)?$'
    foreach ($try in 1..4) {
        foreach ($kind in 'Shell_TrayWnd', 'NotifyIconOverflowWindow') { if ($sign = Find-In (Get-Bar $kind) $name) { return $sign } }
        if (-not (Test-Sign)) { return }
        if (-not [Pc]::IsWindowVisible((Get-Bar 'NotifyIconOverflowWindow'))) { Switch-Arrow } else { Start-Sleep -Milliseconds 700 }
    }
}
function Open-Private {
    foreach ($try in 1..3) {
        $sign = Find-Sign
        if ($sign) {
            Click-On $sign
            if (Wait-For { Get-Window 'DayDesk' } 6) {
                Start-Sleep -Milliseconds 400
                Press-Button (Get-Window 'DayDesk') 'Private time'
                if (Wait-For { Get-Window 'Private time' } 8) { return Get-Window 'Private time' }
            }
        }
        Rest 1
    }
    throw 'The menu of the DayDesk sign did not open.'
}
function Test-Private {
    $sign = Find-Sign
    if (-not $sign) {
        if (Test-Sign) {
            $debug = foreach ($kind in 'Shell_TrayWnd', 'NotifyIconOverflowWindow') { $h = Get-Bar $kind; "$kind $h visible=$([Pc]::IsWindowVisible($h))"; try { [System.Windows.Automation.AutomationElement]::FromHandle($h).FindAll('Descendants', [System.Windows.Automation.Condition]::TrueCondition) | ForEach-Object { "$($_.Current.Name)/$($_.Current.IsOffscreen)" } } catch { "$_" } }
            throw "The name of the DayDesk sign could not be read. $($debug -join ' ; ')"
        }
        return $false
    }
    $is = $sign.Current.Name -like '*Private time is on'
    if ([Pc]::IsWindowVisible((Get-Bar 'NotifyIconOverflowWindow'))) { Switch-Arrow }
    return $is
}
function Stop-Private {
    foreach ($try in 1..4) {
        if (-not (Test-Private)) { return $true }
        try {
            $window = Get-Window 'Private time'
            if (-not $window -or -not (Find-Named $window 'End private time')) { $window = Open-Private }
            # Its buttons take no press in the first second.
            Start-Sleep -Milliseconds 1300
            Press-Button $window 'End private time'
        } catch { Start-Sleep -Seconds 2 }
        Wait-For { -not (Test-Private) } 10 | Out-Null
    }
    return -not (Test-Private)
}

# Only windows that these tests opened are ever closed.
$profileFolder = Join-Path $Folder 'chrome'
function Close-Chrome {
    Get-CimInstance Win32_Process -Filter "Name='chrome.exe'" | Where-Object { $_.CommandLine -like "*$profileFolder*" } |
        ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
}
function Close-Pads {
    Get-CimInstance Win32_Process -Filter "Name='notepad.exe'" | Where-Object { $_.CommandLine -like "*$Folder*" } |
        ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
}
function Clear-Up {
    $script:tidying = $true
    $script:still = $false
    Remove-Item $netAsk -ErrorAction SilentlyContinue
    $ended = try { Stop-Private } catch { $false }
    foreach ($do in { Close-Chrome }, { Close-Pads }) { try { & $do } catch { } }
    $watch = [Diagnostics.Stopwatch]::StartNew()
    while ((Test-Path $routesFile) -and $watch.Elapsed.TotalSeconds -lt 40) { Start-Sleep -Milliseconds 300 }
    return $ended
}
if ($Role -eq 'Tidy') {
    Clear-Up | Out-Null
    Set-Content $cleanFile 'tidied'
    exit
}

# ---- The small window

$ui = [runspacefactory]::CreateRunspace()
$ui.ApartmentState = 'STA'
$ui.ThreadOptions = 'ReuseThread'
$ui.Open()
$ui.SessionStateProxy.SetVariable('sync', $sync)
$drawing = [powershell]::Create()
$drawing.Runspace = $ui
$drawing.AddScript({
        Add-Type -AssemblyName System.Windows.Forms, System.Drawing
        $form = New-Object Windows.Forms.Form
        $form.Text = 'PC tests for DayDesk'
        $form.TopMost = $true
        $form.StartPosition = 'Manual'
        $form.Location = New-Object Drawing.Point 8, 8
        $form.ClientSize = New-Object Drawing.Size 372, 420
        $form.FormBorderStyle = 'FixedSingle'
        $form.MaximizeBox = $false
        $form.Font = New-Object Drawing.Font 'Segoe UI', 9
        $text = New-Object Windows.Forms.TextBox
        $text.Multiline = $true; $text.ReadOnly = $true; $text.ScrollBars = 'Vertical'; $text.TabStop = $false
        $text.SetBounds(10, 10, 352, 356)
        $button = New-Object Windows.Forms.Button
        $button.Text = 'Start'
        $button.SetBounds(262, 376, 100, 32)
        $form.Controls.AddRange(@($text, $button))
        $button.Add_Click({
                if ($sync.done) { $sync.closed = $true; $form.Close() }
                elseif (-not $sync.start) { $sync.start = $true; $button.Text = 'Stop' }
                else { $sync.stop = $true; $button.Enabled = $false; $sync.now = 'Stopping, and putting everything back...' }
            })
        $form.Add_FormClosing({ if ($sync.done) { $sync.closed = $true } else { $sync.stop = $true; $sync.start = $true; $_.Cancel = $true } })
        $tick = New-Object Windows.Forms.Timer
        $tick.Interval = 300
        $tick.Add_Tick({
                $words = (@($sync.now, $sync.next, $sync.lines) | Where-Object { $_ }) -join "`r`n`r`n"
                if ($text.Text -ne $words) { $text.Text = $words; $text.SelectionStart = $words.Length; $text.ScrollToCaret() }
                if ($sync.done -and $button.Text -ne 'Close') { $button.Text = 'Close'; $button.Enabled = $true }
                if ($sync.leave) { $sync.done = $true; $form.Close() }
            })
        $tick.Start()
        [Windows.Forms.Application]::Run($form)
    }) | Out-Null

# ---- The steps

$results = New-Object Collections.ArrayList
$log = New-Object Collections.ArrayList
function Show-Results { $sync.lines = ($results -join "`r`n") }
function Save-Picture([string] $Name) {
    if (-not $Trial) { return }
    $bounds = [Windows.Forms.Screen]::PrimaryScreen.Bounds
    $picture = New-Object Drawing.Bitmap $bounds.Width, $bounds.Height
    $canvas = [Drawing.Graphics]::FromImage($picture)
    $canvas.CopyFromScreen(0, 0, 0, 0, $picture.Size)
    New-Item -ItemType Directory -Force "$Folder\pictures" | Out-Null
    $picture.Save("$Folder\pictures\$Name.png")
    $canvas.Dispose(); $picture.Dispose()
}
function Step([string] $Name, [string] $Now, [scriptblock] $Do) {
    if ($Only -and $Name -notmatch $Only) { return }
    $sync.now = "Now: $Now"
    $from = Get-Date
    $result = 'passed'
    try { $said = [string]((& $Do) -join ' ') }
    catch {
        if ("$_" -eq 'Stopped') { throw }
        ($result, $said) = ('NOT passed', "$_")
        Save-Picture "failed-$Name"
    }
    $script:still = $false
    $log.Add([ordered]@{ step = $Name; from = $from.ToString('HH:mm:ss'); to = (Get-Date).ToString('HH:mm:ss'); result = $result; said = $said }) | Out-Null
    $results.Add("$($from.ToString('HH:mm:ss')) to $((Get-Date).ToString('HH:mm:ss')) $Name - $result. $said") | Out-Null
    Show-Results
    Close-Chrome
    Close-Pads
    Close-Talk
}
# Windows of DayDesk that have nothing to do with the step at hand.
function Close-Talk {
    foreach ($one in @('Welcome back', 'Skip'), @('Alert on your account', 'Close'), @($heads, 'OK, closing it')) {
        $window = Get-Window $one[0]
        if ($window) { try { Press-Button $window $one[1]; Rest 0.5 } catch { if ("$_" -eq 'Stopped') { throw } } }
    }
}
function Bring-Front([IntPtr] $Window, [int] $X, [int] $Y) {
    foreach ($try in 1..3) {
        if ([Pc]::GetForegroundWindow() -eq $Window) { return }
        [Pc]::SetForegroundWindow($Window) | Out-Null
        Start-Sleep -Milliseconds 300
        if ([Pc]::GetForegroundWindow() -eq $Window) { return }
        [Pc]::SetCursorPos($X, $Y) | Out-Null
        [Pc]::Click()
        Start-Sleep -Milliseconds 300
    }
    throw 'Its window did not come to the front. Was someone at the PC?'
}
# Beside the small window, and above the corner in which DayDesk's own windows come.
function New-Pad([string] $Name, [string] $Text = '') {
    $file = Join-Path $Folder "$Name.txt"
    [IO.File]::WriteAllText($file, $Text)
    $process = Start-Process notepad.exe -ArgumentList "`"$file`"" -PassThru
    if (-not (Wait-For { $process.Refresh(); $process.MainWindowHandle -ne 0 } 20)) { throw 'Notepad did not open.' }
    $pad = $process.MainWindowHandle
    [Pc]::MoveWindow($pad, 392, 8, 620, 470, $true) | Out-Null
    Bring-Front $pad 600 20
    return $pad
}
# Letters and spaces, into a window of these tests only: before each key it looks what is in front.
function Write-Keys([IntPtr] $Pad, [string] $Text) {
    foreach ($letter in $Text.ToUpperInvariant().ToCharArray()) {
        if ($sync.stop) { throw 'Stopped' }
        if ([Pc]::GetForegroundWindow() -ne $Pad) { Bring-Front $Pad 600 20 }
        [Pc]::Press([int]$letter)
        Start-Sleep -Milliseconds $random.Next(25, 90)
    }
}
$chrome = @("$env:ProgramFiles", "${env:ProgramFiles(x86)}", "$env:LOCALAPPDATA") | ForEach-Object { "$_\Google\Chrome\Application\chrome.exe" } | Where-Object { Test-Path $_ } | Select-Object -First 1
function Open-Site([string] $Address) {
    Start-Process $chrome -ArgumentList "--user-data-dir=`"$profileFolder`"", '--no-first-run', '--no-default-browser-check', '--window-position=392,8', '--window-size=620,470', '--new-window', $Address
    if (-not (Wait-For { Get-ChromeTitle } 40)) { throw 'Chrome did not open.' }
}
function Get-ChromeTitle { $title = [Pc]::Title([Pc]::GetForegroundWindow()); if ($title -like '*Google Chrome') { $title } }
function Test-Internet {
    $client = New-Object Net.Sockets.TcpClient
    try { $asked = $client.BeginConnect('www.daydesk.in', 443, $null, $null); return $asked.AsyncWaitHandle.WaitOne(4000) -and $client.Connected }
    catch { return $false } finally { $client.Close() }
}
function Get-NetState { if (Test-Path $netState) { [string](Get-Content $netState -TotalCount 1 -ErrorAction SilentlyContinue) } }

$problem = $null
try {
    [Pc]::SetThreadExecutionState([uint32]'0x80000003') | Out-Null
    $sync.now = @(
        'These tests use this PC''s mouse and keyboard by themselves, for about 45 minutes. After that they wait for one change on the website, and then take 6 minutes more.', ''
        'Before you press Start:'
        '1. Close everything private. DayDesk takes screenshots, as always.'
        '2. On the website, the rules "Test Block", "Test Warning" and "Test word" are on.', ''
        'After Start:'
        '3. Windows asks once about "Windows PowerShell". Press Yes. It is for the test without internet.'
        '4. Leave the PC alone.', ''
        'Stop ends the tests at any time, and puts everything back.') -join "`r`n"
    $drawing.BeginInvoke() | Out-Null
    while (-not $sync.start) { Start-Sleep -Milliseconds 200 }
    if ($sync.stop) { throw 'Stopped' }

    $sync.now = 'Looking at DayDesk on this PC...'
    $entry = Get-ItemProperty 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\DayDeskDeviceManager' -ErrorAction SilentlyContinue
    if (-not $entry) { throw 'DayDesk is not installed on this PC.' }
    $results.Add("DayDesk $($entry.DisplayVersion), Windows $([Environment]::OSVersion.Version), $((Get-Date).ToString('d MMM yyyy'))") | Out-Null
    if ([Environment]::OSVersion.Version.Build -ge 22000) { throw 'These tests are for Windows 10. This PC has a newer Windows.' }
    if (-not $chrome) { throw 'Google Chrome is not on this PC.' }
    if (-not (Wait-For { Test-Sign } 20)) { throw 'There is no DayDesk sign near the clock. Is this person in Interactive mode, and is the notice confirmed?' }
    if (Test-Private) { throw 'Private time is on. End it first, and open the tests again.' }
    Close-Talk
    try { Start-Process $shell -Verb RunAs -ArgumentList (Get-Call 'Net' $PID) -WindowStyle Minimized } catch { }
    $mayCut = $null -ne (Wait-For { (Get-NetState) -eq 'on' } 30)

    Step 'Reminder in Private time' 'Private time and its reminder. About 12 minutes, most of it waiting.' {
        $window = Open-Private
        Press-Button $window 'Start private time'
        if (-not (Wait-For { (Get-Texts (Get-Window 'Private time')) -match 'Private time is on' } 15)) { throw 'Private time did not begin.' }
        Rest 1.5
        Press-Button (Get-Window 'Private time') 'Close'
        if (-not (Wait-For { -not (Get-Window 'Private time') } 5)) { throw 'Close did not close the window.' }
        $closed = [Diagnostics.Stopwatch]::StartNew()
        if (-not (Test-Private)) { throw 'Close ended Private time.' }
        $pad = New-Pad 'private'
        Move-Away
        Write-Keys $pad 'this is written in private time '
        if (-not (Wait-For { Get-Window 'Private time' } 330)) { throw 'No reminder came in 5 and a half minutes.' }
        $first = [int]$closed.Elapsed.TotalSeconds
        if ($first -lt 285) { throw "The reminder came after $first seconds already." }
        $wasInFront = [Pc]::GetForegroundWindow() -eq $pad
        Save-Picture 'reminder'
        Write-Keys $pad 'and it goes on'
        if (-not $wasInFront -or [Pc]::TextOf($pad) -notlike '*and it goes on') { throw 'The reminder took the keyboard.' }
        $stays = Wait-For { -not (Get-Window 'Private time') } 40
        if (-not $stays) { throw 'The reminder did not go by itself.' }
        if (-not (Wait-For { Get-Window 'Private time' } 330)) { throw 'No second reminder came.' }
        $box = (Get-Window 'Private time').Current.BoundingRectangle
        [Pc]::SetCursorPos([int]($box.X + $box.Width / 2), [int]($box.Y + 60)) | Out-Null
        [Pc]::Nudge(1, 0)
        Rest 28
        if (-not (Get-Window 'Private time')) { throw 'The reminder went away under the mouse.' }
        Click-On (Find-Named (Get-Window 'Private time') 'End private time')
        if (-not (Wait-For { (Get-Texts (Get-Window 'Private time')) -match 'Private time ended. Capture is back on.' } 15)) { throw 'The window did not say that Private time ended.' }
        Save-Picture 'ended'
        Move-Away
        if (-not (Wait-For { -not (Get-Window 'Private time') } 15)) { throw 'The window stayed after the end.' }
        if (Test-Private) { throw 'Private time is still on.' }
        $script:endedAt = Get-Date
        "First reminder after $first seconds, and it went by itself. Typing went on. The second one stayed under the mouse, and its button ended Private time."
    }
    if (-not (Stop-Private)) { throw 'Private time could not be ended. End it from the DayDesk sign.' }

    Step 'Word on the screen' 'a word that a rule looks for, in Notepad. 2 minutes.' {
        $pad = New-Pad 'word'
        Write-Keys $pad ('day' + 'desk' + 'test ')
        Save-Picture 'word'
        Rest 90
        'Written. Whether the rule fired stands on the website.'
    }
    Step 'Blocked website' 'a website that the company blocks. 1 minute.' {
        Open-Site 'https://example.com/'
        $took = Wait-For { (Get-ChromeTitle) -like 'Site blocked*' } 60
        Save-Picture 'blocked'
        if (-not $took) { throw "The site stayed open: $(Get-ChromeTitle). Is the rule Test Block on?" }
        "DayDesk's page came after $took seconds."
    }
    Step 'Warning' 'a website that brings a warning after a minute. 2 minutes.' {
        Open-Site 'https://www.youtube.com/'
        $front = [Pc]::GetForegroundWindow()
        $took = Wait-For { Get-Window $heads } 130
        if (-not $took) { throw 'No warning came in 2 minutes. Is the rule Test Warning on?' }
        $kept = [Pc]::GetForegroundWindow() -eq $front
        Save-Picture 'warning'
        Press-Button (Get-Window $heads) 'This is for work'
        if (-not (Wait-For { Get-Window 'Why is this for work?' } 8)) { throw 'It did not ask why.' }
        $handle = [IntPtr](Get-Window 'Why is this for work?').Current.NativeWindowHandle
        if (-not (Wait-For { [Pc]::GetForegroundWindow() -eq $handle } 5)) { throw 'The question why did not come to the front.' }
        Write-Keys $handle 'test by the kit'
        Press-Button (Get-Window 'Why is this for work?') 'Send'
        if (-not (Wait-For { -not (Get-Window 'Why is this for work?') } 8)) { throw 'The window did not close after Send.' }
        if (-not $kept) { throw 'The warning took the keyboard.' }
        "The warning came after $took seconds, and the reason was sent."
    }
    Step 'Question after a pause' 'nobody touches the PC, and then the mouse moves. 2 to 9 minutes.' {
        $pad = New-Pad 'pause'
        Write-Keys $pad 'before the pause '
        foreach ($seconds in 85, 380) {
            $script:still = $true
            Rest $seconds
            $script:still = $false
            [Pc]::Nudge(7, 3)
            if (Wait-For { Get-Window 'Welcome back' } 15) { break }
        }
        $window = Get-Window 'Welcome back'
        if (-not $window) { throw 'No question came after a pause of 6 minutes.' }
        if ([Pc]::GetForegroundWindow() -ne $pad) { throw 'The question took the keyboard.' }
        Save-Picture 'pause'
        Press-Button $window 'Break'
        Press-Button $window 'Save'
        if (-not (Wait-For { (Get-Texts (Get-Window 'Welcome back')) -match 'Saved as' } 8)) { throw 'The answer was not saved.' }
        Wait-For { -not (Get-Window 'Welcome back') } 10 | Out-Null
        'Asked when the mouse moved, and answered with Break.'
    }
    Step 'Print' 'printing one page to a PDF file. 1 minute.' {
        $printer = 'Microsoft Print to PDF'
        if (-not (Get-CimInstance Win32_Printer | Where-Object Name -eq $printer)) { throw "This PC has no printer '$printer'." }
        $file = Join-Path $Folder 'DayDesk print test.txt'
        $pdf = Join-Path $Folder 'print-test.pdf'
        [IO.File]::WriteAllText($file, 'DayDesk print test 123')
        Remove-Item $pdf -ErrorAction SilentlyContinue
        Start-Process notepad.exe -ArgumentList '/pt', "`"$file`"", "`"$printer`""
        if (-not (Wait-For { Get-Window 'Save Print Output As' } 30)) { throw 'Windows did not ask where to save the PDF.' }
        $ask = Get-Window 'Save Print Output As'
        $edit = New-Object System.Windows.Automation.AndCondition(
            (New-Object System.Windows.Automation.PropertyCondition([System.Windows.Automation.AutomationElement]::ControlTypeProperty, [System.Windows.Automation.ControlType]::Edit)),
            (New-Object System.Windows.Automation.PropertyCondition([System.Windows.Automation.AutomationElement]::AutomationIdProperty, '1001')))
        $ask.FindFirst('Descendants', $edit).GetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern).SetValue($pdf)
        Rest 1
        Save-Picture 'print'
        Press-Button $ask 'Save'
        if (-not (Wait-For { (Test-Path $pdf) -and (Get-Item $pdf).Length -gt 500 } 40)) { throw 'No PDF was made.' }
        Rest 10
        'Printed from Notepad, 1 page. What DayDesk noted of it stands on the website.'
    }
    Step 'Key count' 'exactly 1,000 keys, in minutes of their own. 4 minutes.' {
        $pad = New-Pad 'keys'
        Rest (61 - (Get-Date).Second)
        $from = Get-Date
        $words = 'an export needs a bill of lading and a packing list before the ship leaves the port '
        $text = ''
        while ($text.Length -lt 1000) { $text += $words }
        Write-Keys $pad $text.Substring(0, 1000)
        $to = Get-Date
        $there = [Pc]::TextOf($pad).Length
        Rest (61 - (Get-Date).Second)
        if ($there -ne 1000) { throw "Only $there letters are in Notepad." }
        "1,000 keys made by the kit, from $($from.ToString('HH:mm')) to $($to.ToString('HH:mm')). The website must show 1,000 for these minutes."
    }
    Step 'No internet' "the internet is off for $(if ($Trial) { 'a moment' } else { '17 minutes' }), and work goes on." {
        if (-not $mayCut) { throw 'Not done, because Windows was not allowed to switch the internet off.' }
        if (-not (Test-Internet)) { throw 'Not done, because there was no internet before it.' }
        $long = if ($Trial) { 40 } else { 1020 }
        Set-Content $netAsk "$long"
        $off = Get-Date
        if (-not (Wait-For { (Get-NetState) -eq 'off' } 20)) { throw 'The internet could not be switched off.' }
        if (Test-Internet) { Remove-Item $netAsk; throw 'The internet stayed on.' }
        $pad = New-Pad 'offline'
        $site = $null
        while ((Get-NetState) -eq 'off') {
            Write-Keys $pad 'work without internet '
            Rest $random.Next(8, 25)
            if (-not $Trial -and $null -eq $site -and ((Get-Date) - $off).TotalMinutes -gt 4) {
                Open-Site 'https://example.com/'
                $site = $null -ne (Wait-For { (Get-ChromeTitle) -like 'Site blocked*' } 60)
                Close-Chrome
                Bring-Front $pad 600 20
            }
        }
        $on = Get-Date
        if (-not (Wait-For { Test-Internet } 90)) { throw 'The internet did not come back by itself. Restart the PC.' }
        if ($site -eq $false) { throw 'The blocked website did not get DayDesk''s page without internet.' }
        "Off from $($off.ToString('HH:mm:ss')) to $($on.ToString('HH:mm:ss')), and back. $(if ($site) { 'The blocked website had its page without internet too.' }) The work of that time must be on the website a few minutes later."
    }
    Step 'No reminder after the end' 'looking whether a reminder still comes.' {
        if (-not $endedAt) { throw 'Not done, because Private time was not ended by its reminder.' }
        while (((Get-Date) - $endedAt).TotalSeconds -lt 330) { if (Get-Window 'Private time') { throw 'A reminder came.' }; Rest 1 }
        if (Get-Window 'Private time') { throw 'A reminder came.' }
        "None is there $([int]((Get-Date) - $endedAt).TotalMinutes) minutes after the end."
    }

    # ---- Quiet mode. The sign goes when the website's change has reached the PC.
    if (-not $Only -or 'Quiet mode' -match $Only) {
        $sync.now = @(
            'WAITING FOR YOU. On your phone or Mac, on the website:'
            'gear icon, "User Master", find the person of this PC, "Edit", "Monitoring mode": "Background - for this person", "Save".', ''
            'The tests go on by themselves about a minute later. They wait for up to 8 hours. Leave the PC on.') -join "`r`n"
        Set-Content (Join-Path $Folder 'waiting.txt') 'quiet'
        $still = $true
        $gone = 0
        $watch = [Diagnostics.Stopwatch]::StartNew()
        while ($gone -lt 3) {
            if ($watch.Elapsed.TotalHours -gt 8) { throw 'Quiet mode was not switched on in 8 hours, so its test was not done.' }
            Rest 4
            $gone = if (Test-Sign) { 0 } else { $gone + 1 }
        }
        $still = $false
    }
    Step 'Quiet mode' 'Quiet mode: the same things, and nothing may show. 6 minutes.' {
        $names = 'DayDesk', $heads, 'Welcome back', 'Private time', 'Alert on your account'
        $seen = { $names | Where-Object { Get-Window $_ } }
        if (& $seen) { throw "A window of DayDesk is there: $(& $seen)" }
        Open-Site 'https://example.com/'
        $left = Wait-For { $title = Get-ChromeTitle; $title -and $title -notmatch 'Example Domain|example\.com' } 60
        Rest 3
        $title = Get-ChromeTitle
        Save-Picture 'quiet-site'
        if (-not $left) { throw 'The blocked website stayed open.' }
        if ($title -match 'blocked') { throw 'The page that names DayDesk came.' }
        Close-Chrome
        Open-Site 'https://www.youtube.com/'
        if (Wait-For $seen 110) { throw 'A warning came.' }
        Close-Chrome
        New-Pad 'quiet' | Out-Null
        $script:still = $true
        Rest 85
        $script:still = $false
        [Pc]::Nudge(7, 3)
        if (Wait-For $seen 15) { throw 'A window of DayDesk came after the pause.' }
        Save-Picture 'quiet'
        if (Test-Sign) { throw 'The DayDesk sign is back.' }
        $listed = Get-ItemProperty 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\DayDeskDeviceManager'
        if ($listed.DisplayName -ne 'DayDesk Device Manager' -or $listed.PSObject.Properties['SystemComponent']) { throw 'Windows does not list DayDesk Device Manager.' }
        if ((Get-Service DayDeskDeviceManager).Status -ne 'Running') { throw 'The program does not run.' }
        'No sign, no page, no warning and no question. The site was closed, and DayDesk Device Manager is still in Windows'' list.'
    }
}
catch { $problem = "$_" }
finally {
    $ended = Clear-Up
    $stopped = $problem -eq 'Stopped'
    if ($problem) { $results.Add($(if ($stopped) { 'Stopped by hand.' } else { "Ended early: $problem" })) | Out-Null }
    if (-not $ended) { $results.Add('PRIVATE TIME IS STILL ON. End it from the DayDesk sign near the clock.') | Out-Null }
    $file = Join-Path ([Environment]::GetFolderPath('Desktop')) 'DayDesk PC test results.txt'
    $results | Out-File $file -Encoding utf8
    ConvertTo-Json @($log) | Out-File (Join-Path $Folder 'steps.json') -Encoding utf8
    Set-Content $cleanFile 'done'
    Show-Results
    $sync.next = ''
    $sync.now = 'DayDesk PC tests finished. Everything on this PC is as it was. These lines are also on the Desktop, in "DayDesk PC test results".'
    $sync.done = $true
    # The window stays, so that a screenshot of DayDesk has it too.
    while (-not $sync.closed) { Start-Sleep -Milliseconds 300 }
    [Pc]::SetThreadExecutionState([uint32]'0x80000000') | Out-Null
}
