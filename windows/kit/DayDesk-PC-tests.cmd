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
# On the website a person signs in by hand, in a browser window of these tests that keeps nothing once it is closed. There
# the tests press what a person would press, and only in the made-up company Demo Exports.
# What it changes for a while, it puts back: Private time that it began, those settings on the website, and the way to the
# internet, for which Windows asks once. The rules on the website whose names begin with "Test" are there for these tests, and
# are off afterwards. Should the PC restart in the middle, the internet is back by itself, and at the next sign-in this file
# ends Private time and says what must be put back on the website. As the last test it locks the PC and restarts it, and
# looks once more after that.
# The lines above are for Windows' command window, which hands the rest to PowerShell.
param(
    [string] $Folder,
    [ValidateSet('Open', 'Main', 'Net', 'NetCare', 'Tidy', 'After')] [string] $Role = 'Open',
    [int] $Main,
    # For GitHub's throwaway machine: no internet for less than a minute only, short work, no restart, and pictures of each step.
    [switch] $Trial,
    [string] $Site = 'https://monitor.daydesk.in',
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
# The site's own addresses: signing in can lead from one to another.
$siteAddress = if ($Site -eq 'https://monitor.daydesk.in') { 'https://(www|monitor|work)\.daydesk\.in' } else { [regex]::Escape($Site) }
# Stands there as long as Private time is on that these tests began. Nobody else's is ever ended.
$privateFile = Join-Path $Folder 'private-time.txt'
$atSignIn = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\RunOnce'
$atSignInName = 'DayDesk PC tests, put back'
# What must still be put back on the website, and what the last test needs to know after the restart.
$siteFile = Join-Path $Folder 'website.json'
$afterFile = Join-Path $Folder 'after.json'
$afterName = 'DayDesk PC tests, after the restart'
$onDesktop = Join-Path ([Environment]::GetFolderPath('Desktop')) 'DayDesk PC test results.txt'
$listKey = 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\DayDeskDeviceManager'
$isEleven = [Environment]::OSVersion.Version.Build -ge 22000
$shell = 'powershell.exe'
function Get-Call([string] $As, [int] $Of, [string] $In = $Folder) {
    $call = "-NoProfile -ExecutionPolicy Bypass -File `"$In\kit.ps1`" -Folder `"$Folder`" -Role $As -Main $Of"
    if ($Trial) { $call += " -Trial -Site `"$Site`"" }
    if ($Only) { $call += " -Only `"$Only`"" }
    return $call
}
# From here on everything is put back whatever happens, also after a restart: at the next sign-in this file is opened once.
function Set-AtSignIn([string] $Name, [string] $File, [string] $As) {
    $copy = Join-Path $Folder $File
    Copy-Item (Join-Path $Folder 'kit.ps1') $copy -Force
    # Windows would ask about a file that was downloaded, and wait for the answer.
    Unblock-File $copy
    # Making a key that is there already would empty it, and other programs keep things in it.
    if (-not (Test-Path $atSignIn)) { New-Item $atSignIn | Out-Null }
    Set-ItemProperty $atSignIn -Name $Name -Value "`"$copy`" -Role $As$(if ($Trial) { " -Trial -Site $Site" })"
}
function Test-Locked { $here = (Get-Process -Id $PID).SessionId; $null -ne (Get-Process LogonUI -ErrorAction SilentlyContinue | Where-Object SessionId -eq $here) }
function Get-Boot { (Get-CimInstance Win32_OperatingSystem).LastBootUpTime }
# The program's two processes: the service and the helper of whoever is signed in. Windows tells these figures to everybody.
function Get-Program {
    $service = Get-CimInstance Win32_Service -Filter "Name='DayDeskDeviceManager'"
    $all = @(Get-CimInstance Win32_Process -Filter "Name='DayDeskDeviceManager.exe'")
    [pscustomobject]@{
        At = Get-Date
        ProcessId = $service.ProcessId
        Started = ($all | Where-Object ProcessId -eq $service.ProcessId).CreationDate
        Seconds = ($all | ForEach-Object { ($_.KernelModeTime + $_.UserModeTime) / 1e7 } | Measure-Object -Sum).Sum
        Memory = [int](($all | Measure-Object PrivatePageCount -Sum).Sum / 1MB)
    }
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
    Write-Host 'This window switches the internet off for the test without internet, and on again. For another test it ends DayDesk once, which then starts again by itself. It closes by itself.'
    New-Item -ItemType Directory -Force $netFolder | Out-Null
    Restore-Routes | Out-Null
    Copy-Item "$Folder\kit.ps1" "$netFolder\kit.ps1" -Force
    Start-Process $shell -ArgumentList (Get-Call 'NetCare' $PID $netFolder) -WindowStyle Minimized
    Say-Net 'on'
    try {
        while (Test-Runs $Main) {
            Start-Sleep -Milliseconds 300
            # A number of seconds, never more than 20 minutes, the word that DayDesk's program is to be ended once, or the word
            # that this window isn't needed any more. Nothing else can be asked for.
            $asked = [string](Get-Content $netAsk -TotalCount 1 -ErrorAction SilentlyContinue)
            if ($asked -eq 'end') { break }
            if ($asked -eq 'program') {
                # What someone with an administrator's rights could do in Task Manager.
                Remove-Item $netAsk -ErrorAction SilentlyContinue
                Stop-Process -Id (Get-CimInstance Win32_Service -Filter "Name='DayDeskDeviceManager'").ProcessId -Force
                continue
            }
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
    if ((Test-Path $privateFile) -or (Test-Path $siteFile)) { & $tidy }
    Remove-Item $cleanFile, $netState, $netAsk, $afterFile, $siteFile -ErrorAction SilentlyContinue
    Set-Content $netState 'none'
    $tests = Start-Process $shell -ArgumentList (Get-Call 'Main' $PID) -PassThru
    $tests.WaitForExit()
    if (-not (Test-Path $cleanFile)) { & $tidy; Write-Host 'The tests were closed before their end.'; if (-not $Trial) { Start-Sleep -Seconds 10 } }
    if (-not $Trial -and -not (Test-Path $privateFile) -and -not (Test-Path $afterFile)) { Get-ChildItem $Folder -ErrorAction SilentlyContinue | Remove-Item -Recurse -Force -ErrorAction SilentlyContinue }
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
    // Of a window with one box.
    public static string TextOf(IntPtr pad) {
        var text = new StringBuilder(20000);
        SendMessage(FindWindowEx(pad, IntPtr.Zero, null, null), 0x000D, (IntPtr)20000, text);
        return text.ToString();
    }
    [DllImport("user32.dll")] public static extern bool LockWorkStation();
    [StructLayout(LayoutKind.Sequential, Pack = 4)] struct Right { public int Count; public long Id; public int On; }
    [DllImport("kernel32.dll")] static extern IntPtr GetCurrentProcess();
    [DllImport("advapi32.dll", SetLastError = true)] static extern bool OpenProcessToken(IntPtr process, int access, out IntPtr token);
    [DllImport("advapi32.dll", CharSet = CharSet.Unicode, SetLastError = true)] static extern bool LookupPrivilegeValue(string system, string name, out long id);
    [DllImport("advapi32.dll")] static extern bool AdjustTokenPrivileges(IntPtr token, bool none, ref Right right, int size, IntPtr old, IntPtr needed);
    [DllImport("advapi32.dll", CharSet = CharSet.Unicode)] static extern int InitiateShutdown(string computer, string words, int seconds, int how, uint why);
    [DllImport("advapi32.dll", CharSet = CharSet.Unicode)] static extern bool AbortSystemShutdown(string computer);
    // A planned restart that opens the person's programs again, without force. 0 when Windows takes it, or else why not.
    public static int AskRestart(int seconds, string words) {
        IntPtr token; var right = new Right { Count = 1, On = 2 };
        if (!OpenProcessToken(GetCurrentProcess(), 0x28, out token) || !LookupPrivilegeValue(null, "SeShutdownPrivilege", out right.Id)) return Marshal.GetLastWin32Error();
        AdjustTokenPrivileges(token, false, ref right, 0, IntPtr.Zero, IntPtr.Zero);
        return InitiateShutdown(null, words, seconds, 0x84, 0x80000000);
    }
    public static bool CallRestartOff() { return AbortSystemShutdown(null); }
}
'@
# The printers and what waits in them, asked of the print service itself. Windows' other way, through WMI, answers with an
# error on some PCs.
Add-Type @'
using System; using System.Collections.Generic; using System.ComponentModel; using System.Runtime.InteropServices;
public class Printer { public string Name, Port, Driver; public uint Attributes, Status; }
public class PrintJob { public string Printer, Document; public uint Number, Status, Size; }
public static class Printers {
    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)] struct Info2 {
        public string Server, Name, Share, Port, Driver, Comment, Location; public IntPtr Mode; public string Separator, Processor, DataType, Parameters; public IntPtr Security;
        public uint Attributes, Priority, DefaultPriority, StartTime, UntilTime, Status, Jobs, Speed;
    }
    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)] struct Job2 {
        public uint Number; public string Printer, Machine, User, Document, Notify, DataType, Processor, Parameters, Driver; public IntPtr Mode; public string StatusText; public IntPtr Security;
        public uint Status, Priority, Position, StartTime, UntilTime, Pages, Size;
        public ushort Year, Month, WeekDay, Day, Hour, Minute, Second, Thousandth; public uint Time, Printed;
    }
    [DllImport("winspool.drv", CharSet = CharSet.Unicode, SetLastError = true)] static extern bool EnumPrinters(uint which, string name, uint level, IntPtr list, uint size, out uint needed, out uint count);
    [DllImport("winspool.drv", CharSet = CharSet.Unicode, SetLastError = true)] static extern bool OpenPrinter(string name, out IntPtr printer, IntPtr defaults);
    [DllImport("winspool.drv")] static extern bool ClosePrinter(IntPtr printer);
    [DllImport("winspool.drv", CharSet = CharSet.Unicode, SetLastError = true)] static extern bool EnumJobs(IntPtr printer, uint first, uint most, uint level, IntPtr list, uint size, out uint needed, out uint count);
    [DllImport("winspool.drv", CharSet = CharSet.Unicode, SetLastError = true)] static extern bool SetJob(IntPtr printer, uint job, uint level, IntPtr info, uint command);
    delegate bool Ask(IntPtr list, uint size, out uint needed, out uint count);
    // Windows says first how much room it needs. If more has come by then, it is asked again.
    static List<T> Read<T>(Ask ask) {
        var found = new List<T>(); uint needed, count, size = 0; var list = IntPtr.Zero;
        try {
            for (var time = 0; ; time++) {
                if (ask(list, size, out needed, out count)) break;
                var error = Marshal.GetLastWin32Error();
                if (error != 122 || time == 5) throw new Win32Exception(error);
                Marshal.FreeHGlobal(list); list = Marshal.AllocHGlobal((int)needed); size = needed;
            }
            for (var i = 0; i < count; i++) found.Add((T)Marshal.PtrToStructure(list + i * Marshal.SizeOf(typeof(T)), typeof(T)));
            return found;
        } finally { Marshal.FreeHGlobal(list); }
    }
    // Those of this PC.
    public static Printer[] All() {
        return Read<Info2>((IntPtr list, uint size, out uint needed, out uint count) => EnumPrinters(2, null, 2, list, size, out needed, out count))
            .ConvertAll(one => new Printer { Name = one.Name, Port = one.Port, Driver = one.Driver, Attributes = one.Attributes, Status = one.Status }).ToArray();
    }
    public static PrintJob[] Jobs(string name) {
        IntPtr printer; if (!OpenPrinter(name, out printer, IntPtr.Zero)) return new PrintJob[0];
        try {
            return Read<Job2>((IntPtr list, uint size, out uint needed, out uint count) => EnumJobs(printer, 0, 500, 2, list, size, out needed, out count))
                .ConvertAll(one => new PrintJob { Printer = name, Number = one.Number, Document = one.Document, Status = one.Status, Size = one.Size }).ToArray();
        } finally { ClosePrinter(printer); }
    }
    public static void Cancel(PrintJob job) {
        IntPtr printer; if (!OpenPrinter(job.Printer, out printer, IntPtr.Zero)) return;
        SetJob(printer, job.Number, 0, IntPtr.Zero, 5); ClosePrinter(printer);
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
$sync = [hashtable]::Synchronized(@{ stop = $false; start = $false; now = ''; lines = ''; done = $false; closed = $false; pads = ''; pad = [IntPtr]::Zero })
$tidying = $Role -eq 'Tidy'
$still = $false
$endedAt = $null
$lateReminder = $null
$pauseNeeded = $null
$hasSite = $false
$siteProblem = 'Nobody signed in.'
$restarts = $false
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
# A page writes some words in capitals that stand in it in small letters.
function Find-All($In, [string] $Name) {
    $named = New-Object System.Windows.Automation.PropertyCondition([System.Windows.Automation.AutomationElement]::NameProperty, $Name, [System.Windows.Automation.PropertyConditionFlags]::IgnoreCase)
    @($In.FindAll('Descendants', $named))
}
# Also a word that stands in a table's cell beside another one: Windows' usual list has only the whole cell.
function Find-Deep($In, [string] $Name) {
    $every = New-Object System.Windows.Automation.CacheRequest
    $every.TreeFilter = [System.Windows.Automation.Automation]::RawViewCondition
    $on = $every.Activate()
    try { Find-All $In $Name } finally { $on.Dispose() }
}
# The one that can do this, such as the box and not the words beside it.
function Find-Able($In, [string] $Name, $Pattern) {
    foreach ($one in Find-All $In $Name) { $able = $null; if ($one.TryGetCurrentPattern($Pattern, [ref] $able)) { return $one } }
}
function Press-Button($Window, [string] $Name) {
    $button = if ($Window) { Find-Able $Window $Name ([System.Windows.Automation.InvokePattern]::Pattern) }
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
# Its title, which Windows 11 gives it, is none of our business: "$null" would ask for one without a title.
function Get-Bar([string] $Kind) { [Pc]::FindWindowEx([IntPtr]::Zero, [IntPtr]::Zero, $Kind, [NullString]::Value) }
# The place behind the small arrow is another window in Windows 11, which is always there and only sometimes on the screen.
$moreSigns = if ($isEleven) { 'TopLevelWindowForOverflowXamlIsland' } else { 'NotifyIconOverflowWindow' }
function Test-Shown([IntPtr] $Bar) {
    if ($Bar -eq [IntPtr]::Zero -or -not [Pc]::IsWindowVisible($Bar)) { return $false }
    try { -not $isEleven -or -not [System.Windows.Automation.AutomationElement]::FromHandle($Bar).Current.IsOffscreen } catch { $false }
}
# The words that Windows 11 shows under the mouse have the same name as what they are about, and come before it.
$hints = [System.Windows.Automation.ControlType]::ToolTip, [System.Windows.Automation.ControlType]::Text
function Find-In([IntPtr] $Bar, [string] $Names) {
    if (-not (Test-Shown $Bar)) { return }
    # The taskbar's own button of an open window has its name too, and is no sign.
    [System.Windows.Automation.AutomationElement]::FromHandle($Bar).FindAll('Descendants', [System.Windows.Automation.Condition]::TrueCondition) |
        Where-Object { $_.Current.Name -match $Names -and $_.Current.Name -notlike '*running window*' -and $(if ($isEleven) { $_.Current.ControlType -notin $hints } else { -not $_.Current.IsOffscreen }) } | Select-Object -First 1
}
# What the taskbar tells, for finding out on GitHub's machine why a sign wasn't found.
function Save-Signs {
    if (-not $Trial) { return }
    $told = foreach ($kind in 'Shell_TrayWnd', $moreSigns) {
        $bar = Get-Bar $kind
        "$kind $bar shown $(Test-Shown $bar): $(if ($bar -ne [IntPtr]::Zero) { Get-Texts ([System.Windows.Automation.AutomationElement]::FromHandle($bar)) })"
    }
    Add-Content (Join-Path $Folder 'signs.txt') $told
}
function Switch-Arrow {
    $arrow = Find-In (Get-Bar 'Shell_TrayWnd') '^(Notification Chevron$|Show hidden icons|Hide)'
    if (-not $arrow) { return }
    if ($isEleven) { Click-On $arrow }
    else { try { $arrow.GetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern).Invoke() } catch { Click-On $arrow } }
    Start-Sleep -Milliseconds 700
}
function Find-Sign {
    # Windows 11 puts the program's name before it when the two differ.
    $name = '^(DayDesk )?DayDesk(: Private time is on)?\s*$'
    foreach ($try in 1..4) {
        foreach ($kind in 'Shell_TrayWnd', $moreSigns) { if ($sign = Find-In (Get-Bar $kind) $name) { return $sign } }
        if (-not (Test-Sign)) { return }
        if (-not (Test-Shown (Get-Bar $moreSigns))) { Switch-Arrow } else { Start-Sleep -Milliseconds 700 }
    }
    Save-Signs
}
# Other signs come and go, and then this one moves on.
function Test-There($Sign) {
    $box = $Sign.Current.BoundingRectangle
    $at = New-Object System.Windows.Point ($box.X + $box.Width / 2), ($box.Y + $box.Height / 2)
    try {
        $there = [System.Windows.Automation.AutomationElement]::FromPoint($at)
        # In Windows 11 that is the picture on the sign, or only the place in which all of them stand.
        if ($isEleven -and $there.Current.Name -eq 'System tray overflow window.') { return $true }
        $around = [System.Windows.Automation.TreeWalker]::RawViewWalker.GetParent($there)
        $there.Current.Name -match '^DayDesk' -or ($around -and $around.Current.Name -match '^DayDesk')
    }
    catch { $false }
}
function Open-Private {
    $tried = New-Object Collections.ArrayList
    # Windows lets no mouse of a program click while a window of an administrator is in front. A click can still be told to
    # the taskbar.
    $turn = 0
    # The taskbar of Windows 11 takes only real clicks. Windows 10 moves a new sign behind its arrow a little later, and a
    # click in that moment goes to the arrow: so each way has more than one try.
    foreach ($way in $(if ($isEleven) { 'clicked', 'clicked', 'clicked', 'clicked' } else { 'told', 'told', 'clicked', 'told', 'clicked' })) {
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
                if (Wait-For { Get-Window 'Private time' } 8) {
                    $script:opened = "$way, try $turn"
                    if ($Trial -and $turn -gt 1) { Add-Content (Join-Path $Folder 'signs.txt') "Opened at try ${turn}: $($tried -join '; ')" }
                    return Get-Window 'Private time'
                }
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
    $is = $sign.Current.Name -match 'Private time is on\s*$'
    if (Test-Shown (Get-Bar $moreSigns)) { Switch-Arrow }
    return $is
}
function Stop-Private {
    if (-not (Test-Path $privateFile)) { return $true }
    # Right after signing in, or while DayDesk starts anew, the sign isn't there yet.
    Wait-For { Test-Sign } 120 | Out-Null
    foreach ($try in 1..5) {
        try {
            if ((Test-Sign) -and -not (Test-Private)) {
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
# The window in which someone is signed in to the website has a folder of its own, and stays open longer.
$profileFolder = Join-Path $Folder 'browser'
$siteFolder = Join-Path $Folder 'website'
function Get-Browsers([string] $In) { Get-CimInstance Win32_Process -Filter "Name='chrome.exe' or Name='msedge.exe'" | Where-Object { $_.CommandLine -like "*$In*" } }
function Close-Browser([string] $In = $profileFolder) { Get-Browsers $In | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue } }
# Notepad only prints here.
function Close-Pads {
    $sync.pads = ''
    Get-CimInstance Win32_Process -Filter "Name='notepad.exe'" | Where-Object { $_.CommandLine -like "*$Folder*" } |
        ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
}
$chrome = @("$env:ProgramFiles", "${env:ProgramFiles(x86)}", "$env:LOCALAPPDATA") | ForEach-Object { "$_\Google\Chrome\Application\chrome.exe" } | Where-Object { Test-Path $_ } | Select-Object -First 1
$edge = @("${env:ProgramFiles(x86)}", "$env:ProgramFiles") | ForEach-Object { "$_\Microsoft\Edge\Application\msedge.exe" } | Where-Object { Test-Path $_ } | Select-Object -First 1
$browser = if ($chrome) { $chrome } else { $edge }
function Get-BrowserWindow([string] $In = $profileFolder) {
    Get-Browsers $In | Where-Object { $_.CommandLine -notlike '*--type=*' } |
        ForEach-Object { Get-Process -Id $_.ProcessId -ErrorAction SilentlyContinue } | Where-Object { $_.MainWindowHandle -ne 0 } | Select-Object -First 1
}
# Its own window for the website: nothing in it is kept once it is closed, and it tells other programs what it shows.
$siteWindow = '--guest', '--force-renderer-accessibility'
function Start-Browser([string] $Program, [string] $In, [string] $Address, [string[]] $More) {
    Start-Process $Program -ArgumentList (@("--user-data-dir=`"$In`"", '--no-first-run', '--no-default-browser-check', '--hide-crash-restore-bubble') + $More + $Address)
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

# ---- The website, in the browser window in which someone signed in. Only by the names that a person reads there too.

# Each opening has a number in its address, so that a page from before is never taken for the new one.
$opening = 0
$mark = ''
function Get-Page([string] $Path) {
    # While it opens another page Windows can have no answer for a moment.
    $window = $null
    foreach ($look in 1..12) { if ($window = Get-BrowserWindow $siteFolder) { break }; Test-Stop; Start-Sleep -Milliseconds 500 }
    if (-not $window) { Save-Browser "gone, asked for $Path"; throw 'The window with the website was closed.' }
    $kind = New-Object System.Windows.Automation.PropertyCondition([System.Windows.Automation.AutomationElement]::ControlTypeProperty, [System.Windows.Automation.ControlType]::Document)
    # A page that goes away at this moment answers with an error. Whoever waits for it looks again.
    try {
        foreach ($one in [System.Windows.Automation.AutomationElement]::FromHandle($window.MainWindowHandle).FindAll('Descendants', $kind)) {
            $pattern = $null
            if (-not $one.TryGetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern, [ref] $pattern)) { continue }
            if ($pattern.Current.Value -match "^$siteAddress$([regex]::Escape($Path))" -and $pattern.Current.Value.EndsWith($mark)) { return $one }
        }
    }
    catch { }
}
# For finding out on GitHub's machine what the browser did.
function Save-Browser([string] $What) {
    if (-not $Trial) { return }
    $told = Get-Browsers $siteFolder | Where-Object { $_.CommandLine -notlike '*--type=*' } | ForEach-Object { "$($_.ProcessId) window $((Get-Process -Id $_.ProcessId -ErrorAction SilentlyContinue).MainWindowHandle)" }
    if (-not $told) {
        $told = @(Get-WinEvent -FilterHashtable @{ LogName = 'Application'; StartTime = (Get-Date).AddMinutes(-3) } -ErrorAction SilentlyContinue | Where-Object { $_.Message -match 'chrome|msedge' } |
                ForEach-Object { "$($_.TimeCreated.ToString('HH:mm:ss')) $($_.Message -replace '\s+', ' ')" })
        $told += @(Get-ChildItem $siteFolder -Recurse -Filter *.dmp -ErrorAction SilentlyContinue | ForEach-Object { "$($_.LastWriteTime.ToString('HH:mm:ss')) $($_.Name)" })
    }
    [IO.File]::AppendAllText((Join-Path $Folder 'browser.txt'), "$((Get-Date).ToString('HH:mm:ss')) ${What}: $($told -join ', ')`r`n")
}
# The pages from before. If that fails they only stay open.
function Close-OldPages {
    try {
        $walker = [System.Windows.Automation.TreeWalker]::ControlViewWalker
        $tabs = @(foreach ($close in Find-All ([System.Windows.Automation.AutomationElement]::FromHandle((Get-BrowserWindow $siteFolder).MainWindowHandle)) 'Close') {
                $tab = $walker.GetParent($close)
                if ($tab.Current.ControlType -eq [System.Windows.Automation.ControlType]::TabItem) {
                    [pscustomobject]@{ Close = $close; Shown = $tab.GetCurrentPattern([System.Windows.Automation.SelectionItemPattern]::Pattern).Current.IsSelected }
                }
            })
        Save-Browser "$($tabs.Count) pages, shown: $($tabs.Shown -join ' ')"
        # Never the one that is shown, or all of them.
        if (@($tabs | Where-Object Shown).Count -ne 1) { return }
        foreach ($tab in $tabs | Where-Object { -not $_.Shown }) { $tab.Close.GetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern).Invoke(); Start-Sleep -Milliseconds 300 }
        Save-Browser 'closed the others'
    }
    catch { Save-Browser "pages not closed: $_" }
}
function Get-Shown($Thing) { $Thing.GetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern).Current.Value }
# The made-up company, and no other: nobody's real settings are ever touched.
function Test-Demo($Page) { @(Find-All $Page 'DEMO EXPORTS').Count + @(Find-All $Page 'DEMO EXPORTS PRIVATE LIMITED').Count -gt 0 }
function Open-Page([string] $Path, [string] $Until) {
    $script:opening++
    $script:mark = "?kit=$opening"
    Save-Browser "opening $Path$mark"
    Start-Browser $browser $siteFolder "$Site$Path$mark" $siteWindow
    $script:page = $null
    $came = Wait-For { $script:page = Get-Page $Path; $page -and (Test-Demo $page) -and (Find-Deep $page $Until) } 60
    if (-not $came) { Save-Browser "not there: $Until. Page: $(if ($page) { Get-Texts $page })"; throw "The website's page $Path did not open, or `"$Until`" is not on it. $(if ($page -and -not (Test-Demo $page)) { 'It is not that of Demo Exports.' })" }
    Save-Browser "opened $Path$mark"
    Close-OldPages
    Bring-Front (Get-BrowserWindow $siteFolder).MainWindowHandle 700 14
    Rest 1
    return $page
}
# The row around something in a table, if it has this too.
function Get-Row($Thing, [scriptblock] $Has) {
    $walker = [System.Windows.Automation.TreeWalker]::RawViewWalker
    $around = $Thing
    foreach ($step in 1..8) {
        $around = $walker.GetParent($around)
        if (-not $around -or $around.Current.ControlType -in [System.Windows.Automation.ControlType]::Table, [System.Windows.Automation.ControlType]::DataGrid, [System.Windows.Automation.ControlType]::Document) { return }
        if (& $Has $around) { return $around }
    }
}
function Get-Cells($Row) { @($Row.FindAll('Children', [System.Windows.Automation.Condition]::TrueCondition)) }
# Whom the website has at this PC.
function Find-Person {
    $page = Open-Page '/mon-all-devices' $env:COMPUTERNAME
    $wide = { param($row) (Get-Cells $row).Count -ge 8 }
    $rows = @(Find-Deep $page $env:COMPUTERNAME | ForEach-Object { Get-Row $_ $wide } | Where-Object { $_ })
    $heads = Find-All $page 'Who' | ForEach-Object { Get-Row $_ $wide } | Where-Object { $_ } | Select-Object -First 1
    if (-not $rows -or -not $heads) { throw 'This PC was not found on the website.' }
    $at = [array]::IndexOf(@(Get-Cells $heads | ForEach-Object { "$($_.Current.Name) $(Get-Texts $_)" -match '\bWho\b' }), $true)
    if ($at -lt 0) { throw 'The list of devices on the website has no "Who".' }
    # A PC that joined again stands there twice, with the same person.
    $who = @($rows | ForEach-Object { $cell = (Get-Cells $_)[$at]; if ($cell.Current.Name) { $cell.Current.Name } else { (Get-Texts $cell) -replace ' \| .*$' } } | Sort-Object -Unique)
    if ($who.Count -ne 1 -or $who[0] -in '', 'Unassigned', 'Credited to the device', ([string][char]0x2014) -or $who[0] -match '^\d+ accounts?$') { throw "The website has nobody at this PC, or more than one: $($who -join ', ')." }
    return $who[0]
}
function Open-Person([string] $Name) {
    $page = Open-Page '/set-users' $Name
    $rows = @(Find-Deep $page $Name | ForEach-Object { Get-Row $_ { param($row) $null -ne (Find-Named $row 'Edit') } } | Where-Object { $_ })
    if ($rows.Count -lt 1) { throw "There is no `"Edit`" for $Name." }
    # The name can stand twice in one row, but never in two rows.
    if (@($rows | ForEach-Object { $_.GetRuntimeId() -join '.' } | Sort-Object -Unique).Count -ne 1) { throw "Several people are called $Name." }
    Press-Button $rows[0] 'Edit'
    $script:box = $null
    if (-not (Wait-For { $script:box = Find-Able (Get-Page '/set-users') 'Monitoring mode' ([System.Windows.Automation.ValuePattern]::Pattern); $null -ne $box } 30)) { throw "The form of $Name did not open." }
    if (-not $box.Current.IsEnabled) { throw "$Name is signed in there, and nobody can change their own monitoring mode. Sign in as someone else." }
    return $box
}
# F is "From role", I is "Interactive" and B is "Background". The list takes the first letter, as from a person.
function Set-Mode([string] $Name, [string] $Letter) {
    $box = Open-Person $Name
    $was = Get-Shown $box
    if (-not $was.StartsWith($Letter, 'OrdinalIgnoreCase')) {
        $box.SetFocus()
        Rest 0.5
        if (-not [System.Windows.Automation.AutomationElement]::FocusedElement.Current.Name.StartsWith('Monitoring mode')) { throw 'The list "Monitoring mode" did not take the keyboard.' }
        [Pc]::Press([int][char]$Letter)
        if (-not (Wait-For { (Get-Shown $box).StartsWith($Letter, 'OrdinalIgnoreCase') } 5)) { throw "Monitoring mode stayed on `"$(Get-Shown $box)`"." }
    }
    $is = Get-Shown $box
    Press-Button (Get-Page '/set-users') 'Save'
    if (-not (Wait-For { -not (Find-Able (Get-Page '/set-users') 'Monitoring mode' ([System.Windows.Automation.ValuePattern]::Pattern)) } 30)) { throw 'The website did not save the monitoring mode.' }
    return @($was, $is)
}
function Set-Rules([bool] $On) {
    $toggle = [System.Windows.Automation.TogglePattern]::Pattern
    $names = @((Get-Switches (Open-Page '/mon-rules' 'Rules')).Keys)
    if (-not $names) { if ($On) { throw 'The website has no rule whose name begins with "Test".' } else { return } }
    foreach ($name in $names) {
        if ((Get-Switches (Get-Page '/mon-rules'))[$name] -eq $On) { continue }
        (Find-Able (Get-Page '/mon-rules') $name $toggle).GetCurrentPattern($toggle).Toggle()
        if (-not (Wait-For { (Get-Switches (Get-Page '/mon-rules'))[$name] -eq $On } 15)) { throw "The switch `"$name`" did not turn." }
        Rest 2
    }
    # What the page shows at once can still fail. Opened anew it shows what is saved.
    $kept = Get-Switches (Open-Page '/mon-rules' 'Rules')
    if (@($names | Where-Object { $kept[$_] -ne $On })) { throw 'The website did not save the rules.' }
    return $names
}
function Get-Switches($Page) {
    $of = @{}
    $toggle = [System.Windows.Automation.TogglePattern]::Pattern
    $able = New-Object System.Windows.Automation.PropertyCondition([System.Windows.Automation.AutomationElement]::IsTogglePatternAvailableProperty, $true)
    foreach ($one in $Page.FindAll('Descendants', $able)) {
        if ($one.Current.Name -cmatch '^Test .* on$') { $of[$one.Current.Name] = $one.GetCurrentPattern($toggle).Current.ToggleState -eq 'On' }
    }
    return $of
}
# Gives back what stood there.
function Set-Idle([int] $Minutes) {
    $name = 'Idle after, in minutes'
    $value = [System.Windows.Automation.ValuePattern]::Pattern
    $box = Find-Able (Open-Page '/set-company' $name) $name $value
    $was = [int](Get-Shown $box)
    if ($was -eq $Minutes) { return $was }
    $box.SetFocus()
    Rest 0.5
    if ([System.Windows.Automation.AutomationElement]::FocusedElement.Current.Name -ne $name) { throw "The box `"$name`" did not take the keyboard." }
    # End, away with what stands there, the number, Enter.
    [Pc]::Press(0x23)
    foreach ($time in 1..3) { [Pc]::Press(0x08) }
    foreach ($digit in "$Minutes".ToCharArray()) { [Pc]::Press([int]$digit) }
    [Pc]::Press(0x0D)
    Rest 3
    $now = Get-Shown (Find-Able (Open-Page '/set-company' $name) $name $value)
    if ($now -ne "$Minutes") { throw "`"$name`" is $now on the website, not $Minutes." }
    return $was
}
function Save-Keep($Keep) { $Keep | ConvertTo-Json | Set-Content $siteFile -Encoding UTF8 }
function Read-Keep { Get-Content $siteFile -Raw -Encoding UTF8 | ConvertFrom-Json }
# Everything that the tests need there. What stood there is noted before anything is changed.
function Set-Website {
    $person = Find-Person
    $name = 'Idle after, in minutes'
    $idle = [int](Get-Shown (Find-Able (Open-Page '/set-company' $name) $name ([System.Windows.Automation.ValuePattern]::Pattern)))
    $mode = Get-Shown (Open-Person $person)
    # Only these tests set 1 minute and Background, so an earlier one left them. 5 is what a company begins with.
    Save-Keep ([ordered]@{ person = $person; mode = $(if ($mode -like 'Interactive*') { 'I' } else { 'F' }); idle = $(if ($idle -eq 1) { 5 } else { $idle }); undo = @('mode', 'idle', 'rules') })
    Set-Idle 1 | Out-Null
    $is = (Set-Mode $person 'F')[1]
    if ($is -notlike '*(Interactive)*') { Set-Mode $person 'I' | Out-Null }
    Set-Rules $true | Out-Null
}
# Each of the three for itself, so that one that fails doesn't keep the others.
function Restore-Website {
    if (-not (Test-Path $siteFile)) { return $true }
    $keep = Read-Keep
    foreach ($try in 1..2) {
        foreach ($part in @($keep.undo)) {
            if (-not (Get-BrowserWindow $siteFolder)) { $script:siteProblem = 'The window with the website was closed.'; return $false }
            try {
                if ($part -eq 'mode') { Set-Mode $keep.person $keep.mode | Out-Null }
                elseif ($part -eq 'idle') { Set-Idle $keep.idle | Out-Null }
                else { Set-Rules $false | Out-Null }
                $keep.undo = @($keep.undo | Where-Object { $_ -ne $part })
                Save-Keep $keep
            }
            catch { if ("$_" -eq 'Stopped') { throw }; $script:siteProblem = "$_"; Start-Sleep -Seconds 2 }
        }
        if (-not $keep.undo) { Remove-Item $siteFile; return $true }
    }
    return $false
}
# In words, for whoever has to do it by hand.
function Get-Undone {
    $keep = Read-Keep
    $words = switch (@($keep.undo)) {
        'mode' { "User Master, $($keep.person), `"Monitoring mode`": `"$(if ($keep.mode -eq 'I') { 'Interactive' } else { 'From role' })`"." }
        'idle' { "Company Defaults, `"Idle after`": $($keep.idle)." }
        'rules' { 'Rules: switch off those that begin with "Test".' }
    }
    "ON THE WEBSITE PUT THIS BACK: $words ($siteProblem)"
}
# Closed, a guest's window keeps nothing, so that nobody is signed in any more.
function Close-Website {
    try {
        $out = Find-Able (Get-Page '/') 'Sign out' ([System.Windows.Automation.InvokePattern]::Pattern)
        if ($out) { $out.GetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern).Invoke(); Start-Sleep -Seconds 3 }
    }
    catch { }
    Close-Browser $siteFolder
    Wait-For { -not (Get-Browsers $siteFolder) } 10 | Out-Null
    Remove-Item $siteFolder -Recurse -Force -ErrorAction SilentlyContinue
}
function Get-Pages { foreach ($one in [Printers]::All()) { [Printers]::Jobs($one.Name) | Where-Object { $_.Document -like '*DayDesk print test*' -or $_.Document -like 'DayDesk small print *' } } }
# Gives back what could not be put back, in words for whoever is at the PC.
function Clear-Up {
    $script:tidying = $true
    $script:still = $false
    Remove-Item $netAsk -ErrorAction SilentlyContinue
    $ended = try { Stop-Private } catch { $false }
    if (-not $ended) { 'PRIVATE TIME IS STILL ON. End it from the DayDesk sign near the clock.' }
    if (Test-Path $siteFile) {
        $isBack = try { Restore-Website } catch { $false }
        if (-not $isBack) { Get-Undone }
        # It is said now, and nobody has to hear it twice.
        Remove-Item $siteFile -ErrorAction SilentlyContinue
    }
    foreach ($do in { Close-Website }, { Close-Browser }, { Close-Pads }) { try { & $do } catch { } }
    if ($printed -or $Role -eq 'Tidy') {
        try {
            Get-Pages | ForEach-Object { [Printers]::Cancel($_) }
            if (-not (Wait-For { -not (Get-Pages) } 15)) { 'A TEST PAGE IS STILL IN THE LIST OF A PRINTER. Open that printer in Windows, and cancel it.' }
        }
        catch { }
    }
    if ((Test-RoutesKept) -or (Get-NetState) -eq 'off') {
        $watch = [Diagnostics.Stopwatch]::StartNew()
        while (((Test-RoutesKept) -or (Get-NetState) -eq 'off') -and $watch.Elapsed.TotalSeconds -lt 40) { Start-Sleep -Milliseconds 300 }
        if ((Test-RoutesKept) -or (Get-NetState) -eq 'off') { 'THE INTERNET IS STILL OFF. Restart the PC: then it is back.' }
    }
    # Private time that is still on is ended at the next sign-in.
    if ($ended) { Remove-ItemProperty $atSignIn -Name $atSignInName -ErrorAction SilentlyContinue }
}
function Get-NetState { if (Test-Path $netState) { [string](Get-Content $netState -TotalCount 1 -ErrorAction SilentlyContinue) } }
function Test-Open {
    $one = New-Object Threading.Mutex($false, 'Local\DayDesk-PC-tests')
    $free = try { $one.WaitOne(0) } catch { $true }
    if ($free) { $one.ReleaseMutex() }
    $one.Dispose()
    return -not $free
}
if ($Role -eq 'Tidy' -and -not $Main -and (Test-Open)) {
    # Windows 11 opens what stands there for the next sign-in minutes late, and then these tests can be at work already.
    # They are left alone, and it stands there once more, but not at once: Windows would open it again and again.
    [Pc]::ShowWindow([Pc]::GetConsoleWindow(), 7) | Out-Null
    Start-Sleep -Seconds 60
    if ((Test-Open) -and -not (Test-Path $cleanFile)) { Set-AtSignIn $atSignInName 'tidy.cmd' 'Tidy' }
    exit
}
if ($Role -eq 'Tidy') {
    $left = @(Clear-Up)
    if ($Main) {
        Set-Content "$cleanFile.new" ($left -join ' ')
        Move-Item "$cleanFile.new" $cleanFile -Force
    }
    elseif ($left) {
        # After a restart nobody else is there to say it. The first step may not have been over yet, and then this begins the file.
        [Pc]::ShowWindow([Pc]::GetConsoleWindow(), 9) | Out-Null
        Add-Content $onDesktop (@('The PC restarted before the end of the tests.') + $left) -Encoding UTF8
        if ($Trial) { Set-Content (Join-Path $Folder 'told.txt') $left } else { Read-Host "The tests for DayDesk were cut off. $left Then press Enter" | Out-Null }
    }
    else { Get-ChildItem $Folder | Remove-Item -Recurse -Force -ErrorAction SilentlyContinue }
    exit
}

if ($Role -eq 'After') {
    $before = Get-Content $afterFile -Raw -ErrorAction SilentlyContinue | ConvertFrom-Json
    if (-not $before) { exit }
    [Pc]::ShowWindow([Pc]::GetConsoleWindow(), 9) | Out-Null
    Write-Host 'The last test for DayDesk: whether it is back after the restart. Up to 5 minutes.'
    $tidying = $true
    $name = 'Lock and restart'
    $result = 'done, look at the website'
    $boot = Get-Boot
    try {
        if ($boot -le [datetime]$before.boot) { throw 'Windows was not restarted.' }
        # The desktop comes with the sign-in, long before anything reaches this line.
        $here = (Get-Process -Id $PID).SessionId
        $desk = Get-Process explorer -ErrorAction SilentlyContinue | Where-Object SessionId -eq $here | Sort-Object StartTime | Select-Object -First 1
        $signedIn = if ($desk) { [int]($desk.StartTime - $boot).TotalSeconds } else { 0 }
        if (-not (Wait-For { (Get-Program).ProcessId } 120)) { throw 'DayDesk does not run after the restart.' }
        $started = [int]((Get-Program).Started - $boot).TotalSeconds
        if (-not (Wait-For { Test-Sign } 180)) { throw 'DayDesk runs after the restart, but its sign is not there.' }
        Rest 20
        if ([Pc]::Shows('This PC is monitored') -or [Pc]::Shows('This computer is monitored')) { throw 'The monitoring notice came again.' }
        if ((Get-ItemProperty $listKey).DisplayVersion -ne $before.version) { throw 'Another version of DayDesk runs now.' }
        if (-not $before.locked) { throw "DayDesk is back $started seconds after Windows began, but Windows did not lock the PC before, so that was not tested." }
        $said = "Locked at $(([datetime]$before.from).ToString('HH:mm')), restarted at $($boot.ToString('HH:mm')). DayDesk ran $started seconds after Windows began, $(if ($started -lt $signedIn) { 'before anybody was signed in' } else { 'after somebody was signed in' }), and its sign is there without a new notice. The website must have no screenshot while it was locked, and no alert that the program was stopped."
    }
    catch { ($result, $said) = ('NOT passed', "$_") }
    $line = "$(([datetime]$before.from).ToString('HH:mm:ss')) to $((Get-Date).ToString('HH:mm:ss')) $name - $result. $said"
    Add-Content $onDesktop $line -Encoding UTF8
    Remove-Item $afterFile
    Write-Host "`n$line`n`nThe tests are finished. All lines are on the Desktop, in `"DayDesk PC test results`"."
    if (-not $Trial) { Read-Host 'Press Enter to close this' | Out-Null; Get-ChildItem $Folder | Remove-Item -Recurse -Force -ErrorAction SilentlyContinue }
    exit
}

# ---- The small window

$ui = [runspacefactory]::CreateRunspace()
$ui.ApartmentState = 'STA'
$ui.ThreadOptions = 'ReuseThread'
$ui.Open()
$ui.SessionStateProxy.SetVariable('sync', $sync)
# Its words grow with what Windows is set to, and so does the window, as far as the windows beside it leave it room.
$grown = [Math]::Max(1, [Math]::Min([Math]::Min(1.5, [Pc]::GetDpiForSystem() / 96), ([Windows.Forms.Screen]::PrimaryScreen.WorkingArea.Height - 60) / 420))
$ui.SessionStateProxy.SetVariable('grown', $grown)
$drawing = [powershell]::Create()
$drawing.Runspace = $ui
$drawing.AddScript({
        Add-Type -AssemblyName System.Windows.Forms, System.Drawing
        function Get-Dots([int[]] $Of) { foreach ($one in $Of) { [int]($one * $grown) } }
        function Get-Font([string] $Style) { New-Object Drawing.Font 'Segoe UI', ([single](12 * $grown)), ([Drawing.FontStyle]$Style), ([Drawing.GraphicsUnit]::Pixel) }
        $form = New-Object Windows.Forms.Form
        $form.AutoScaleMode = 'None'
        $form.Text = 'PC tests for DayDesk'
        $form.TopMost = $true
        $form.StartPosition = 'Manual'
        $form.Location = New-Object Drawing.Point 8, 8
        $form.ClientSize = New-Object Drawing.Size (Get-Dots 372, 420)
        $form.FormBorderStyle = 'FixedSingle'
        $form.MaximizeBox = $false
        $form.Font = Get-Font 'Regular'
        $text = New-Object Windows.Forms.TextBox
        $text.Multiline = $true; $text.ReadOnly = $true; $text.ScrollBars = 'Vertical'; $text.TabStop = $false
        $text.Bounds = New-Object Drawing.Rectangle (Get-Dots 10, 196, 352, 170)
        # What happens now, and what someone has to do, always in sight. The results have a box of their own below it.
        $state = New-Object Windows.Forms.TextBox
        $state.Multiline = $true; $state.ReadOnly = $true; $state.ScrollBars = 'Vertical'; $state.TabStop = $false; $state.BorderStyle = 'None'
        $state.Font = Get-Font 'Bold'
        $state.Bounds = New-Object Drawing.Rectangle (Get-Dots 10, 10, 352, 176)
        $button = New-Object Windows.Forms.Button
        $button.Text = 'Start'
        $button.Bounds = New-Object Drawing.Rectangle (Get-Dots 262, 376, 100, 32)
        $form.Controls.AddRange(@($state, $text, $button))
        $button.Add_Click({
                if ($sync.done) { $sync.closed = $true; $form.Close() }
                elseif (-not $sync.start) { $sync.start = $true; $button.Text = 'Stop' }
                else { $sync.stop = $true; $button.Enabled = $false; $sync.now = 'Stopping, and putting everything back...' }
            })
        # When Windows ends, no window of these tests holds it back.
        $form.Add_FormClosing({ if ($_.CloseReason -eq 'WindowsShutDown') { return }; if ($sync.done) { $sync.closed = $true } else { $sync.stop = $true; $sync.start = $true; $_.Cancel = $true } })
        $tick = New-Object Windows.Forms.Timer
        $tick.Interval = 300
        # The window to type in belongs to these tests, so that nobody's Notepad is ever touched.
        $pad = New-Object Windows.Forms.Form
        $pad.StartPosition = 'Manual'
        $pad.SetBounds(392, 8, 620, 470)
        $paper = New-Object Windows.Forms.TextBox
        $paper.Multiline = $true; $paper.Dock = 'Fill'; $paper.ScrollBars = 'Vertical'; $paper.Font = New-Object Drawing.Font 'Consolas', 12
        $pad.Controls.Add($paper)
        $pad.Add_FormClosing({ if (-not $sync.done -and $_.CloseReason -ne 'WindowsShutDown') { $_.Cancel = $true } })
        $tick.Add_Tick({
                if ($pad.Text -ne $sync.pads -or $pad.Visible -ne [bool]$sync.pads) {
                    $paper.Clear(); $pad.Text = $sync.pads
                    if ($sync.pads) { $pad.WindowState = 'Normal'; $pad.Show(); $paper.Focus() | Out-Null; $sync.pad = $pad.Handle } else { $pad.Hide(); $sync.pad = [IntPtr]::Zero }
                }
                if ($state.Text -ne $sync.now) { $state.Text = $sync.now }
                # Without results yet, the words before Start have the whole window.
                $high = Get-Dots $(if ($sync.lines) { 176 } else { 356 })
                if ($state.Height -ne $high) { $state.Height = $high; $text.Visible = [bool]$sync.lines }
                if ($text.Text -ne $sync.lines) { $text.Text = $sync.lines; $text.SelectionStart = $text.Text.Length; $text.ScrollToCaret() }
                if ($sync.done -and $button.Text -ne 'Close') { $button.Text = 'Close'; $button.Enabled = $true }
            })
        $tick.Start()
        [Windows.Forms.Application]::Run($form)
    }) | Out-Null

# ---- The steps

$results = New-Object Collections.ArrayList
$log = New-Object Collections.ArrayList
# On the Desktop after each step already: a night can end by an update of Windows.
function Show-Results {
    $sync.lines = ($results -join "`r`n")
    if ($begun) { try { $results | Out-File $onDesktop -Encoding utf8 } catch { } }
}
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
$minutes = [ordered]@{
    'Reminder in Private time' = 12; 'Word on the screen' = 2; 'Blocked website' = 1; 'Blocked website in Edge' = 1; 'Warning' = 2
    'Question after a pause' = 5; 'Print' = 2; 'Key count' = 4; 'No internet' = 17; 'No reminder after the end' = 1
    'Program ended' = 4; 'Quiet mode' = 9; 'Steady mouse' = 33; 'Long work' = 360; 'Lock and restart' = 8
}
$passed = @{}
$thisPc = "Windows $([Environment]::OSVersion.Version) on $env:COMPUTERNAME"
function Read-Passed([string] $Version) {
    if (-not (Test-Path $onDesktop)) { return }
    $lines = @(Get-Content $onDesktop -Encoding UTF8)
    # Two PCs of one person can share a Desktop.
    $head = $lines -match "^$([regex]::Escape("DayDesk $Version, $thisPc,")) " | Select-Object -First 1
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
        if (Test-Locked) { throw 'Not done, because the PC was locked.' }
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
    # What failed while the internet was off must not leave the next step without it.
    if ((Test-Path $netAsk) -or (Get-NetState) -eq 'off') {
        Remove-Item $netAsk -ErrorAction SilentlyContinue
        Wait-For { (Get-NetState) -ne 'off' -and -not (Test-RoutesKept) } 60 | Out-Null
    }
    $log.Add([ordered]@{ step = $Name; from = $from.ToString('HH:mm:ss'); to = (Get-Date).ToString('HH:mm:ss'); result = $result; said = $said }) | Out-Null
    $results.Add("$($from.ToString('HH:mm:ss')) to $((Get-Date).ToString('HH:mm:ss')) $Name - $result. $said") | Out-Null
    Show-Results
    Close-Browser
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
# A window of these tests, beside the small one, and above the corner in which DayDesk's own windows come.
function New-Pad([string] $Name) {
    [IO.File]::WriteAllText((Join-Path $Folder "$Name.txt"), '')
    # The one from before goes first, with what is written in it.
    $sync.pads = ''
    if (-not (Wait-For { $sync.pad -eq [IntPtr]::Zero } 10)) { throw 'The last window to type in did not close.' }
    $sync.pads = "$Name - DayDesk test"
    if (-not (Wait-For { $sync.pad -ne [IntPtr]::Zero } 20)) { throw 'The window to type in did not open.' }
    $pad = [IntPtr]$sync.pad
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
function Open-Site([string] $Address, [string] $With = $browser) {
    Start-Browser $With $profileFolder $Address '--window-position=392,8', '--window-size=620,470', '--new-window'
    # The window of these tests, never one that somebody else has open.
    if (-not (Wait-For { $script:tab = Get-BrowserWindow; $null -ne $script:tab } 40)) { throw 'The browser did not open.' }
    Bring-Front $script:tab.MainWindowHandle 600 20
}
function Get-SiteTitle { if ($script:tab) { [Pc]::Title($script:tab.MainWindowHandle) } }
function Test-Internet {
    $client = New-Object Net.Sockets.TcpClient
    try { $asked = $client.BeginConnect('www.daydesk.in', 443, $null, $null); return $asked.AsyncWaitHandle.WaitOne(4000) -and $client.Connected }
    catch { return $false } finally { $client.Close() }
}

$problem = $null
try {
    [Pc]::SetThreadExecutionState([uint32]'0x80000003') | Out-Null
    $entry = Get-ItemProperty $listKey -ErrorAction SilentlyContinue
    if ($entry) { Read-Passed $entry.DisplayVersion }
    $toDo = @($minutes.Keys | Where-Object { Test-ToDo $_ })
    # That step waits until 6 minutes after Private time, and others may fill them.
    $between = ('Word on the screen', 'Blocked website', 'Blocked website in Edge', 'Warning', 'Question after a pause', 'Print', 'Key count', 'No internet' | Where-Object { $_ -in $toDo } | ForEach-Object { $minutes[$_] } | Measure-Object -Sum).Sum
    $minutes['No reminder after the end'] = [Math]::Max(1, 6 - $between)
    $long = ($toDo | ForEach-Object { $minutes[$_] } | Measure-Object -Sum).Sum + 5
    $long = if ($long -gt 90) { "$([Math]::Round($long / 60, 1)) hours" } else { "$long minutes" }
    $needsSite = [bool]($toDo -match '^(Word|Blocked|Warning|Question|No internet|Quiet)')
    $needsYes = [bool]($toDo -match '^(No internet|Program ended)')
    $number = 1
    $sync.now = @(
        "These tests use this PC's mouse and keyboard by themselves, for about $long.", ''
        if ($passed.Count) { "Only what has not passed on this PC yet: $($toDo -join ', '). To do all of them again, first delete `"DayDesk PC test results`" on the Desktop.", '' }
        'Before you press Start:'
        "$number. Save your work, and close everything private. DayDesk takes screenshots, as always."
        if ($toDo -contains 'Lock and restart') { 'At the very end the PC is locked and RESTARTS by itself.' }
        '', 'After Start:'
        if ($needsYes) { $number++; "$number. Windows asks once about `"Windows PowerShell`". Press Yes. It is for the test without internet." }
        if ($needsSite) { $number++; "$number. The website opens in a window of these tests. Sign in there yourself, as an Admin of Demo Exports, not as the person of this PC. The tests change settings of Demo Exports in that window, put them back, and sign out. Rules that begin with `"Test`" are off afterwards. They don't read or keep your password." }
        $number++; "$number. Leave the PC alone, switched on, open and plugged in. Do not lock it.", ''
        'Stop ends the tests at any time, and puts everything back.') -join "`r`n"
    $drawing.BeginInvoke() | Out-Null
    while (-not $sync.start) { Test-Stop; Start-Sleep -Milliseconds 200 }
    if ($sync.stop) { throw 'Stopped' }

    $sync.now = 'Looking at DayDesk on this PC...'
    if (-not $entry) { throw 'DayDesk is not installed on this PC.' }
    $results.Add("DayDesk $($entry.DisplayVersion), $thisPc, $((Get-Date).ToString('d MMM yyyy'))") | Out-Null
    foreach ($name in $minutes.Keys) { if ($passed[$name]) { $results.Add($passed[$name]) | Out-Null } }
    $begun = $true
    Set-AtSignIn $atSignInName 'tidy.cmd' 'Tidy'
    if (-not $browser) { throw 'This PC has neither Google Chrome nor Microsoft Edge.' }
    if ($needsYes) {
        try { Start-Process $shell -Verb RunAs -ArgumentList (Get-Call 'Net' $PID) -WindowStyle Minimized } catch { }
        $mayCut = $null -ne (Wait-For { (Get-NetState) -eq 'on' } 30)
    }
    if ($needsSite) {
        $sync.now = @(
            'WAITING FOR YOU. In the window beside this one, sign in to DayDesk as an Admin of Demo Exports.', ''
            'Then leave the PC alone: everything else goes by itself. If nobody signs in within 15 minutes, the tests go on without the website.') -join "`r`n"
        Set-Content (Join-Path $Folder 'waiting.txt') 'sign-in'
        $area = [Windows.Forms.Screen]::PrimaryScreen.WorkingArea
        # On a small screen that shows everything larger, the website is as on a phone, without what is looked for here.
        $size = [Math]::Round($area.Width / 1000, 2)
        if ($size -lt [Pc]::GetDpiForSystem() / 96) { $siteWindow += "--force-device-scale-factor=$($size.ToString([Globalization.CultureInfo]::InvariantCulture))" }
        Start-Browser $browser $siteFolder "$Site/mon-all-devices" ($siteWindow + '--window-position=0,0' + "--window-size=$($area.Width),$($area.Height)")
        try {
            if (-not (Wait-For { Get-BrowserWindow $siteFolder } 90)) { throw 'The browser did not open.' }
            # Whoever is signed in has this button on every page of Monitoring. The page for the code has it too, elsewhere.
            $isIn = Wait-For { $page = Get-Page '/mon-'; $page -and (Find-All $page 'Sign out') } 900
            if (-not $isIn) { throw 'Nobody who may see Monitoring signed in within 15 minutes.' }
            if (-not (Wait-For { $page = Get-Page '/mon-'; $page -and (Test-Demo $page) } 10)) { throw 'That was not Demo Exports, so nothing was touched there.' }
            $sync.now = 'Now: setting the website up for these tests. 1 minute.'
            Set-Website
            $hasSite = $true
            $setAt = Get-Date
        }
        catch {
            if ("$_" -eq 'Stopped') { throw }
            Save-Picture 'website'
            $siteProblem = "$_"
            $results.Add("The website was not used: $_") | Out-Null
            Show-Results
            if (Test-Path $siteFile) { Restore-Website | Out-Null }
            if (-not (Test-Path $siteFile)) { Close-Website }
        }
        # The other tests work beside it.
        $window = Get-BrowserWindow $siteFolder
        if ($window) { [Pc]::ShowWindow($window.MainWindowHandle, 6) | Out-Null }
    }
    if (-not (Wait-For { Test-Sign } 100)) { throw 'There is no DayDesk sign near the clock. Is this person in Interactive mode, and is the notice confirmed?' }
    # When its name can't be read, the steps with Private time say so themselves, and the others don't need it.
    $isPrivate = try { Test-Private } catch { if ("$_" -eq 'Stopped') { throw }; $results.Add("Looking for Private time: $_") | Out-Null; $false }
    if ($isPrivate) { throw 'Private time is on. End it first, and open the tests again.' }
    Close-Talk

    Step 'Reminder in Private time' 'Private time and its reminder. About 12 minutes, most of it waiting.' {
        $window = Open-Private
        Set-Content $privateFile 'begun by the tests'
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
    # DayDesk hears of the rules within a minute.
    if ($hasSite) { while (((Get-Date) - $setAt).TotalSeconds -lt 90) { Rest 1 } }

    Step 'Word on the screen' 'a word that a rule looks for. 2 minutes.' {
        # Nothing on this PC tells whether that rule is on.
        if (-not $hasSite) { throw "Not done, because the website could not be used: $siteProblem" }
        $pad = New-Pad 'word'
        Write-Keys $pad ('day' + 'desk' + 'test ')
        Save-Picture 'word'
        Rest 90
        'WEBSITE: Written. The website must have one alert of the rule for that word, with a screenshot.'
    }
    Step 'Blocked website' 'a website that the company blocks. 1 minute.' {
        Open-Site 'https://example.com/'
        $took = Wait-For { (Get-SiteTitle) -like 'Site blocked*' } 60
        Save-Picture 'blocked'
        if (-not $took) { throw "The site stayed open: $(Get-SiteTitle). Is the rule Test Block on?" }
        "DayDesk's page came after $took seconds."
    }
    Step 'Blocked website in Edge' 'the same in Microsoft Edge. 1 minute.' {
        if (-not $edge) { throw 'Not done, because Microsoft Edge is not on this PC.' }
        Open-Site 'https://example.com/' $edge
        $took = Wait-For { (Get-SiteTitle) -like 'Site blocked*' } 60
        Save-Picture 'blocked-edge'
        if (-not $took) { throw "The site stayed open: $(Get-SiteTitle)." }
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
        if ((Get-Service Spooler).Status -ne 'Running') { throw 'Windows'' print service does not run on this PC, so nothing can be printed.' }
        $own = @([Printers]::All() | Where-Object {
                # Shared, in the network, off, a fax; and paused, broken, being deleted or off.
                -not ($_.Attributes -band 0x4418) -and -not ($_.Status -band 0x87) -and
                ($_.Name -in $windows -or ($_.Port -match '^(USB|DOT4|LPT|COM)\d' -and $_.Driver -notmatch 'fax')) })
        $usual = (New-Object System.Drawing.Printing.PrinterSettings).PrinterName
        $use = $own | Sort-Object { if ($_.Name -in $windows) { $windows.IndexOf($_.Name) } elseif ($_.Name -eq $usual) { 2 } else { 3 } } | Select-Object -First 1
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
        # The Notepad of Windows 11 is another program, and doesn't print by such a call.
        $byNotepad = $toPdf -and -not $isEleven
        if ($byNotepad) {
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
            $queue = (@([Printers]::Jobs($printer) | ForEach-Object { "$($_.Status) $($_.Size)" }) -join ', ')
            throw "Nothing was printed into the file in 2 minutes. $(if (Test-Path $pdf) { "The file has $((Get-Item $pdf).Length) bytes" } else { 'There is no file' }). In the printer's list: $(if ($queue) { $queue } else { 'nothing' })."
        }
        # Small pages right after each other, as at a counter: a printer is done with one before anybody looks.
        foreach ($number in 1..8) {
            Print-Page "DayDesk small print $number" (Join-Path $Folder "small-$number.$kind")
        }
        if (-not (Wait-For { @(Get-ChildItem $Folder -Filter "small-*.$kind" | Where-Object Length -gt $least).Count -eq 8 } 60)) { throw 'The 8 small pages were not all printed.' }
        Rest 10
        "WEBSITE: Printed `"DayDesk print test`" $(if ($byNotepad) { 'from Notepad to PDF' } elseif ($toPdf) { 'to PDF' } else { 'into a file, with another printer of this PC, because it has none for PDF' }) (after $took seconds), and `"DayDesk small print`" 1 to 8. The website must have all 9, each with 1 page and its picture."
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
        if ($there -ne 1000) { throw "Only $there letters are in the window." }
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
        $titles = New-Object Collections.ArrayList
        while ((Get-NetState) -eq 'off') {
            if (((Get-Date) - $off).TotalSeconds -gt $long + 30) { throw 'The internet did not come back by itself. Restart the PC: then it is back.' }
            Write-Keys $pad 'work without internet '
            Rest $random.Next(8, 25)
            if ($null -eq $blocked -and ((Get-Date) - $off).TotalSeconds -gt $siteAfter) {
                Open-Site 'https://example.com/'
                $blocked = $null -ne (Wait-For {
                    $title = Get-SiteTitle
                    if ($title -notin $titles) { $titles.Add($title) | Out-Null }
                    $title -like 'Site blocked*'
                } 60)
                Save-Picture 'blocked-offline'
                Close-Browser
                Bring-Front $pad 600 20
            }
        }
        $on = Get-Date
        if (-not (Wait-For { Test-Internet } 90)) { throw 'The internet did not come back by itself. Restart the PC.' }
        if (($on - $off).TotalSeconds -lt $long - [Math]::Min(30, $long / 10)) { throw "The internet was back after $([int]($on - $off).TotalSeconds) seconds already, so this wasn't tested." }
        if (-not $blocked) { throw "The blocked website did not get DayDesk's page without internet. Chrome showed: $($titles -join ', then ')." }
        "WEBSITE: Off from $($off.ToString('HH:mm:ss')) to $($on.ToString('HH:mm:ss')), and back by itself. The blocked website had its page without internet too. The work of that time must be on the website a few minutes later."
    }
    Step 'No reminder after the end' 'looking whether a reminder still comes.' {
        if (-not $endedAt) { throw 'Not done, because Private time was not ended by its reminder.' }
        while (((Get-Date) - $endedAt).TotalSeconds -lt 345) { Rest 1 }
        Test-Stop
        if ($lateReminder) { throw "A reminder came at $($lateReminder.ToString('HH:mm:ss'))." }
        "None came in the $([int]((Get-Date) - $endedAt).TotalMinutes) minutes after the end."
    }

    Step 'Program ended' 'DayDesk is ended once, as in Task Manager, and must come back by itself. 4 minutes.' {
        if (-not $mayCut) { throw 'Not done, because Windows was not asked, or nobody pressed Yes.' }
        # A minute is kept when it is over. The one that still runs would be lost, and with it the last work without internet.
        Rest (70 - (Get-Date).Second)
        $before = (Get-Program).ProcessId
        $cutAt = Get-Date
        Set-Content $netAsk 'program'
        $back = Wait-For { $now = (Get-Program).ProcessId; $now -and $now -ne $before } 90
        if (-not $back) { throw $(if ((Get-Program).ProcessId -eq $before) { 'DayDesk was not ended.' } else { 'DayDesk did not come back in 90 seconds.' }) }
        $sign = Wait-For { Test-Sign } 90
        if (-not $sign) { throw 'The DayDesk sign did not come back.' }
        # What it was told is sent, and then work goes on being recorded.
        Write-Keys (New-Pad 'ended') 'work goes on after that '
        Rest 60
        "WEBSITE: Ended at $($cutAt.ToString('HH:mm:ss')), and back after $back seconds. The website must have one alert for it, and work before and after."
    }
    if ($needsYes) { Set-Content $netAsk 'end' }

    Step 'Quiet mode' 'Quiet mode: the same things, and nothing may show. 9 minutes.' {
        if (-not $hasSite) { throw "Not done, because the website could not be used: $siteProblem" }
        $person = (Read-Keep).person
        Set-Mode $person 'B' | Out-Null
        [Pc]::ShowWindow((Get-BrowserWindow $siteFolder).MainWindowHandle, 6) | Out-Null
        $gone = Wait-For { -not (Test-Sign) } 180
        if (-not $gone) { throw 'The DayDesk sign was still there 3 minutes after Quiet mode was switched on.' }
        Rest 10
        $names = 'DayDesk', $heads, 'Welcome back', 'Private time', 'Alert on your account'
        $seen = { $names | Where-Object { Get-Window $_ } }
        if (& $seen) { throw "A window of DayDesk is there: $(& $seen)" }
        Open-Site 'https://example.com/'
        # DayDesk empties the tab and says nothing.
        $left = Wait-For { (Get-SiteTitle) -like 'about:blank*' } 60
        Rest 5
        $title = Get-SiteTitle
        Save-Picture 'quiet-site'
        if ($title -match 'blocked') { throw 'The page that names DayDesk came.' }
        if (-not $left -or $title -notlike 'about:blank*') { throw "The blocked website stayed open: $title" }
        Close-Browser
        Open-Site 'https://www.youtube.com/'
        if (Wait-For $seen 110) { throw 'A warning came.' }
        Close-Browser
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
        $listed = Get-ItemProperty $listKey
        if ($listed.DisplayName -ne 'DayDesk Device Manager' -or $listed.PSObject.Properties['SystemComponent']) { throw 'Windows does not list DayDesk Device Manager.' }
        if ((Get-Service DayDeskDeviceManager).Status -ne 'Running') { throw 'The program does not run.' }
        $question = if ($pauseNeeded) { 'no question after a pause' } else { '(the question after a pause was not tested, because it did not come before either)' }
        # And back again, as someone would who had chosen the wrong person.
        Set-Mode $person 'I' | Out-Null
        [Pc]::ShowWindow((Get-BrowserWindow $siteFolder).MainWindowHandle, 6) | Out-Null
        $back = Wait-For { Test-Sign } 180
        if (-not $back) { throw 'The sign did not come back in 3 minutes after Quiet mode was switched off.' }
        "The sign went $gone seconds after it was chosen on the website, and came back $back seconds after the end. No page, no warning and $question. The site was closed, and DayDesk Device Manager was still in Windows' list."
    }
    if ($hasSite) {
        $sync.now = 'Now: putting the settings on the website back. 1 minute.'
        $isBack = Restore-Website
        if ($isBack) { $results.Add('The settings on the website are put back, and nobody is signed in there any more.') | Out-Null; Show-Results; Close-Website }
    }

    Step 'Steady mouse' 'the mouse moves every 30 seconds and nobody types, as with a gadget that pretends to work. 33 minutes.' {
        $script:still = $true
        # A key ends what DayDesk looks for, so nothing is typed from here on.
        New-Pad 'steady' | Out-Null
        $from = Get-Date
        $watch = [Diagnostics.Stopwatch]::StartNew()
        foreach ($time in 1..$(if ($Trial) { 4 } else { 64 })) {
            while ($watch.Elapsed.TotalSeconds -lt $time * 30) { Test-Stop; Start-Sleep -Milliseconds ([Math]::Max(1, [Math]::Min(100, $time * 30000 - $watch.ElapsedMilliseconds))) }
            [Pc]::Nudge($(if ($time % 2) { 4 } else { -4 }), 0)
        }
        "WEBSITE: From $($from.ToString('HH:mm')) to $((Get-Date).ToString('HH:mm')) the mouse moved every 30 seconds. The website must have one flag for input that is too regular, with a gap of 30 seconds, and none for the key count before."
    }
    Step 'Long work' "work as on a normal day, for $(if ($Trial) { 'a moment' } else { '6 hours' }). DayDesk must run through, and stay small." {
        $from = Get-Date
        $until = $from.AddMinutes($(if ($Trial) { 3 } else { 360 }))
        $pages = 'https://en.wikipedia.org/wiki/Bill_of_lading', 'https://en.wikipedia.org/wiki/Packing_list', 'https://en.wikipedia.org/wiki/Incoterms', 'https://en.wikipedia.org/wiki/Freight_transport'
        $lines = 'the shipment leaves the port on monday ', 'please send the packing list again ', 'the invoice is ready and the buyer has it ', 'two boxes are missing in the warehouse '
        $first = Get-Program
        $looks = New-Object Collections.ArrayList
        ($misses, $inARow, $cut) = 0, 0, ''
        $lastRound = $from
        while (-not $cut -and ((Get-Date) -lt $until -or $looks.Count -lt 2)) {
            # A window of Windows that comes in front, or a browser that is slow for once, is no fault of DayDesk's.
            try {
                $pad = New-Pad 'long'
                foreach ($line in 1..$random.Next(2, 6)) { Write-Keys $pad $lines[$random.Next($lines.Count)]; Rest $random.Next(5, 40) }
                if ($random.Next(3) -eq 0) { Open-Site $pages[$random.Next($pages.Count)]; Rest $random.Next(20, 90); Close-Browser }
                Close-Talk
                $looks.Add((Get-Program)) | Out-Null
                $inARow = 0
            }
            catch {
                if ("$_" -eq 'Stopped') { throw }
                $misses++; $inARow++
                Close-Browser
                if (Test-Locked) { $cut = "The PC was locked at $((Get-Date).ToString('HH:mm')), so this was not the whole test." }
                elseif ($inARow -ge 10) { $cut = "The work could not go on after $((Get-Date).ToString('HH:mm')): $_" }
                else { Rest 30 }
            }
            # A round takes 7 minutes at most.
            if (((Get-Date) - $lastRound).TotalMinutes -gt 20) { $cut = "The PC slept from about $($lastRound.ToString('HH:mm')) to $((Get-Date).ToString('HH:mm')), so this was not the whole test." }
            $lastRound = Get-Date
        }
        if (-not $looks.Count) { throw $cut }
        $last = $looks[$looks.Count - 1]
        $hours = [Math]::Max(0.01, ($last.At - $first.At).TotalHours)
        # Of the whole processor, as Task Manager shows it.
        $share = [Math]::Round(100 * ($last.Seconds - $first.Seconds) / ($hours * 3600 * [Environment]::ProcessorCount), 1)
        $most = ($looks | Measure-Object Memory -Maximum).Maximum
        $numbers = "It used $share% of the processor. Memory: $($first.Memory) MB at the start, $($last.Memory) MB at the end, $most MB at most.$(if ($misses) { " Something else got in the way $misses times, and the work went on." })"
        $new = @($looks | ForEach-Object { $_.Started } | Sort-Object -Unique).Count - 1
        $errors = @(Get-WinEvent -FilterHashtable @{ LogName = 'Application'; Level = 1, 2; StartTime = $from } -ErrorAction SilentlyContinue | Where-Object { $_.Message -match 'DayDesk' -or $_.ProviderName -match 'DayDesk' })
        if ($new -gt 0 -or $looks.Started -ne $first.Started) { throw "DayDesk started anew $([Math]::Max(1, $new)) times. $numbers" }
        if ($errors) { throw "Windows wrote down $($errors.Count) errors of DayDesk, the first at $($errors[-1].TimeCreated.ToString('HH:mm')). $numbers" }
        if ($last.Memory -gt 2 * $first.Memory + 200) { throw "DayDesk's memory grew. $numbers" }
        if ($cut) { throw "$cut Until then DayDesk ran through without an error. $numbers" }
        "WEBSITE: Work from $($from.ToString('HH:mm')) to $((Get-Date).ToString('HH:mm')), and DayDesk ran through without an error. $numbers The website must have this time without a gap."
    }
    # The last one goes on after everything is put back, below.
    $restarts = Test-ToDo 'Lock and restart'
}
catch { $problem = "$_" }
finally {
    $left = @(Clear-Up)
    if ($problem) { $results.Add($(if ($problem -eq 'Stopped') { 'Stopped by hand.' } else { "Ended early: $problem" })) | Out-Null }
    foreach ($one in $left) { $results.Add($one) | Out-Null }
    # Closed before anything was done, the results of the last run stay as they are.
    if ($begun -or -not (Test-Path $onDesktop)) { $results | Out-File $onDesktop -Encoding utf8 }
    if ($restarts -and -not $problem -and -not $left) {
        # Written first: after the restart nobody else knows what was before it.
        $after = [ordered]@{ boot = (Get-Boot).ToString('o'); from = (Get-Date).ToString('o'); version = $entry.DisplayVersion; locked = $false }
        $after | ConvertTo-Json | Set-Content $afterFile
        Set-AtSignIn $afterName 'after.cmd' 'After'
    }
    ConvertTo-Json @($log) | Out-File (Join-Path $Folder 'steps.json') -Encoding utf8
    Set-Content $cleanFile ($left -join ' ')
    Show-Results
    $sync.now = "DayDesk PC tests finished. $(if ($left) { $left -join ' ' } else { 'What they changed on this PC is put back.' })" + ' These lines are also on the Desktop, in "DayDesk PC test results".'
    if (Test-Path $afterFile) {
        # Nobody's PIN is asked for or kept. Windows itself may open the last person's session again behind the lock.
        $finished = $sync.now
        $sync.now = 'Now: the PC is locked for 4 minutes, and then it RESTARTS. When you are back, sign in as always: the last line is then on the Desktop.'
        # Asked for before the lock, because Windows takes it from nobody while the PC is locked. Without force: a program
        # with unsaved work holds it back, and nothing is lost.
        $answer = [Pc]::AskRestart(240, 'The last of the tests for DayDesk restarts this PC.')
        $asked = [Diagnostics.Stopwatch]::StartNew()
        if ($Trial) {
            # GitHub's machine would be gone.
            $after.answer = $answer
            $after.calledOff = [Pc]::CallRestartOff()
            $after | ConvertTo-Json | Set-Content $afterFile
            $sync.now = $finished
        }
        else {
            $why = if ($answer) { "Windows did not take the restart: $(([ComponentModel.Win32Exception]$answer).Message)" }
            if (-not $why) {
                [Pc]::LockWorkStation() | Out-Null
                while (-not $after.locked -and $asked.Elapsed.TotalSeconds -lt 20) { Start-Sleep -Milliseconds 500; $after.locked = Test-Locked }
                $after | ConvertTo-Json | Set-Content $afterFile
                while ($asked.Elapsed.TotalSeconds -lt 230 -and -not $sync.stop -and (Test-Runs $Main)) { Start-Sleep -Milliseconds 300 }
                if ($asked.Elapsed.TotalSeconds -lt 230) { [Pc]::CallRestartOff() | Out-Null; $why = 'Stopped before the restart.' }
            }
            if ($why) {
                Remove-Item $afterFile
                Remove-ItemProperty $atSignIn -Name $afterName -ErrorAction SilentlyContinue
                $results.Add("$((Get-Date).ToString('HH:mm:ss')) to $((Get-Date).ToString('HH:mm:ss')) Lock and restart - NOT passed. $why") | Out-Null
                Show-Results
                $sync.now = "$finished The PC was not restarted."
            }
            else { Start-Sleep -Seconds 180; $sync.now = 'Windows has not restarted. A program with unsaved work may hold it back. Restart the PC by hand, and sign in: the last line comes then.' }
        }
    }
    $sync.done = $true
    # The window stays, so that a screenshot of DayDesk has it too.
    # Without the black window it goes too, unless something is left that someone must read.
    while (-not $sync.closed -and ($left -or (Test-Runs $Main))) { Start-Sleep -Milliseconds 300 }
    [Pc]::SetThreadExecutionState([uint32]'0x80000000') | Out-Null
    # When the black window was closed, nobody else is there to take this folder away.
    if (-not $Trial -and -not (Test-Runs $Main) -and -not $left -and -not (Test-Path $afterFile)) { Get-ChildItem $Folder | Remove-Item -Recurse -Force -ErrorAction SilentlyContinue }
    # The small window has a thread of its own, which would hold this program open.
    [Environment]::Exit(0)
}
