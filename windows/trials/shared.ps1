# What the trials on a throwaway Windows machine have in common. Dot-source it.
$service = 'DayDeskDeviceManager'
$listKey = "HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\$service"
$programFolder = "$env:ProgramFiles\DayDesk"
$dataFolder = "$env:ProgramData\DayDesk"
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes, WindowsBase, System.Windows.Forms, System.Drawing

# Keys and clicks as Windows gets them from a keyboard and a mouse. SendKeys goes another way, on which nobody can count.
Add-Type @'
using System; using System.Runtime.InteropServices; using System.Threading;
public static class Hands {
    [StructLayout(LayoutKind.Sequential)] struct Input { public int Kind; public Body B; }
    [StructLayout(LayoutKind.Explicit)] struct Body { [FieldOffset(0)] public Mouse M; [FieldOffset(0)] public Key K; }
    [StructLayout(LayoutKind.Sequential)] struct Mouse { public int X, Y; public uint Data, Flags, Time; public IntPtr Extra; }
    [StructLayout(LayoutKind.Sequential)] struct Key { public ushort Code, Place; public uint Flags, Time; public IntPtr Extra; }
    [DllImport("user32.dll")] static extern uint SendInput(uint count, Input[] what, int size);
    [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
    [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr window);
    [DllImport("user32.dll")] public static extern bool LockWorkStation();
    [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr window, out int process);
    public static int InFront() { int process; GetWindowThreadProcessId(GetForegroundWindow(), out process); return process; }
    [StructLayout(LayoutKind.Sequential)] struct Point { public int X, Y; }
    [DllImport("user32.dll")] static extern IntPtr WindowFromPoint(Point at);
    // Whose window is there, on top of all others.
    public static int At(int x, int y) { int process; GetWindowThreadProcessId(WindowFromPoint(new Point { X = x, Y = y }), out process); return process; }
    static void Send(Input one) { SendInput(1, new[] { one }, Marshal.SizeOf(typeof(Input))); }
    static void Press(ushort key, bool up) { Send(new Input { Kind = 1, B = new Body { K = new Key { Code = key, Flags = up ? 2u : 0u } } }); }
    // Each letter in turn. "held" says how often Windows repeats it before it goes up.
    public static void Type(int presses, int held) {
        for (int i = 0; i < presses; i++) { ushort key = (ushort)(0x41 + i % 26); for (int r = 0; r <= held; r++) Press(key, false); Press(key, true); Thread.Sleep(5); }
    }
    public static void Shift() { Press(0x10, false); Press(0x10, true); }
    public static void Click(int times) {
        for (int i = 0; i < times; i++) { Send(new Input { B = new Body { M = new Mouse { Flags = 2 } } }); Send(new Input { B = new Body { M = new Mouse { Flags = 4 } } }); Thread.Sleep(20); }
    }
    public static void Move() { Send(new Input { B = new Body { M = new Mouse { X = 3, Y = 3, Flags = 1 } } }); }
}
'@

function Wait-For([scriptblock] $Test, [int] $Seconds) {
    $watch = [Diagnostics.Stopwatch]::StartNew()
    while ($watch.Elapsed.TotalSeconds -lt $Seconds) {
        if (& $Test) { return [math]::Round($watch.Elapsed.TotalSeconds, 1) }
        Start-Sleep -Milliseconds 250
    }
    return $null
}
# Clicks beside everything, at the right edge of the screen. The Start menu closes by that: Windows 11 opens it at the first sign-in.
function Close-Start {
    $screen = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
    [Hands]::SetCursorPos($screen.Right - 12, $screen.Height / 2) | Out-Null
    [Hands]::Click(1)
    Start-Sleep -Seconds 1
}
# Opens a program and clicks into it, as a person does. Windows lets no program take the front by itself.
function Open-Program([string] $File) {
    (New-Object -ComObject Shell.Application).MinimizeAll()
    Start-Sleep -Seconds 1
    Start-Process $File
    $name = [IO.Path]::GetFileNameWithoutExtension($File)
    $came = Wait-For {
        $one = Get-Process $name -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowHandle -ne 0 -and $_.SessionId -eq (Get-Process -Id $PID).SessionId } | Select-Object -First 1
        if (-not $one) { return $false }
        if ([Hands]::InFront() -eq $one.Id) { return $true }
        $place = [System.Windows.Automation.AutomationElement]::FromHandle($one.MainWindowHandle).Current.BoundingRectangle
        $x, $y = [int]($place.Left + $place.Width / 2), [int]($place.Top + $place.Height / 2)
        # What lies over it would get the click: once that was the sign of another program in the Start menu.
        if ([Hands]::At($x, $y) -ne $one.Id) { Close-Start; return $false }
        [Hands]::SetCursorPos($x, $y) | Out-Null
        [Hands]::Click(1)
        Start-Sleep -Seconds 1
        return $false
    } 40
    if ($null -eq $came) { throw "$File did not come to the front." }
}
# Every message that the stand-in server took, oldest first.
function Get-Messages([string] $Address) {
    if (-not (Test-Path $log)) { return @() }
    return @(Get-Content $log -Encoding UTF8 | ConvertFrom-Json | Where-Object { $_.allowed -and $_.path -eq "/api/device/$Address" })
}
function Start-StandIn([string] $Program, [string] $Answers, [switch] $KeepLog) {
    if (-not $KeepLog) { Remove-Item $log -ErrorAction SilentlyContinue }
    $script:server = Start-Process $Program -ArgumentList '5080', "`"$log`"", '0', "`"$Answers`"" -PassThru -WindowStyle Hidden
    if ($null -eq (Wait-For { try { $c = New-Object Net.Sockets.TcpClient('localhost', 5080); $c.Dispose(); $true } catch { $false } } 20)) {
        throw 'The stand-in server did not start.'
    }
}
function Get-Helper { Get-CimInstance Win32_Process -Filter "Name='DayDeskDeviceManager.exe'" | Where-Object { $_.CommandLine -match ' helper ' } }
function Get-Window([string] $Title) {
    $named = New-Object System.Windows.Automation.PropertyCondition([System.Windows.Automation.AutomationElement]::NameProperty, $Title)
    [System.Windows.Automation.AutomationElement]::RootElement.FindFirst('Children', $named)
}
# While another window is just closing, Windows sometimes leaves some out when it lists them. One look isn't enough.
function Get-OpenWindow([string] $Title) {
    if ($null -eq (Wait-For { $script:open = Get-Window $Title; $open } 10)) { Save-Screen 'no-window.png'; throw "There is no window '$Title'." }
    return $open
}
# One that is left out of the list at this moment has no texts yet. Whoever waits for them looks again.
function Get-WindowTexts($Window) {
    if ($null -eq $Window) { return @() }
    @($Window.FindAll('Descendants', [System.Windows.Automation.Condition]::TrueCondition) | ForEach-Object { $_.Current.Name })
}
function Press-Button($Window, [string] $Name) {
    $named = New-Object System.Windows.Automation.PropertyCondition([System.Windows.Automation.AutomationElement]::NameProperty, $Name)
    $button = $Window.FindFirst('Descendants', $named)
    Wait-For { $button.Current.IsEnabled } 10 | Out-Null
    $button.GetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern).Invoke()
}
function Save-Screen([string] $Name) {
    $bounds = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
    $picture = New-Object Drawing.Bitmap $bounds.Width, $bounds.Height
    $canvas = [Drawing.Graphics]::FromImage($picture)
    $canvas.CopyFromScreen(0, 0, 0, 0, $picture.Size)
    $picture.Save((Join-Path $OutFolder $Name))
    $canvas.Dispose(); $picture.Dispose()
}
# The signs in the taskbar.
Add-Type @'
using System; using System.Runtime.InteropServices; using System.Threading;
public static class Mouse {
    [DllImport("user32.dll")] static extern bool SetCursorPos(int x, int y);
    [DllImport("user32.dll")] static extern void mouse_event(uint what, int x, int y, int data, IntPtr extra);
    public static void ClickAt(double x, double y) { SetCursorPos((int)x, (int)y); Thread.Sleep(200); mouse_event(2, 0, 0, 0, IntPtr.Zero); Thread.Sleep(50); mouse_event(4, 0, 0, 0, IntPtr.Zero); }
}
'@
function Click-On($Thing) { $box = $Thing.Current.BoundingRectangle; [Mouse]::ClickAt($box.X + $box.Width / 2, $box.Y + $box.Height / 2) }
# The button of an open window in the taskbar is named by its program too, and is no sign.
# Neither are the words that Windows 11 shows under the mouse, which come before what they are about.
function Find-Named($In, [string] $Start) {
    $In.FindAll('Descendants', [System.Windows.Automation.Condition]::TrueCondition) |
        Where-Object { $_.Current.Name -like "$Start*" -and $_.Current.Name -notlike '*running window*' -and $_.Current.ControlType -notin [System.Windows.Automation.ControlType]::ToolTip, [System.Windows.Automation.ControlType]::Text } | Select-Object -First 1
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
# The stand-in server approves, as someone at the company does on the site. Then the program removes itself.
function Remove-Program {
    if (Test-Path $listKey) { Invoke-RestMethod 'http://localhost:5080/stand-in/approve' -Method Post -Body '' | Out-Null }
    Wait-For { -not (Test-Path $listKey) -and -not (Test-Path $programFolder) } 120 | Out-Null
    Wait-For {
        Get-ChildItem $env:ProgramFiles -Filter 'DayDesk-uninstall-*' -Directory | Remove-Item -Recurse -Force -ErrorAction SilentlyContinue
        @(Get-ChildItem $env:ProgramFiles -Filter 'DayDesk-uninstall-*' -Directory).Count -eq 0
    } 30 | Out-Null
    return @(
        if (Get-Service $service -ErrorAction SilentlyContinue) { 'service' }
        if (Test-Path $listKey) { 'installed-programs entry' }
        if (Test-Path $programFolder) { $programFolder }
        if (Test-Path $dataFolder) { $dataFolder }
        if (Get-NetFirewallRule -DisplayName 'DayDesk Device Manager' -ErrorAction SilentlyContinue) { 'firewall rule' }
        Get-Process DayDeskDeviceManager -ErrorAction SilentlyContinue | ForEach-Object { "process $($_.Id)" }
    )
}
# What the stand-in server answers to a check-in, and what it was sent.
function Set-Answer([int] $Version, [bool] $Record, $Screenshots = $null, $Commands = @(), [switch] $Interactive, $Rules = $null, [int] $IdleAfter = 5, [string] $OnlyAccount, $Judge = $null) {
    $settings = @{ version = $Version; record = $Record }
    if ($Record) {
        $settings += @{
            idleAfterMinutes = $IdleAfter; company = $company; noticeVersion = 1; wholePcSignals = $true; accounts = @()
            clipboard = [bool]$Interactive; privateMinutes = 60
            otherAccounts = @{ record = $true; mode = if ($Interactive) { 'interactive' } else { 'background' }; privateTime = [bool]$Interactive; screenshots = $Screenshots }
        }
        if ($Rules) { $settings.otherAccounts.rules = @($Rules) }
        # A company's computer on which the one account with this fingerprint is monitored, and the others are private.
        if ($OnlyAccount) {
            $settings.owner = 'company'
            $settings.wholePcSignals = $false
            $settings.accounts = @($settings.otherAccounts + @{ name = 'work'; fingerprint = $OnlyAccount })
            $settings.otherAccounts = @{ record = $false }
        }
    }
    $all = @{ settings = $settings; commands = @($Commands) }
    # What the productivity profile there says: a version, and an answer for each app and site that is held back.
    if ($Judge) { $all.judge = $Judge }
    $all | ConvertTo-Json -Depth 8 | Out-File $answers -Encoding ascii
}
# Without the questions that Firefox asks the first time.
function New-FirefoxProfile {
    $fresh = Join-Path $env:TEMP 'three'
    New-Item -ItemType Directory -Force $fresh | Out-Null
    Set-Content (Join-Path $fresh 'user.js') @(
        'termsofuse.bypassNotification', 'browser.shell.didSkipDefaultBrowserCheckOnFirstRun' | ForEach-Object { "user_pref(`"$_`", true);" }
        'browser.preonboarding.enabled', 'browser.aboutwelcome.enabled', 'browser.shell.checkDefaultBrowser', 'datareporting.policy.dataSubmissionEnabled' |
            ForEach-Object { "user_pref(`"$_`", false);" })
    return $fresh
}
# PowerShell hands one thing back as itself, not as a list of one, so wrap each call in @( ) before counting.
function Get-Uploads([string] $Part) { @(Get-Messages 'upload-batch' | ForEach-Object { $_.body.$Part } | Where-Object { $_ }) }

# The parts are sent every few minutes. An update makes the program finish the one that it is at.
function Send-Now {
    $before = @(Get-Messages 'upload-batch' | Where-Object { $_.body.minutes -or $_.body.apps }).Count
    Start-Process $Setup -ArgumentList '--quiet', '--server', 'http://localhost:5080' -Wait
    Wait-For { @(Get-Messages 'upload-batch' | Where-Object { $_.body.minutes -or $_.body.apps }).Count -gt $before } 60 | Out-Null
}

# Each check is a name and whether it held. The verdict is written also when the trial stopped early.
$checks = [ordered]@{}
$facts = [ordered]@{}
function Write-Verdict {
    $failed = @($checks.Keys | Where-Object { $checks[$_] -ne $true })
    [ordered]@{ checks = $checks; facts = $facts; failed = $failed; verdict = if ($failed.Count -or -not $checks.Count) { 'FAIL' } else { 'PASS' } } |
        ConvertTo-Json -Depth 6 | Out-File (Join-Path $OutFolder 'result.json') -Encoding utf8
}
