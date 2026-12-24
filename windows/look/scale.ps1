# LOOK: can this machine show its screen at 125%, and do clicks still land then?
param([string] $Part = 'main')
$ErrorActionPreference = 'Continue'
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
Add-Type @'
using System; using System.Runtime.InteropServices; using System.Collections.Generic;
public static class Sc {
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)] public struct Mode {
    [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 32)] public string Name; public short SpecV, DrvV, Size, Extra; public int Fields; public int X, Y, Orient, Fixed;
    public short Color, Duplex, YRes, TT, Collate; [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 32)] public string Form; public short LogPixels; public int Bits, Width, Height, Flags, Freq, a, b, c, d, e, f, g, h; }
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern bool EnumDisplaySettingsW(string d, int n, ref Mode m);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int ChangeDisplaySettingsW(ref Mode m, int flags);
  [StructLayout(LayoutKind.Sequential)] struct Head { public int Type, Size; public uint Low; public int High; public uint Id; }
  [StructLayout(LayoutKind.Sequential)] struct Get { public Head H; public int Min, Cur, Max; }
  [StructLayout(LayoutKind.Sequential)] struct Put { public Head H; public int Rel; }
  [DllImport("user32.dll")] static extern int GetDisplayConfigBufferSizes(uint f, out uint p, out uint m);
  [DllImport("user32.dll")] static extern int QueryDisplayConfig(uint f, ref uint p, byte[] paths, ref uint m, byte[] modes, IntPtr z);
  [DllImport("user32.dll")] static extern int DisplayConfigGetDeviceInfo(ref Get g);
  [DllImport("user32.dll")] static extern int DisplayConfigSetDeviceInfo(ref Put g);
  [DllImport("user32.dll")] public static extern uint GetDpiForSystem();
  [DllImport("user32.dll")] public static extern uint GetDpiForWindow(IntPtr w);
  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
  [DllImport("user32.dll")] public static extern bool SetProcessDpiAwarenessContext(IntPtr c);
  [DllImport("user32.dll")] public static extern IntPtr SetThreadDpiAwarenessContext(IntPtr c);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern IntPtr FindWindowEx(IntPtr p, IntPtr a, string c, string n);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr w);
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] static extern void mouse_event(uint what, int x, int y, uint data, IntPtr extra);
  public static void Click() { mouse_event(2, 0, 0, 0, IntPtr.Zero); mouse_event(4, 0, 0, 0, IntPtr.Zero); }
  static Mode New() { var m = new Mode(); m.Size = (short)Marshal.SizeOf(typeof(Mode)); return m; }
  public static string Modes() { var s = new SortedSet<string>(); var m = New(); for (int i = 0; EnumDisplaySettingsW(null, i, ref m); i++) s.Add(m.Width + "x" + m.Height); return string.Join(" ", s); }
  public static int Resize(int w, int h) { var m = New(); EnumDisplaySettingsW(null, -1, ref m); m.Width = w; m.Height = h; m.Fields = 0x80000 | 0x100000; return ChangeDisplaySettingsW(ref m, 0); }
  static Head Source(int type, int size) {
    uint p, m; GetDisplayConfigBufferSizes(2, out p, out m); var paths = new byte[p * 72]; var modes = new byte[m * 64]; QueryDisplayConfig(2, ref p, paths, ref m, modes, IntPtr.Zero);
    return new Head { Type = type, Size = size, Low = BitConverter.ToUInt32(paths, 0), High = BitConverter.ToInt32(paths, 4), Id = BitConverter.ToUInt32(paths, 8) }; }
  public static string Scale() { var g = new Get(); g.H = Source(-3, Marshal.SizeOf(typeof(Get))); int r = DisplayConfigGetDeviceInfo(ref g); return "result " + r + " min " + g.Min + " cur " + g.Cur + " max " + g.Max; }
  public static int SetScale(int rel) { var g = new Put(); g.H = Source(-4, Marshal.SizeOf(typeof(Put))); g.Rel = rel; return DisplayConfigSetDeviceInfo(ref g); }
}
'@
function Look([string] $As) {
    $bar = [Sc]::FindWindowEx(0, 0, 'Shell_TrayWnd', $null)
    $arrow = [System.Windows.Automation.AutomationElement]::FromHandle($bar).FindAll('Descendants', [System.Windows.Automation.Condition]::TrueCondition) | Where-Object { $_.Current.Name -match '^(Notification Chevron|Show hidden icons|Hide)$' } | Select-Object -First 1
    if (-not $arrow) { return "$As no arrow; system dpi $([Sc]::GetDpiForSystem()), bar $([Sc]::GetDpiForWindow($bar))" }
    $box = $arrow.Current.BoundingRectangle
    [Sc]::SetCursorPos([int]($box.X + $box.Width / 2), [int]($box.Y + $box.Height / 2)) | Out-Null; Start-Sleep -Milliseconds 300; [Sc]::Click(); Start-Sleep -Seconds 1
    $open = [Sc]::IsWindowVisible([Sc]::FindWindowEx(0, 0, 'NotifyIconOverflowWindow', $null))
    "$As arrow at $box; system dpi $([Sc]::GetDpiForSystem()), bar $([Sc]::GetDpiForWindow($bar)); opened $open"
    if ($open) { [Sc]::Click(); Start-Sleep -Seconds 1 }
}
if ($Part -eq 'main') {
    "SCALE $([Environment]::OSVersion.Version) modes $([Sc]::Modes())"
    "SCALE now $([Sc]::Scale())"
    foreach ($size in (1920, 1080), (1600, 900), (1280, 1024)) { $r = [Sc]::Resize($size[0], $size[1]); "SCALE resize $size gave $r"; if ($r -eq 0) { break } }
    Start-Sleep -Seconds 3
    foreach ($to in 'before', 1, 2, 0) {
        if ($to -ne 'before') { "SCALE set $to gave $([Sc]::SetScale($to))"; Start-Sleep -Seconds 5 }
        "SCALE now $([Sc]::Scale())"
        foreach ($as in 'plain', 'aware', 'each', 'thread') { powershell -NoProfile -ExecutionPolicy Bypass -File $PSCommandPath -Part $as }
    }
}
else {
    if ($Part -eq 'aware') { $did = [Sc]::SetProcessDPIAware() }
    if ($Part -eq 'each') { $did = [Sc]::SetProcessDpiAwarenessContext(-4) }
    if ($Part -eq 'thread') { $did = [Sc]::SetThreadDpiAwarenessContext(-4) }
    "SCALE   $(Look "$Part ($did)")"
}
