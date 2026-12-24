# LOOK: what Windows writes beside the pages of a job (.SHD), and when.
$ErrorActionPreference = 'Continue'
Add-Type -AssemblyName System.Drawing
Add-Type @'
using System; using System.IO; using System.Text; using System.Collections.Generic; using System.Diagnostics; using System.Threading;
public static class Shadow {
  public static volatile bool Over; public static List<string> Said = new List<string>(); public static Dictionary<string, byte[]> Last = new Dictionary<string, byte[]>();
  public static Stopwatch Clock = Stopwatch.StartNew();
  static byte[] Read(string p) { try { using (var f = new FileStream(p, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete)) { if (f.Length > 2000000) return new byte[1]; var b = new byte[f.Length]; int g = 0, n; while (g < b.Length && (n = f.Read(b, g, b.Length - g)) > 0) g += n; return b; } } catch (Exception e) { return Encoding.ASCII.GetBytes("?" + e.GetType().Name); } }
  public static string Of(byte[] b) { if (b.Length < 32) return "len " + b.Length + " " + (b.Length > 0 && b[0] == 63 ? Encoding.ASCII.GetString(b) : ""); return "len " + b.Length + " head " + BitConverter.ToString(b, 0, 32); }
  static bool Same(byte[] a, byte[] b) { if (a.Length != b.Length) return false; for (int i = 0; i < a.Length; i++) if (a[i] != b[i]) return false; return true; }
  public static void Start(string folder) { new Thread(() => {
    var there = new HashSet<string>();
    while (!Over) {
      var now = new HashSet<string>(Directory.GetFiles(folder));
      foreach (var p in now) { var b = Read(p); byte[] was; if (Last.TryGetValue(p, out was) && there.Contains(p) && Same(was, b)) continue; Last[p] = b; if (b.Length > 0 && b[0] != 63) Keep[Path.GetFileName(p) + "@" + Keep.Count] = b; lock (Said) Said.Add(Clock.ElapsedMilliseconds + " " + Path.GetFileName(p) + " " + Of(b)); }
      foreach (var p in there) if (!now.Contains(p)) lock (Said) Said.Add(Clock.ElapsedMilliseconds + " " + Path.GetFileName(p) + " gone");
      there = now; Thread.Sleep(1);
    } }) { Priority = ThreadPriority.Highest, IsBackground = true }.Start(); }
  public static Dictionary<string, byte[]> Keep = new Dictionary<string, byte[]>();
  public static List<string> Strings(byte[] b) { var r = new List<string>(); int i = 0; while (i + 1 < b.Length) { int j = i; while (j + 1 < b.Length && b[j + 1] == 0 && b[j] >= 32 && b[j] < 127) j += 2; if (j - i >= 8) { r.Add("@" + i + ":" + Encoding.Unicode.GetString(b, i, j - i)); i = j; } else i += 2; } return r; }
}
'@
$folder = "$env:windir\System32\spool\PRINTERS"
Add-PrinterDriver -Name 'Generic / Text Only'
Add-PrinterPort -Name 'NUL:' -ErrorAction SilentlyContinue
Add-Printer -Name 'Look Quick' -DriverName 'Generic / Text Only' -PortName 'NUL:'
"SHADOW $([Environment]::OSVersion.Version)"
[Shadow]::Start($folder)
function Out-Page([string] $Name, [string] $To = 'Look Quick') {
    $job = New-Object System.Drawing.Printing.PrintDocument
    $job.PrintController = New-Object System.Drawing.Printing.StandardPrintController
    $job.PrinterSettings.PrinterName = $To; $job.DocumentName = $Name
    $job.add_PrintPage({ param($from, $page) $page.Graphics.DrawString('A page', (New-Object System.Drawing.Font 'Arial', 14), [System.Drawing.Brushes]::Black, 60, 60) })
    $job.Print(); $job.Dispose()
}
Out-Page 'Warm up'; Start-Sleep 3
'SHADOW --- paused printer'
Get-CimInstance Win32_Printer -Filter "Name='Look Quick'" | Invoke-CimMethod -MethodName Pause | Out-Null
Out-Page 'Paused document'; Start-Sleep 3
$job = Get-PrintJob 'Look Quick'; "SHADOW job id $($job.Id) doc $($job.DocumentName) user $($job.UserName) size $($job.Size)"
foreach ($f in Get-ChildItem $folder -Filter *.SHD) {
    $b = [Shadow]::Last[$f.FullName]
    for ($i = 0; $i -lt [Math]::Min($b.Length, 400); $i += 32) { "SHADOW dump $($f.Name) $i $([BitConverter]::ToString($b, $i, [Math]::Min(32, $b.Length - $i)))" }
    "SHADOW strings $([Shadow]::Strings($b) -join ' | ')"
}
Get-PrintJob 'Look Quick' | Remove-PrintJob
Get-CimInstance Win32_Printer -Filter "Name='Look Quick'" | Invoke-CimMethod -MethodName Resume | Out-Null
Start-Sleep 2
"SHADOW --- time line of the first jobs"; [Shadow]::Said | ForEach-Object { "SHADOW $_" }
[Shadow]::Said.Clear(); [Shadow]::Keep.Clear()
foreach ($busy in $false, $true) {
    $loads = if ($busy) { 1..([Environment]::ProcessorCount * 2) | ForEach-Object { Start-Process powershell.exe -ArgumentList '-NoProfile', '-Command', '$x=0; while($true){$x++}' -PassThru -WindowStyle Hidden } }
    foreach ($n in 1..40) { Out-Page "Quick $busy $n" }
    Start-Sleep 5
    if ($loads) { $loads | Stop-Process }
    $kept = @([Shadow]::Keep.GetEnumerator())
    $names = 1..40 | ForEach-Object { "Quick $busy $_" }
    $shd = @{}; foreach ($k in $kept | Where-Object Key -match 'SHD') { $t = [Text.Encoding]::Unicode.GetString($k.Value); foreach ($m in [regex]::Matches($t, "Quick $busy \d+")) { $shd[$m.Value] += @("$([BitConverter]::ToUInt32($k.Value, 12))") } }
    $spl = @{}; foreach ($k in $kept | Where-Object Key -match 'SPL') { $t = [Text.Encoding]::Unicode.GetString($k.Value); foreach ($m in [regex]::Matches($t, "Quick $busy \d+")) { $spl[$m.Value] += @("$($k.Value.Length)") } }
    "SHADOW busy=$busy SHD seen for $($shd.Count) of 40, SPL for $($spl.Count) of 40"
    foreach ($n in $names[0..14]) { "SHADOW   $n shd ids $($shd[$n] -join ',') spl $($spl[$n] -join ',')" }
    "SHADOW missing shd: $(($names | Where-Object { -not $shd[$_] }) -join ', ')"
    if (-not $busy) { [Shadow]::Said | Select-Object -First 60 | ForEach-Object { "SHADOW $_" } }
    [Shadow]::Said.Clear(); [Shadow]::Keep.Clear()
}
'SHADOW --- Microsoft Print to PDF'
$pdf = "$env:TEMP\x.pdf"; $j = New-Object System.Drawing.Printing.PrintDocument; $j.PrintController = New-Object System.Drawing.Printing.StandardPrintController
$j.PrinterSettings.PrinterName = 'Microsoft Print to PDF'; $j.PrinterSettings.PrintToFile = $true; $j.PrinterSettings.PrintFileName = $pdf; $j.DocumentName = 'Pdf page'
$j.add_PrintPage({ param($from, $page) $page.Graphics.DrawString('A page', (New-Object System.Drawing.Font 'Arial', 14), [System.Drawing.Brushes]::Black, 60, 60) }); $j.Print(); Start-Sleep 5
[Shadow]::Said | Select-Object -First 30 | ForEach-Object { "SHADOW $_" }
foreach ($k in $([Shadow]::Keep.GetEnumerator()) | Where-Object Key -match 'SHD' | Select-Object -First 2) { "SHADOW $($k.Key) $([Shadow]::Strings($k.Value) -join ' | ')" }
[Shadow]::Over = $true
