# M2 trial: DayDesk's windows on the small screen of a cheap laptop, and with everything at 100%, 125% and 150%. For a throwaway machine only.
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

Add-Type -ReferencedAssemblies WindowsBase, System.Drawing @'
using System; using System.Runtime.InteropServices;
// The size of everything on the first screen, as Windows' own Settings change it.
public static class Sizes {
    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)] struct Mode {
        [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 32)] public string Name; public short Spec, Driver, Size, Extra; public int Fields, X, Y, Turned, Fixed;
        public short Colour, Duplex, YDots, TrueType, Collate; [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 32)] public string Form;
        public short LogDots; public int Bits, Width, Height, Flags, Often, A, B, C, D, E, F, G, H;
    }
    [StructLayout(LayoutKind.Sequential)] struct Of { public int Type, Size; public uint Low; public int High; public uint Id; }
    [StructLayout(LayoutKind.Sequential)] struct Now { public Of Of; public int Least, Is, Most; }
    [StructLayout(LayoutKind.Sequential)] struct Wanted { public Of Of; public int Step; }
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern bool EnumDisplaySettingsW(string device, int which, ref Mode mode);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int ChangeDisplaySettingsW(ref Mode mode, int flags);
    [DllImport("user32.dll")] static extern int GetDisplayConfigBufferSizes(uint which, out uint paths, out uint modes);
    [DllImport("user32.dll")] static extern int QueryDisplayConfig(uint which, ref uint paths, byte[] pathList, ref uint modes, byte[] modeList, IntPtr none);
    [DllImport("user32.dll")] static extern int DisplayConfigGetDeviceInfo(ref Now now);
    [DllImport("user32.dll")] static extern int DisplayConfigSetDeviceInfo(ref Wanted wanted);
    [DllImport("user32.dll")] static extern IntPtr SetThreadDpiAwarenessContext(IntPtr how);
    [DllImport("user32.dll")] static extern uint GetDpiForWindow(IntPtr window);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern IntPtr FindWindowW(string kind, string name);
    [StructLayout(LayoutKind.Sequential)] struct Edges { public int Left, Top, Right, Bottom; }
    [DllImport("user32.dll")] static extern bool SystemParametersInfoW(int which, int none, ref Edges edges, int flags);
    [DllImport("user32.dll")] static extern int GetSystemMetrics(int which);
    public static System.Drawing.Size Whole() { return new System.Drawing.Size(GetSystemMetrics(0), GetSystemMetrics(1)); }
    // The screen without the taskbar.
    public static System.Windows.Rect Room() { var e = new Edges(); SystemParametersInfoW(48, 0, ref e, 0); return new System.Windows.Rect(e.Left, e.Top, e.Right - e.Left, e.Bottom - e.Top); }
    static Of Screen(int type, int size) {
        uint paths, modes; GetDisplayConfigBufferSizes(2, out paths, out modes);
        var pathList = new byte[paths * 72]; var modeList = new byte[modes * 64];
        QueryDisplayConfig(2, ref paths, pathList, ref modes, modeList, IntPtr.Zero);
        return new Of { Type = type, Size = size, Low = BitConverter.ToUInt32(pathList, 0), High = BitConverter.ToInt32(pathList, 4), Id = BitConverter.ToUInt32(pathList, 8) };
    }
    // This program sees real dots, also after the size was changed.
    public static void SeeDots() { SetThreadDpiAwarenessContext((IntPtr)(-4)); }
    public static bool Resolution(int width, int height) {
        var mode = new Mode(); mode.Size = (short)Marshal.SizeOf(typeof(Mode)); EnumDisplaySettingsW(null, -1, ref mode);
        mode.Width = width; mode.Height = height; mode.Fields = 0x80000 | 0x100000;
        return ChangeDisplaySettingsW(ref mode, 0) == 0;
    }
    // 0 is 100%, 1 is 125%, 2 is 150%.
    public static void Step(int step) { var w = new Wanted { Step = step }; w.Of = Screen(-4, Marshal.SizeOf(typeof(Wanted))); DisplayConfigSetDeviceInfo(ref w); }
    [StructLayout(LayoutKind.Sequential)] struct Spot { public int X, Y; }
    [DllImport("user32.dll")] static extern IntPtr WindowFromPoint(Spot at);
    [DllImport("user32.dll")] static extern IntPtr GetAncestor(IntPtr window, uint which);
    [DllImport("user32.dll")] static extern int GetWindowLongW(IntPtr window, int what);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassNameW(IntPtr window, System.Text.StringBuilder name, int most);
    // What lies over a window, in its middle or near a corner. Null when a person sees all of it.
    public static string Over(IntPtr window, System.Windows.Rect at) {
        foreach (var x in new[] { at.Left + 12, at.Left + at.Width / 2, at.Right - 12 }) foreach (var y in new[] { at.Top + 12, at.Top + at.Height / 2, at.Bottom - 12 }) {
            var there = GetAncestor(WindowFromPoint(new Spot { X = (int)x, Y = (int)y }), 2);
            if (there == window) continue;
            var name = new System.Text.StringBuilder(200); GetClassNameW(there, name, 200);
            return name + " at " + (int)x + "," + (int)y + ", always on top: " + ((GetWindowLongW(there, -20) & 8) != 0) + ", and this one: " + ((GetWindowLongW(window, -20) & 8) != 0);
        }
        return null;
    }
    public static uint Dots() { return GetDpiForWindow(FindWindowW("Shell_TrayWnd", null)); }
}
'@
# The other trials' one remembers the first size of the screen.
function Save-Screen([string] $Name) {
    $picture = New-Object Drawing.Bitmap ([Sizes]::Whole().Width), ([Sizes]::Whole().Height)
    $canvas = [Drawing.Graphics]::FromImage($picture)
    $canvas.CopyFromScreen(0, 0, 0, 0, $picture.Size)
    $picture.Save((Join-Path $OutFolder $Name))
    $canvas.Dispose(); $picture.Dispose()
}
# What is wrong with a window: a part of it out of sight, a word outside of the window, or two buttons over each other.
function Get-Faults($Window) {
    if ($null -eq $Window) { return 'it did not come' }
    $room = [Sizes]::Room()
    $outside = { param($Part, $All) $Part.Left -lt $All.Left - 1 -or $Part.Top -lt $All.Top - 1 -or $Part.Right -gt $All.Right + 1 -or $Part.Bottom -gt $All.Bottom + 1 }
    $all = $Window.Current.BoundingRectangle
    if ($over = [Sizes]::Over([IntPtr] $Window.Current.NativeWindowHandle, $all)) { "something lies over it: $over" }
    if (& $outside $all $room) { "it is at $all, and there is room at $room" }
    $parts = @($Window.FindAll('Descendants', [System.Windows.Automation.Condition]::TrueCondition) | Where-Object { $_.Current.Name -and -not $_.Current.BoundingRectangle.IsEmpty })
    $hidden = @($parts | Where-Object { & $outside $_.Current.BoundingRectangle $all })
    # A text that is longer than the screen moves with the page keys. Its buttons never do.
    if ($hidden -and -not ($hidden | Where-Object { $_.Current.ControlType -in [System.Windows.Automation.ControlType]::Button, [System.Windows.Automation.ControlType]::MenuItem })) {
        $script:moved += "$($Window.Current.Name): $($hidden.Count)"
        $Window.SetFocus()
        1..5 | ForEach-Object { [System.Windows.Forms.SendKeys]::SendWait('{PGDN}'); Start-Sleep -Milliseconds 200 }
        Save-Screen "moved-$($script:moved.Count).png"
        $hidden = @($hidden | Where-Object { & $outside $_.Current.BoundingRectangle $all })
    }
    foreach ($part in $hidden) { "'$($part.Current.Name)' is outside of it" }
    $buttons = @($parts | Where-Object { $_.Current.ControlType -in [System.Windows.Automation.ControlType]::Button, [System.Windows.Automation.ControlType]::MenuItem })
    if (-not $buttons) { 'it has no button' }
    for ($one = 0; $one -lt $buttons.Count; $one++) {
        for ($two = $one + 1; $two -lt $buttons.Count; $two++) {
            $both = [System.Windows.Rect]::Intersect($buttons[$one].Current.BoundingRectangle, $buttons[$two].Current.BoundingRectangle)
            if (-not $both.IsEmpty -and $both.Width -gt 1 -and $both.Height -gt 1) { "'$($buttons[$one].Current.Name)' and '$($buttons[$two].Current.Name)' are over each other" }
        }
    }
}

try {
    if (Get-Service $service -ErrorAction SilentlyContinue) { throw 'DayDesk is already on this machine.' }
    [Sizes]::SeeDots()
    Set-Answer -Version 1 -Record $true -Interactive
    $widths = @()
    $moved = @()
    foreach ($at in @(1366, 768, 100), @(1920, 1080, 100), @(1920, 1080, 125), @(1920, 1080, 150)) {
        ($width, $height, $percent) = $at
        $size = "$width by $height at $percent%"
        if (-not [Sizes]::Resolution($width, $height)) { throw "The screen can't be $size." }
        [Sizes]::Step(($percent - 100) / 25)
        $checks["Windows is $size"] = $null -ne (Wait-For { [Sizes]::Dots() -eq 96 * $percent / 100 } 20)
        # A new one each time: a PC whose program was removed has no key any more.
        if ($server) { Stop-Process -Id $server.Id; $server.WaitForExit() }
        Start-StandIn $StandIn $answers
        Start-Process $Setup -ArgumentList '--quiet', '--code', 'DEMO-ENROL-CODE', '--server', 'http://localhost:5080' -Wait
        Wait-For { Get-Window $title } 60 | Out-Null
        $notice = Get-OpenWindow $title
        Start-Sleep -Seconds 4
        Save-Screen "notice-$height-$percent.png"
        $widths += $notice.Current.BoundingRectangle.Width
        $facts["notice $size"] = @(Get-Faults $notice)
        $checks["the notice is whole on $size"] = -not $facts["notice $size"]
        Press-Button $notice 'I have read this'

        Wait-For { $script:sign = Get-Sign; $null -ne $sign } 60 | Out-Null
        if (-not $sign) { throw 'There is no DayDesk sign in the taskbar.' }
        # It goes when another window comes to the front, as one of the machine's own may do at this moment.
        $menu = $null
        Wait-For {
            Click-On (Get-Sign)
            $script:menu = Get-OpenWindow 'DayDesk'
            Start-Sleep -Milliseconds 500
            if (Get-Window 'DayDesk') { return $true }
            Start-Sleep -Seconds 1
            return $false
        } 20 | Out-Null
        Save-Screen "menu-$height-$percent.png"
        $facts["menu $size"] = @(Get-Faults $menu)
        $checks["the menu is whole on $size"] = -not $facts["menu $size"]
        Press-Button $menu 'Private time'
        $private = Get-OpenWindow 'Private time'
        Start-Sleep -Milliseconds 500
        # The place with the hidden signs, from which the menu was opened, fades away in its own time.
        Wait-For { -not [Sizes]::Over([IntPtr] $private.Current.NativeWindowHandle, $private.Current.BoundingRectangle) } 5 | Out-Null
        Save-Screen "private-$height-$percent.png"
        $facts["private $size"] = @(Get-Faults $private)
        $checks["the Private time window is whole on $size"] = -not $facts["private $size"]
        $left = Remove-Program
        if ($left) { throw "After $size something stayed behind: $left" }
    }
    $facts.widths = $widths
    $facts.moved = $moved
    $checks['the notice grows with everything else'] = [Math]::Abs($widths[2] / $widths[1] - 1.25) -lt 0.06 -and [Math]::Abs($widths[3] / $widths[1] - 1.5) -lt 0.06
}
catch {
    $checks["stopped early: $_ $($_.ScriptStackTrace)"] = $false
    Save-Screen 'stopped.png'
}
finally {
    $ErrorActionPreference = 'Continue'
    Copy-Item "$dataFolder\program.log" $OutFolder -ErrorAction SilentlyContinue
    if (Get-Service $service -ErrorAction SilentlyContinue) { $left = Remove-Program }
    $checks["nothing stays behind $left"] = -not $left
    if ($server) { Stop-Process -Id $server.Id -ErrorAction SilentlyContinue }
    Write-Verdict
}
