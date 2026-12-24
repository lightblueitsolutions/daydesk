# LOOK: how Windows 11's Notepad, an app of the Store, looks to another program.
$ErrorActionPreference = 'Continue'
Add-Type @'
using System; using System.Text; using System.Runtime.InteropServices;
public static class N {
  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassNameW(IntPtr w, StringBuilder s, int n);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowTextW(IntPtr w, StringBuilder s, int n);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr w, out int p);
  [DllImport("kernel32.dll", SetLastError = true)] static extern IntPtr OpenProcess(uint r, bool i, int p);
  [DllImport("kernel32.dll", SetLastError = true, CharSet = CharSet.Unicode)] static extern bool QueryFullProcessImageNameW(IntPtr h, int f, StringBuilder s, ref int n);
  public static string Path;
  public static string Now() { Path = null;
    var w = GetForegroundWindow(); int p; GetWindowThreadProcessId(w, out p); var c = new StringBuilder(300); GetClassNameW(w, c, 300); var t = new StringBuilder(300); GetWindowTextW(w, t, 300);
    var h = OpenProcess(0x1000, false, p); int e1 = Marshal.GetLastWin32Error(); var s = new StringBuilder(2000); int n = 2000; bool ok = QueryFullProcessImageNameW(h, 0, s, ref n); int e2 = Marshal.GetLastWin32Error(); if (ok) Path = s.ToString();
    return "window " + w + " pid " + p + " class " + c + " title " + t + " open " + h + " err " + e1 + " query " + ok + " err " + e2 + " path " + s; }
}
'@
Set-Content "$env:TEMP\letter.txt" 'A letter'
$n = Start-Process notepad.exe "$env:TEMP\letter.txt" -PassThru
foreach ($i in 1..8) { Start-Sleep 1; "NOTE $([N]::Now())" }
if ([N]::Path) { $v = (Get-Item $([N]::Path)).VersionInfo; "NOTE description '$($v.FileDescription)' product '$($v.ProductName)' internal '$($v.InternalName)'" }
"NOTE started $($n.Id) ended $($n.HasExited); $(Get-Process notepad -ErrorAction SilentlyContinue | ForEach-Object { "$($_.Id) $($_.Path) $($_.MainWindowTitle)" })"
(New-Object -ComObject WScript.Shell).AppActivate((Get-Process notepad | Select-Object -First 1).Id)
foreach ($i in 1..4) { Start-Sleep 1; "NOTE after AppActivate $([N]::Now())" }
foreach ($app in 'mspaint.exe', 'calc.exe') { Start-Process $app; Start-Sleep 6; "NOTE $app $([N]::Now())"; if ([N]::Path) { "NOTE description '$((Get-Item ([N]::Path)).VersionInfo.FileDescription)'" } }
