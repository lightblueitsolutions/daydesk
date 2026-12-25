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
# What it changes for a while, it puts back: Private time that it began, and the way to the internet, for which Windows
# asks once. Should the PC restart in the middle, the internet is back by itself, and Private time ends at the next sign-in.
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
# Only administrators can write here, so no other program can say which routes are to be set.
$netFolder = "$env:ProgramFiles\DayDesk-PC-tests"
$routesFile = "$netFolder\routes.xml"
$netState = Join-Path $Folder 'net-state.txt'
$netAsk = Join-Path $Folder 'net-ask.txt'
$cleanFile = Join-Path $Folder 'clean.txt'
# Stands there as long as Private time is on that these tests began. Nobody else's is ever ended.
$privateFile = Join-Path $Folder 'private-time.txt'
$atSignIn = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\RunOnce'
$atSignInName = 'DayDesk PC tests, end Private time'
$shell = 'powershell.exe'
function Get-Call([string] $As, [int] $Of, [string] $In = $Folder) {
    $call = "-NoProfile -ExecutionPolicy Bypass -File `"$In\kit.ps1`" -Folder `"$Folder`" -Role $As -Main $Of"
    if ($Trial) { $call += ' -Trial' }
    if ($Only) { $call += " -Only `"$Only`"" }
    return $call
}
function Test-Runs([int] $Id) { $null -ne (Get-Process -Id $Id -ErrorAction SilentlyContinue) }

# ---- The way to the internet. Only what Windows uses now is changed, and nothing that it keeps: a restart brings it back too.

# After a restart Windows has its routes again, and what was kept before it is old.
function Test-RoutesKept { (Test-Path $routesFile) -and (Get-Item $routesFile).LastWriteTime -ge (Get-CimInstance Win32_OperatingSystem).LastBootUpTime }
function Get-Addresses([int] $Interface) { (@(Get-NetIPAddress -InterfaceIndex $Interface -AddressFamily IPv4 -ErrorAction SilentlyContinue | ForEach-Object { $_.IPAddress }) | Sort-Object) -join ' ' }
function Test-WayOut([string] $Prefix) { $null -ne (Get-NetRoute -PolicyStore ActiveStore -DestinationPrefix $Prefix -ErrorAction SilentlyContinue) }
# Says whether there is a way to the internet again. If not, the file stays, and so does the word that it is off.
function Restore-Routes {
    if (-not (Test-RoutesKept)) { Remove-Item $routesFile -ErrorAction SilentlyContinue; return $true }
    $kept = @(Import-Clixml $routesFile | Where-Object { $_.DestinationPrefix -in '0.0.0.0/0', '::/0' })
    foreach ($route in $kept) {
        # In another network by now: its own way out comes with the renewal below, and the old one would lead nowhere.
        if ($route.Addresses -ne (Get-Addresses $route.InterfaceIndex)) { continue }
        $way = @{ PolicyStore = 'ActiveStore'; DestinationPrefix = $route.DestinationPrefix; InterfaceIndex = $route.InterfaceIndex; NextHop = $route.NextHop }
        if (-not (Get-NetRoute @way -ErrorAction SilentlyContinue)) { New-NetRoute @way -RouteMetric $route.RouteMetric -ErrorAction SilentlyContinue | Out-Null }
    }
    $wanted = if ($kept.DestinationPrefix -contains '0.0.0.0/0') { '0.0.0.0/0' } else { '::/0' }
    if ($kept -and -not (Test-WayOut $wanted)) { ipconfig.exe /renew | Out-Null }
    if ($kept -and -not (Test-WayOut $wanted)) { return $false }
    Remove-Item $routesFile -ErrorAction SilentlyContinue
    return $true
}
function Remove-Routes {
    Get-NetRoute -PolicyStore ActiveStore -ErrorAction SilentlyContinue | Where-Object { $_.DestinationPrefix -in '0.0.0.0/0', '::/0' } |
        Remove-NetRoute -Confirm:$false -ErrorAction SilentlyContinue
}
# The tests may be reading the file at the same moment.
function Say-Net([string] $State) {
    foreach ($try in 1..20) { try { Set-Content $netState $State; return } catch { Start-Sleep -Milliseconds 100 } }
}

if ($Role -eq 'Net') {
    $Host.UI.RawUI.WindowTitle = 'PC tests for DayDesk: internet off and on'
    Write-Host 'This window switches the internet off for the test without internet, and on again. It closes by itself.'
    New-Item -ItemType Directory -Force $netFolder | Out-Null
    Restore-Routes | Out-Null
    Copy-Item "$Folder\kit.ps1" "$netFolder\kit.ps1" -Force
    Start-Process $shell -ArgumentList (Get-Call 'NetCare' $PID $netFolder) -WindowStyle Minimized
    Say-Net 'on'
    try {
        while (Test-Runs $Main) {
            Start-Sleep -Milliseconds 300
            # A number of seconds, never more than 20 minutes, or the word that it isn't needed any more. Nothing else can be asked for.
            $asked = [string](Get-Content $netAsk -TotalCount 1 -ErrorAction SilentlyContinue)
            if ($asked -eq 'end') { break }
            $seconds = 0
            if (-not [int]::TryParse($asked, [ref] $seconds) -or $seconds -lt 5) { continue }
            $until = (Get-Date).AddSeconds([Math]::Min(1200, $seconds))
            @(Get-NetRoute -PolicyStore ActiveStore | Where-Object { $_.DestinationPrefix -in '0.0.0.0/0', '::/0' } |
                Select-Object DestinationPrefix, InterfaceIndex, NextHop, RouteMetric, @{ Name = 'Addresses'; Expression = { Get-Addresses $_.InterfaceIndex } }) | Export-Clixml $routesFile
            try {
                Remove-Routes
                Say-Net 'off'
                while ((Get-Date) -lt $until -and (Test-Path $netAsk) -and (Test-Runs $Main)) {
                    Start-Sleep -Milliseconds 500
                    # A router tells its way anew every few minutes.
                    Remove-Routes
                }
            }
            finally {
                $isBack = Restore-Routes
                Remove-Item $netAsk -ErrorAction SilentlyContinue
                if ($isBack) { Say-Net 'on' }
            }
        }
    }
    finally { Restore-Routes | Out-Null }
    exit
}
if ($Role -eq 'NetCare') {
    # In case someone closes the window above while the internet is off.
    $Host.UI.RawUI.WindowTitle = 'PC tests for DayDesk: looks after the internet'
    while (Test-Runs $Main) { Start-Sleep -Milliseconds 500 }
    foreach ($try in 1..5) { $isBack = Restore-Routes; if ($isBack) { break }; Start-Sleep -Seconds 3 }
    # The tests are deleted with their folder when they are over, and until then they read here that it is back.
    if ($isBack -and (Test-Path $netState)) { Say-Net 'on' }
    Remove-Item $netFolder -Recurse -Force -ErrorAction SilentlyContinue
    exit
}

if ($Role -eq 'Open') {
    Write-Host 'PC tests for DayDesk. Leave this window open: when it is closed, the tests end and put everything back.'
    $one = New-Object Threading.Mutex($false, 'Local\DayDesk-PC-tests')
    if (-not $one.WaitOne(0)) { Write-Host 'The tests are already open.'; Start-Sleep -Seconds 5; exit }
    # Someone may have closed this window in the last run, and what ran beside it is still putting things back.
    $last = New-Object Threading.Mutex($false, 'Local\DayDesk-PC-tests-main')
    try { if (-not $last.WaitOne(120000)) { Write-Host 'The last tests are still ending. Open this again in a few minutes.'; Start-Sleep -Seconds 10; exit } } catch { }
    try { $last.ReleaseMutex() } catch { }
    $last.Dispose()
    $tidy = {
        Remove-Item $cleanFile -ErrorAction SilentlyContinue
        Start-Process $shell -ArgumentList (Get-Call 'Tidy' $PID) -Wait
        $left = if (Test-Path $cleanFile) { @(Get-Content $cleanFile) -join ' ' } else { 'It could not be seen whether everything is back. End Private time from the DayDesk sign near the clock, and restart the PC.' }
        if ($left) { Write-Host $left; if (-not $Trial) { Read-Host 'Press Enter to go on' | Out-Null } } else { Write-Host 'Everything that the tests changed is put back.' }
    }
    # After a restart in the middle of the last run.
    if (Test-Path $privateFile) { & $tidy }
    Remove-Item $cleanFile, $netState, $netAsk -ErrorAction SilentlyContinue
    Set-Content $netState 'none'
    $tests = Start-Process $shell -ArgumentList (Get-Call 'Main' $PID) -PassThru
    $tests.WaitForExit()
    if (-not (Test-Path $cleanFile)) { & $tidy; Write-Host 'The tests were closed before their end.'; if (-not $Trial) { Start-Sleep -Seconds 10 } }
    if (-not $Trial -and -not (Test-Path $privateFile)) { Get-ChildItem $Folder -ErrorAction SilentlyContinue | Remove-Item -Recurse -Force -ErrorAction SilentlyContinue }
    exit
}

# ---- What Main and Tidy need: windows, the mouse and the keyboard

$Host.UI.RawUI.WindowTitle = 'PC tests for DayDesk: runs the tests'
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes, WindowsBase, System.Windows.Forms, System.Drawing
Add-Type -ReferencedAssemblies UIAutomationClient, UIAutomationTypes @'
using System; using System.Runtime.InteropServices; using System.Text; using System.Windows.Automation;
public static class Pc {
    // .NET gets the part that reads the taskbar only when the first question comes from compiled code, not from a script.
    public static void ReadWindows() { AutomationElement.RootElement.FindFirst(TreeScope.Children, Condition.TrueCondition); }
    [StructLayout(LayoutKind.Sequential)] struct Input { public int Kind; public Body B; }
    [StructLayout(LayoutKind.Explicit)] struct Body { [FieldOffset(0)] public Mouse M; [FieldOffset(0)] public Key K; }
    [StructLayout(LayoutKind.Sequential)] struct Mouse { public int X, Y; public uint Data, Flags, Time; public IntPtr Extra; }
    [StructLayout(LayoutKind.Sequential)] struct Key { public ushort Code, Place; public uint Flags, Time; public IntPtr Extra; }
    [DllImport("user32.dll")] static extern uint SendInput(uint count, Input[] what, int size);
    [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
    [DllImport("user32.dll")] public static extern IntPtr SetThreadDpiAwarenessContext(IntPtr context);
    [DllImport("user32.dll")] public static extern uint GetDpiForSystem();
    [DllImport("user32.dll")] public static extern uint GetDpiForWindow(IntPtr window);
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
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern IntPtr FindWindow(string kind, string name);
    [DllImport("user32.dll")] static extern IntPtr WindowFromPoint(Spot at);
    [DllImport("user32.dll")] static extern IntPtr GetAncestor(IntPtr window, int which);
    [StructLayout(LayoutKind.Sequential)] struct Spot { public int X, Y; }
    public static bool Shows(string title) { IntPtr window = FindWindow(null, title); return window != IntPtr.Zero && IsWindowVisible(window); }
    public static IntPtr Named(string title) { return FindWindow(null, title); }
    public static bool IsAt(IntPtr window, int x, int y) { return GetAncestor(WindowFromPoint(new Spot { X = x, Y = y }), 2) == window; }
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
    [DllImport("user32.dll")] static extern bool ScreenToClient(IntPtr window, ref Spot at);
    [DllImport("user32.dll")] static extern bool PostMessage(IntPtr window, uint what, IntPtr keys, IntPtr at);
    // A click told to the window at that place. With each message Windows notes where the mouse is, so it goes there first.
    public static string Tell(int x, int y) {
        SetCursorPos(x, y);
        System.Threading.Thread.Sleep(250);
        var at = new Spot { X = x, Y = y };
        var window = WindowFromPoint(at);
        ScreenToClient(window, ref at);
        var place = (IntPtr)((at.Y << 16) | (at.X & 0xFFFF));
        PostMessage(window, 0x200, IntPtr.Zero, place);
        PostMessage(window, 0x201, (IntPtr)1, place);
        System.Threading.Thread.Sleep(60);
        PostMessage(window, 0x202, IntPtr.Zero, place);
        return KindOf(window);
    }
    public static string Title(IntPtr window) { var text = new StringBuilder(500); GetWindowText(window, text, 500); return text.ToString(); }
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr window, StringBuilder text, int longest);
    public static string KindOf(IntPtr window) { var text = new StringBuilder(260); GetClassName(window, text, 260); return text.ToString(); }
    public static string TextOf(IntPtr notepad) {
        var text = new StringBuilder(20000);
        SendMessage(FindWindowEx(notepad, IntPtr.Zero, "Edit", null), 0x000D, (IntPtr)20000, text);
        return text.ToString();
    }
}
'@
[Pc]::SetProcessDPIAware() | Out-Null
# Places on the screen in real dots, also when Windows shows everything larger and that was changed after signing in.
[Pc]::SetThreadDpiAwarenessContext([IntPtr](-4)) | Out-Null
[Pc]::ReadWindows()
# Not begun as a small one: Windows would then do the same to the window with the Stop button.
[Pc]::ShowWindow([Pc]::GetConsoleWindow(), 6) | Out-Null
if ($Role -eq 'Main') {
    $running = New-Object Threading.Mutex($false, 'Local\DayDesk-PC-tests-main')
    try { $running.WaitOne(0) | Out-Null } catch { }
}
$sync = [hashtable]::Synchronized(@{ stop = $false; start = $false; now = ''; next = ''; lines = ''; done = $false; closed = $false })
$tidying = $Role -eq 'Tidy'
$still = $false
$endedAt = $null
$lateReminder = $null
$pauseNeeded = $null
$quietAsked = $false
$random = New-Object Random
$heads = "DayDesk $([char]0xB7) Heads up"
$pads = New-Object Collections.ArrayList

function Test-Stop {
    if ($tidying) { return }
    if ($sync.stop) { throw 'Stopped' }
    # The black window looks after these tests. Without it they don't go on.
    if (-not (Test-Runs $Main)) { throw 'Stopped' }
    # After its end no reminder may come any more, whatever else is being tested meanwhile.
    if ($endedAt -and -not $lateReminder -and ((Get-Date) - $endedAt).TotalSeconds -gt 15 -and [Pc]::Shows('Private time')) { $script:lateReminder = Get-Date }
}
function Rest([double] $Seconds) {
    $watch = [Diagnostics.Stopwatch]::StartNew()
    $nudgeAt = $random.Next(18, 40)
    while ($watch.Elapsed.TotalSeconds -lt $Seconds) {
        Test-Stop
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
    if (-not $arrow) { return }
    try { $arrow.GetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern).Invoke() } catch { Click-On $arrow }
    Start-Sleep -Milliseconds 700
}
function Find-Sign {
    $name = '^DayDesk(: Private time is on)?$'
    foreach ($try in 1..4) {
        foreach ($kind in 'Shell_TrayWnd', 'NotifyIconOverflowWindow') { if ($sign = Find-In (Get-Bar $kind) $name) { return $sign } }
        if (-not (Test-Sign)) { return }
        if (-not [Pc]::IsWindowVisible((Get-Bar 'NotifyIconOverflowWindow'))) { Switch-Arrow } else { Start-Sleep -Milliseconds 700 }
    }
}
# Other signs come and go, and then this one moves on.
function Test-There($Sign) {
    $box = $Sign.Current.BoundingRectangle
    $at = New-Object System.Windows.Point ($box.X + $box.Width / 2), ($box.Y + $box.Height / 2)
    try { [System.Windows.Automation.AutomationElement]::FromPoint($at).Current.Name -match '^DayDesk' } catch { $false }
}
function Open-Private {
    $tried = New-Object Collections.ArrayList
    # Windows lets no mouse of a program click while a window of an administrator is in front. A click can still be told to
    # the taskbar.
    $turn = 0
    foreach ($way in 'told', 'clicked', 'told', 'clicked') {
        $turn++
        $sign = Find-Sign
        if (-not $sign) { $tried.Add('no sign found') | Out-Null }
        else {
            $isThere = $null -ne (Wait-For { Test-There $sign } 3)
            $box = $sign.Current.BoundingRectangle
            $front = [Pc]::GetForegroundWindow()
            $tried.Add("$way at $([int]$box.X),$([int]$box.Y) of $([int]$box.Width)x$([int]$box.Height)$(if (-not $isThere) { ' (something else is there)' }), sizes $([Pc]::GetDpiForSystem()) and $([Pc]::GetDpiForWindow((Get-Bar 'Shell_TrayWnd'))), in front: $([Pc]::KindOf($front))") | Out-Null
            if ($way -eq 'told') { $tried.Add("told to $([Pc]::Tell([int]($box.X + $box.Width / 2), [int]($box.Y + $box.Height / 2)))") | Out-Null } else { Click-On $sign }
            if (Wait-For { Get-Window 'DayDesk' } 6) {
                Start-Sleep -Milliseconds 400
                Press-Button (Get-Window 'DayDesk') 'Private time'
                if (Wait-For { Get-Window 'Private time' } 8) { $script:opened = "$way, try $turn"; return Get-Window 'Private time' }
            }
        }
        Rest 1
    }
    throw "The menu of the DayDesk sign did not open. Tried: $($tried -join '; ')."
}
function Test-Private {
    $sign = Find-Sign
    if (-not $sign) {
        if (Test-Sign) { throw 'The name of the DayDesk sign could not be read.' }
        return $false
    }
    $is = $sign.Current.Name -like '*Private time is on'
    if ([Pc]::IsWindowVisible((Get-Bar 'NotifyIconOverflowWindow'))) { Switch-Arrow }
    return $is
}
function Stop-Private {
    if (-not (Test-Path $privateFile)) { return $true }
    # Right after signing in, or while DayDesk starts anew, the sign isn't there yet.
    Wait-For { Test-Sign } 120 | Out-Null
    foreach ($try in 1..5) {
        try {
            if ((Test-Sign) -and -not (Test-Private)) {
                Remove-ItemProperty $atSignIn -Name $atSignInName -ErrorAction SilentlyContinue
                Remove-Item $privateFile -ErrorAction SilentlyContinue
                return $true
            }
            $window = Get-Window 'Private time'
            if (-not $window -or -not (Find-Named $window 'End private time')) { $window = Open-Private }
            # Its buttons take no press in the first second.
            Start-Sleep -Milliseconds 1300
            Press-Button $window 'End private time'
            Start-Sleep -Seconds 2
        } catch { if ("$_" -eq 'Stopped') { throw }; Start-Sleep -Seconds 2 }
    }
    return $false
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
function Get-Pages { Get-CimInstance Win32_PrintJob | Where-Object { $_.Document -like '*DayDesk print test*' -or $_.Document -like 'DayDesk small print *' } }
# Gives back what could not be put back, in words for whoever is at the PC.
function Clear-Up {
    $script:tidying = $true
    $script:still = $false
    Remove-Item $netAsk -ErrorAction SilentlyContinue
    $ended = try { Stop-Private } catch { $false }
    if (-not $ended) { 'PRIVATE TIME IS STILL ON. End it from the DayDesk sign near the clock.' }
    foreach ($do in { Close-Chrome }, { Close-Pads }) { try { & $do } catch { } }
    if ($printed -or $Role -eq 'Tidy') {
        try {
            Get-Pages | Remove-CimInstance -ErrorAction SilentlyContinue
            if (-not (Wait-For { -not (Get-Pages) } 15)) { 'A TEST PAGE IS STILL IN THE LIST OF A PRINTER. Open that printer in Windows, and cancel it.' }
        }
        catch { }
    }
    if ((Test-RoutesKept) -or (Get-NetState) -eq 'off') {
        $watch = [Diagnostics.Stopwatch]::StartNew()
        while (((Test-RoutesKept) -or (Get-NetState) -eq 'off') -and $watch.Elapsed.TotalSeconds -lt 40) { Start-Sleep -Milliseconds 300 }
        if ((Test-RoutesKept) -or (Get-NetState) -eq 'off') { 'THE INTERNET IS STILL OFF. Restart the PC: then it is back.' }
    }
}
function Get-NetState { if (Test-Path $netState) { [string](Get-Content $netState -TotalCount 1 -ErrorAction SilentlyContinue) } }
if ($Role -eq 'Tidy') {
    $left = @(Clear-Up)
    if ($Main) {
        Set-Content "$cleanFile.new" ($left -join ' ')
        Move-Item "$cleanFile.new" $cleanFile -Force
    }
    elseif ($left) {
        # After a restart nobody else is there to say it.
        [Pc]::ShowWindow([Pc]::GetConsoleWindow(), 9) | Out-Null
        Read-Host "$left Then press Enter" | Out-Null
    }
    else { Get-ChildItem $Folder | Remove-Item -Recurse -Force -ErrorAction SilentlyContinue }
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
# What the last run on this PC passed with the same DayDesk isn't done again. Its lines stand on the Desktop, and
# without that file everything is done.
$onDesktop = Join-Path ([Environment]::GetFolderPath('Desktop')) 'DayDesk PC test results.txt'
$minutes = [ordered]@{
    'Reminder in Private time' = 12; 'Word on the screen' = 2; 'Blocked website' = 1; 'Warning' = 2; 'Question after a pause' = 5
    'Print' = 2; 'Key count' = 4; 'No internet' = 17; 'No reminder after the end' = 1; 'Quiet mode' = 6
}
$passed = @{}
function Read-Passed([string] $Version) {
    if (-not (Test-Path $onDesktop)) { return }
    $lines = @(Get-Content $onDesktop -Encoding UTF8)
    $head = $lines -match "^DayDesk $([regex]::Escape($Version)), Windows " | Select-Object -First 1
    if (-not $head) { return }
    $day = ($head -split ', ')[-1]
    foreach ($name in $minutes.Keys) {
        $line = $lines -match "^[\d:]+ to [\d:]+ $name - (passed|done, look at the website)\. " | Select-Object -Last 1
        if ($line) { $passed[$name] = if ($line -match ' \(on [^()]+\)$') { $line } else { "$line (on $day)" } }
    }
    # The second of these two looks at what the first one did.
    if (-not $passed['No reminder after the end']) { $passed.Remove('Reminder in Private time') }
    if (-not $passed['Reminder in Private time']) { $passed.Remove('No reminder after the end') }
    if ($passed.Count -eq $minutes.Count) { $passed.Clear() }
}
function Test-ToDo([string] $Name) { (-not $Only -or $Name -match $Only) -and -not $passed[$Name] }
function Step([string] $Name, [string] $Now, [scriptblock] $Do) {
    if (-not (Test-ToDo $Name)) { return }
    $sync.now = "Now: $Now"
    $from = Get-Date
    $result = 'passed'
    try {
        $said = [string]((& $Do) -join ' ')
        # What only the website can tell is never called passed here.
        if ($said -match '^WEBSITE: ') { ($result, $said) = ('done, look at the website', $said.Substring(9)) }
    }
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
        # Only on itself: another window at that place isn't touched.
        if ([Pc]::IsAt($Window, $X, $Y)) { [Pc]::SetCursorPos($X, $Y) | Out-Null; [Pc]::Click() }
        else { [Pc]::ShowWindow($Window, 6) | Out-Null; Start-Sleep -Milliseconds 300; [Pc]::ShowWindow($Window, 9) | Out-Null }
        Start-Sleep -Milliseconds 400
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
        Test-Stop
        if ([Pc]::GetForegroundWindow() -ne $Pad) { Bring-Front $Pad 600 20 }
        [Pc]::Press([int]$letter)
        Start-Sleep -Milliseconds $random.Next(25, 90)
    }
}
$chrome = @("$env:ProgramFiles", "${env:ProgramFiles(x86)}", "$env:LOCALAPPDATA") | ForEach-Object { "$_\Google\Chrome\Application\chrome.exe" } | Where-Object { Test-Path $_ } | Select-Object -First 1
function Open-Site([string] $Address) {
    Start-Process $chrome -ArgumentList "--user-data-dir=`"$profileFolder`"", '--no-first-run', '--no-default-browser-check', '--hide-crash-restore-bubble', '--window-position=392,8', '--window-size=620,470', '--new-window', $Address
    # The window of these tests, never one that somebody else has open.
    if (-not (Wait-For { $script:site = Get-ChromeWindow; $null -ne $site } 40)) { throw 'Chrome did not open.' }
    Bring-Front $site.MainWindowHandle 600 20
}
function Get-ChromeWindow {
    Get-CimInstance Win32_Process -Filter "Name='chrome.exe'" | Where-Object { $_.CommandLine -like "*$profileFolder*" -and $_.CommandLine -notlike '*--type=*' } |
        ForEach-Object { Get-Process -Id $_.ProcessId -ErrorAction SilentlyContinue } | Where-Object { $_.MainWindowHandle -ne 0 } | Select-Object -First 1
}
function Get-ChromeTitle { if ($site) { [Pc]::Title($site.MainWindowHandle) } }
function Test-Internet {
    $client = New-Object Net.Sockets.TcpClient
    try { $asked = $client.BeginConnect('www.daydesk.in', 443, $null, $null); return $asked.AsyncWaitHandle.WaitOne(4000) -and $client.Connected }
    catch { return $false } finally { $client.Close() }
}

$problem = $null
try {
    [Pc]::SetThreadExecutionState([uint32]'0x80000003') | Out-Null
    $entry = Get-ItemProperty 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\DayDeskDeviceManager' -ErrorAction SilentlyContinue
    if ($entry) { Read-Passed $entry.DisplayVersion }
    $toDo = @($minutes.Keys | Where-Object { Test-ToDo $_ })
    # That step waits until 6 minutes after Private time, and others may fill them.
    $between = ('Word on the screen', 'Blocked website', 'Warning', 'Question after a pause', 'Print', 'Key count', 'No internet' | Where-Object { $_ -in $toDo } | ForEach-Object { $minutes[$_] } | Measure-Object -Sum).Sum
    $minutes['No reminder after the end'] = [Math]::Max(1, 6 - $between)
    $long = ($toDo | Where-Object { $_ -ne 'Quiet mode' } | ForEach-Object { $minutes[$_] } | Measure-Object -Sum).Sum
    $number = 1
    $sync.now = @(
        "These tests use this PC's mouse and keyboard by themselves, for about $long minutes.$(if ($toDo -contains 'Quiet mode') { ' After that they wait for one change on the website, and then take 6 minutes more.' })", ''
        if ($passed.Count) { "Only what has not passed on this PC yet: $($toDo -join ', '). To do all of them again, first delete `"DayDesk PC test results`" on the Desktop.", '' }
        'Before you press Start:'
        "$number. Close everything private. DayDesk takes screenshots, as always."
        if ($toDo -match '^(Word|Blocked|Warning|No internet|Quiet)') { $number++; "$number. On the website, the rules `"Test Block`", `"Test Warning`" and `"Test word`" are on." }
        '', 'After Start:'
        if ($toDo -contains 'No internet') { $number++; "$number. Windows asks once about `"Windows PowerShell`". Press Yes. It is for the test without internet." }
        $number++; "$number. Leave the PC alone.", ''
        'Stop ends the tests at any time, and puts everything back.') -join "`r`n"
    $drawing.BeginInvoke() | Out-Null
    while (-not $sync.start) { Test-Stop; Start-Sleep -Milliseconds 200 }
    if ($sync.stop) { throw 'Stopped' }

    $sync.now = 'Looking at DayDesk on this PC...'
    if (-not $entry) { throw 'DayDesk is not installed on this PC.' }
    $results.Add("DayDesk $($entry.DisplayVersion), Windows $([Environment]::OSVersion.Version), $((Get-Date).ToString('d MMM yyyy'))") | Out-Null
    foreach ($name in $minutes.Keys) { if ($passed[$name]) { $results.Add($passed[$name]) | Out-Null } }
    $begun = $true
    if ([Environment]::OSVersion.Version.Build -ge 22000) { throw 'These tests are for Windows 10. This PC has a newer Windows.' }
    if (-not $chrome) { throw 'Google Chrome is not on this PC.' }
    if (-not (Wait-For { Test-Sign } 20)) { throw 'There is no DayDesk sign near the clock. Is this person in Interactive mode, and is the notice confirmed?' }
    if (Test-Private) { throw 'Private time is on. End it first, and open the tests again.' }
    Close-Talk
    if (Test-ToDo 'No internet') {
        try { Start-Process $shell -Verb RunAs -ArgumentList (Get-Call 'Net' $PID) -WindowStyle Minimized } catch { }
        $mayCut = $null -ne (Wait-For { (Get-NetState) -eq 'on' } 30)
    }

    Step 'Reminder in Private time' 'Private time and its reminder. About 12 minutes, most of it waiting.' {
        $window = Open-Private
        # From here on it is ended whatever happens, also after a restart: at the next sign-in this file is opened once.
        Set-Content $privateFile 'begun by the tests'
        Copy-Item (Join-Path $Folder 'kit.ps1') (Join-Path $Folder 'tidy.cmd') -Force
        # Making a key that is there already would empty it, and other programs keep things in it.
        if (-not (Test-Path $atSignIn)) { New-Item $atSignIn | Out-Null }
        Set-ItemProperty $atSignIn -Name $atSignInName -Value "`"$(Join-Path $Folder 'tidy.cmd')`" -Role Tidy"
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
        "First reminder after $first seconds, and it went by itself. Typing went on. The second one stayed under the mouse, and its button ended Private time. The sign: $opened."
    }
    if (-not (Stop-Private)) { throw 'Private time could not be ended. End it from the DayDesk sign.' }

    Step 'Word on the screen' 'a word that a rule looks for, in Notepad. 2 minutes.' {
        $pad = New-Pad 'word'
        Write-Keys $pad ('day' + 'desk' + 'test ')
        Save-Picture 'word'
        Rest 90
        'WEBSITE: Written. The website must have one alert of the rule "Test word", with a screenshot.'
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
            if (Wait-For { Get-Window 'Welcome back' } 15) { $script:pauseNeeded = $seconds; break }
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
    Step 'Print' 'printing small pages into files. No paper is used. 2 minutes.' {
        # Printing into a file works with a printer of the PC itself, and then nothing comes out of it. One that others use
        # too, that is off or paused, or that would ask something, such as a fax, is left alone.
        $windows = 'Microsoft Print to PDF', 'Microsoft XPS Document Writer'
        $own = @(Get-CimInstance Win32_Printer | Where-Object {
                $_.Local -and -not $_.Network -and -not $_.Shared -and -not $_.WorkOffline -and $_.ExtendedPrinterStatus -notin 7, 8 -and -not ($_.PrinterState -band 1) -and
                ($_.Name -in $windows -or ($_.PortName -match '^(USB|DOT4|LPT|COM)\d' -and $_.DriverName -notmatch 'fax')) })
        $use = $own | Sort-Object { if ($_.Name -in $windows) { $windows.IndexOf($_.Name) } elseif ($_.Default) { 2 } else { 3 } } | Select-Object -First 1
        if (-not $use) { throw 'This PC has no printer that these tests may use: its own, switched on, and not shared.' }
        $printer = $use.Name
        $toPdf = $printer -eq $windows[0]
        $script:printed = $true
        $kind = if ($toPdf) { 'pdf' } else { 'print' }
        function Print-Page([string] $Name, [string] $To) {
            Remove-Item $To -ErrorAction SilentlyContinue
            $job = New-Object System.Drawing.Printing.PrintDocument
            $job.PrintController = New-Object System.Drawing.Printing.StandardPrintController
            $job.PrinterSettings.PrinterName = $printer
            $job.PrinterSettings.PrintToFile = $true
            $job.PrinterSettings.PrintFileName = $To
            $job.DocumentName = $Name
            $job.add_PrintPage({ param($from, $page) $page.Graphics.DrawString('DayDesk test page', (New-Object System.Drawing.Font 'Arial', 14), [System.Drawing.Brushes]::Black, 60, 60) })
            $job.Print()
            $job.Dispose()
        }
        $file = Join-Path $Folder 'DayDesk print test.txt'
        $pdf = Join-Path $Folder "print-test.$kind"
        if ($toPdf) {
            [IO.File]::WriteAllText($file, 'DayDesk print test 123')
            Remove-Item $pdf -ErrorAction SilentlyContinue
            Start-Process notepad.exe -ArgumentList '/pt', "`"$file`"", "`"$printer`""
            # It belongs to Notepad's window, so it isn't among the windows of the desktop.
            if (-not (Wait-For { [Pc]::Shows('Save Print Output As') } 40)) { throw 'Windows did not ask where to save the PDF.' }
            Rest 1
            $ask = [System.Windows.Automation.AutomationElement]::FromHandle([Pc]::Named('Save Print Output As'))
            $edit = New-Object System.Windows.Automation.AndCondition(
                (New-Object System.Windows.Automation.PropertyCondition([System.Windows.Automation.AutomationElement]::ControlTypeProperty, [System.Windows.Automation.ControlType]::Edit)),
                (New-Object System.Windows.Automation.PropertyCondition([System.Windows.Automation.AutomationElement]::AutomationIdProperty, '1001')))
            $ask.FindFirst('Descendants', $edit).GetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern).SetValue($pdf)
            Rest 1
            Save-Picture 'print'
            Press-Button $ask 'Save'
        }
        else { Print-Page 'DayDesk print test' $pdf }
        # Windows' printer for plain text makes a file of a few letters.
        $least = if ($toPdf) { 500 } else { 0 }
        $took = Wait-For { (Test-Path $pdf) -and (Get-Item $pdf).Length -gt $least } 120
        if (-not $took) {
            $queue = (@(Get-PrintJob -PrinterName $printer -ErrorAction SilentlyContinue | ForEach-Object { "$($_.JobStatus) $($_.Size)" }) -join ', ')
            throw "Nothing was printed into the file in 2 minutes. $(if (Test-Path $pdf) { "The file has $((Get-Item $pdf).Length) bytes" } else { 'There is no file' }). In the printer's list: $(if ($queue) { $queue } else { 'nothing' })."
        }
        # Small pages right after each other, as at a counter: a printer is done with one before anybody looks.
        foreach ($number in 1..8) {
            Print-Page "DayDesk small print $number" (Join-Path $Folder "small-$number.$kind")
        }
        if (-not (Wait-For { @(Get-ChildItem $Folder -Filter "small-*.$kind" | Where-Object Length -gt $least).Count -eq 8 } 60)) { throw 'The 8 small pages were not all printed.' }
        Rest 10
        "WEBSITE: Printed `"DayDesk print test`" $(if ($toPdf) { 'from Notepad to PDF' } else { 'into a file, with another printer of this PC, because it has none for PDF' }) (after $took seconds), and `"DayDesk small print`" 1 to 8. The website must have all 9, each with 1 page and its picture."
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
        "WEBSITE: 1,000 keys made by the kit, from $($from.ToString('HH:mm')) to $($to.ToString('HH:mm')). The website must show 1,000 for these minutes."
    }
    Step 'No internet' "the internet is off for $(if ($Trial) { 'a moment' } else { '17 minutes' }), and work goes on." {
        if (-not $mayCut) { throw 'Not done, because Windows was not allowed to switch the internet off.' }
        if (-not (Test-Internet)) { throw 'Not done, because there was no internet before it.' }
        ($long, $siteAfter) = if ($Trial) { 45, 12 } else { 1020, 240 }
        Set-Content $netAsk "$long"
        $off = Get-Date
        if (-not (Wait-For { (Get-NetState) -eq 'off' } 30)) { throw 'The internet could not be switched off.' }
        if (Test-Internet) { Remove-Item $netAsk; throw 'The internet stayed on.' }
        $pad = New-Pad 'offline'
        $blocked = $null
        while ((Get-NetState) -eq 'off') {
            if (((Get-Date) - $off).TotalSeconds -gt $long + 30) { throw 'The internet did not come back by itself. Restart the PC: then it is back.' }
            Write-Keys $pad 'work without internet '
            Rest $random.Next(8, 25)
            if ($null -eq $blocked -and ((Get-Date) - $off).TotalSeconds -gt $siteAfter) {
                Open-Site 'https://example.com/'
                $blocked = $null -ne (Wait-For { (Get-ChromeTitle) -like 'Site blocked*' } 60)
                Close-Chrome
                Bring-Front $pad 600 20
            }
        }
        $on = Get-Date
        Set-Content $netAsk 'end'
        if (-not (Wait-For { Test-Internet } 90)) { throw 'The internet did not come back by itself. Restart the PC.' }
        if (($on - $off).TotalSeconds -lt $long - [Math]::Min(30, $long / 10)) { throw "The internet was back after $([int]($on - $off).TotalSeconds) seconds already, so this wasn't tested." }
        if (-not $blocked) { throw 'The blocked website did not get DayDesk''s page without internet.' }
        "WEBSITE: Off from $($off.ToString('HH:mm:ss')) to $($on.ToString('HH:mm:ss')), and back by itself. The blocked website had its page without internet too. The work of that time must be on the website a few minutes later."
    }
    Step 'No reminder after the end' 'looking whether a reminder still comes.' {
        if (-not $endedAt) { throw 'Not done, because Private time was not ended by its reminder.' }
        while (((Get-Date) - $endedAt).TotalSeconds -lt 345) { Rest 1 }
        Test-Stop
        if ($lateReminder) { throw "A reminder came at $($lateReminder.ToString('HH:mm:ss'))." }
        "None came in the $([int]((Get-Date) - $endedAt).TotalMinutes) minutes after the end."
    }

    # ---- Quiet mode. The sign goes when the website's change has reached the PC.
    if (Test-ToDo 'Quiet mode') {
        $sync.now = @(
            'WAITING FOR YOU. On your phone or Mac, on the website:'
            'gear icon, "User Master", find the person of this PC, "Edit", "Monitoring mode": "Background - for this person", "Save".', ''
            'The tests go on by themselves about a minute later. They wait for up to 8 hours. Leave the PC on.') -join "`r`n"
        Set-Content (Join-Path $Folder 'waiting.txt') 'quiet'
        $quietAsked = $true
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
        # DayDesk empties the tab and says nothing.
        $left = Wait-For { (Get-ChromeTitle) -like 'about:blank*' } 60
        Rest 5
        $title = Get-ChromeTitle
        Save-Picture 'quiet-site'
        if ($title -match 'blocked') { throw 'The page that names DayDesk came.' }
        if (-not $left -or $title -notlike 'about:blank*') { throw "The blocked website stayed open: $title" }
        Close-Chrome
        Open-Site 'https://www.youtube.com/'
        if (Wait-For $seen 110) { throw 'A warning came.' }
        Close-Chrome
        New-Pad 'quiet' | Out-Null
        $script:still = $true
        # How long it took in the last run isn't known here, but never longer than this.
        if (-not $pauseNeeded -and $passed['Question after a pause']) { $pauseNeeded = 380 }
        Rest $(if ($pauseNeeded) { $pauseNeeded } else { 85 })
        $script:still = $false
        [Pc]::Nudge(7, 3)
        if (Wait-For $seen 15) { throw 'A window of DayDesk came after the pause.' }
        Save-Picture 'quiet'
        if (Test-Sign) { throw 'The DayDesk sign is back.' }
        $listed = Get-ItemProperty 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\DayDeskDeviceManager'
        if ($listed.DisplayName -ne 'DayDesk Device Manager' -or $listed.PSObject.Properties['SystemComponent']) { throw 'Windows does not list DayDesk Device Manager.' }
        if ((Get-Service DayDeskDeviceManager).Status -ne 'Running') { throw 'The program does not run.' }
        $question = if ($pauseNeeded) { 'no question after a pause' } else { '(the question after a pause was not tested, because it did not come before either)' }
        "No sign, no page, no warning and $question. The site was closed, and DayDesk Device Manager is still in Windows' list."
    }
}
catch { $problem = "$_" }
finally {
    $left = @(Clear-Up)
    if ($problem) { $results.Add($(if ($problem -eq 'Stopped') { 'Stopped by hand.' } else { "Ended early: $problem" })) | Out-Null }
    foreach ($one in $left) { $results.Add($one) | Out-Null }
    if ($quietAsked) { $results.Add('On the website, put the person back: User Master, "Edit", "Monitoring mode": "From role (Interactive)", "Save".') | Out-Null }
    # Closed before anything was done, the results of the last run stay as they are.
    if ($begun -or -not (Test-Path $onDesktop)) { $results | Out-File $onDesktop -Encoding utf8 }
    ConvertTo-Json @($log) | Out-File (Join-Path $Folder 'steps.json') -Encoding utf8
    Set-Content $cleanFile ($left -join ' ')
    Show-Results
    $sync.next = ''
    $sync.now = "DayDesk PC tests finished. $(if ($left) { $left -join ' ' } else { 'What they changed on this PC is put back.' })" + ' These lines are also on the Desktop, in "DayDesk PC test results".'
    $sync.done = $true
    # The window stays, so that a screenshot of DayDesk has it too.
    # Without the black window it goes too, unless something is left that someone must read.
    while (-not $sync.closed -and ($left -or (Test-Runs $Main))) { Start-Sleep -Milliseconds 300 }
    [Pc]::SetThreadExecutionState([uint32]'0x80000000') | Out-Null
    # When the black window was closed, nobody else is there to take this folder away.
    if (-not $Trial -and -not (Test-Runs $Main) -and -not $left) { Get-ChildItem $Folder | Remove-Item -Recurse -Force -ErrorAction SilentlyContinue }
    # The small window has a thread of its own, which would hold this program open.
    [Environment]::Exit(0)
}
