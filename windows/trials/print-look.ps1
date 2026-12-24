$ErrorActionPreference = 'Stop'
Add-Type -ReferencedAssemblies System.Drawing -TypeDefinition @'
using System; using System.Collections.Generic; using System.Diagnostics; using System.Drawing; using System.Drawing.Printing; using System.IO; using System.Linq;
using System.Runtime.InteropServices; using System.Threading;
public static class L {
  [StructLayout(LayoutKind.Sequential)] public struct Def { public IntPtr T; public IntPtr D; public uint A; }
  [DllImport("winspool.drv", CharSet=CharSet.Unicode, SetLastError=true)] static extern bool OpenPrinterW(string n, out IntPtr h, IntPtr d);
  [DllImport("winspool.drv", CharSet=CharSet.Unicode, SetLastError=true, EntryPoint="OpenPrinterW")] static extern bool OpenJob(string n, out IntPtr h, ref Def d);
  [DllImport("winspool.drv")] static extern bool ClosePrinter(IntPtr h);
  [DllImport("winspool.drv", SetLastError=true)] static extern bool ReadPrinter(IntPtr h, byte[] b, int n, out int got);
  [DllImport("winspool.drv", CharSet=CharSet.Unicode, SetLastError=true)] static extern bool EnumJobsW(IntPtr h, uint f, uint n, uint l, IntPtr b, uint s, out uint need, out uint c);
  [DllImport("winspool.drv", CharSet=CharSet.Unicode, SetLastError=true)] static extern bool GetJobW(IntPtr h, uint j, uint l, IntPtr b, uint s, out uint need);
  [DllImport("winspool.drv", SetLastError=true)] static extern bool SeekPrinter(IntPtr h, long to, out long at, uint from, bool write);
  static List<KeyValuePair<uint,uint>> Jobs(IntPtr p) {
    var r = new List<KeyValuePair<uint,uint>>(); uint need, c; EnumJobsW(p,0,99,1,IntPtr.Zero,0,out need,out c); if (need==0) return r;
    var b = Marshal.AllocHGlobal((int)need+4096); try { if (EnumJobsW(p,0,99,1,b,need+4096,out need,out c)) for (int i=0;i<c;i++) { var a=IntPtr.Add(b,i*96); r.Add(new KeyValuePair<uint,uint>((uint)Marshal.ReadInt32(a,0),(uint)Marshal.ReadInt32(a,56))); } } finally { Marshal.FreeHGlobal(b); } return r; }
  static void Print(string printer, string name, string file) { using (var d = new PrintDocument()) { d.DocumentName=name; d.PrintController=new StandardPrintController(); d.PrinterSettings.PrinterName=printer; d.PrinterSettings.PrintToFile=true; d.PrinterSettings.PrintFileName=file;
    d.PrintPage += (s,e) => e.Graphics.DrawString(name, new Font("Arial",14), Brushes.Black, 60, 60); d.Print(); } }
  static string Read(IntPtr h) { long t=0; int got; var b=new byte[65536]; while (ReadPrinter(h,b,b.Length,out got) && got>0) t+=got; return t.ToString(); }
  static string Files() { return "["+string.Join(";", new DirectoryInfo(Path.Combine(Environment.SystemDirectory,"spool\\PRINTERS")).GetFiles().Select(f=>f.Name+" "+f.Length))+"]"; }
  static string Copy() { var all=""; foreach (var f in new DirectoryInfo(Path.Combine(Environment.SystemDirectory,"spool\\PRINTERS")).GetFiles()) { try { using (var x=new FileStream(f.FullName,FileMode.Open,FileAccess.Read,FileShare.ReadWrite|FileShare.Delete)) { var m=new MemoryStream(); x.CopyTo(m); var b=m.ToArray(); all+=f.Name+" "+b.Length+" "+BitConverter.ToString(b,0,Math.Min(b.Length,f.Extension==".SHD"?48:4))+";"; } } catch (Exception e) { all+=f.Name+" "+e.GetType().Name+";"; } } return "["+all+"]"; }
  public static string Run(string printer, string how, int count, string folder) {
    var over=false; var log=new List<string>(); var held=new List<IntPtr>(); var files=new List<FileStream>();
    var th=new Thread(()=> { IntPtr p; OpenPrinterW(printer, out p, IntPtr.Zero); var known=new Dictionary<uint,IntPtr>(); var last=new Dictionary<uint,uint>(); var done=new HashSet<uint>(); var w=Stopwatch.StartNew();
      while(!over) { if (how!="nothing") { var there=Jobs(p); foreach (var j in there) { uint o; if(!last.TryGetValue(j.Key,out o)||o!=j.Value){ last[j.Key]=j.Value; lock(log) log.Add(j.Key+":"+j.Value.ToString("X")+"@"+w.ElapsedMilliseconds); }
          bool spooling=(j.Value&8)!=0;
          if (!known.ContainsKey(j.Key)) { known[j.Key]=IntPtr.Zero;
            if (how=="hold"||how.StartsWith("read")||how=="touch"||how.StartsWith("late")) { IntPtr h; var d=new Def{A=0x20020}; if (OpenJob(printer+",Job "+j.Key,out h,ref d)) { if (how=="touch") ClosePrinter(h); else known[j.Key]=h; } else lock(log) log.Add("no open "+Marshal.GetLastWin32Error()); } }
          if (known[j.Key]!=IntPtr.Zero && !done.Contains(j.Key) && !spooling) {
            if (how.StartsWith("readwait")) { done.Add(j.Key); Thread.Sleep(int.Parse(how.Substring(8))); var got=Read(known[j.Key]); ClosePrinter(known[j.Key]); lock(log) log.Add(j.Key+" read "+got+"@"+w.ElapsedMilliseconds); }
            if (how.StartsWith("readkeep")) { done.Add(j.Key); var got=Read(known[j.Key]); lock(log) log.Add(j.Key+" read "+got+"@"+w.ElapsedMilliseconds); Thread.Sleep(int.Parse(how.Substring(8))); ClosePrinter(known[j.Key]); }
            if (how=="read") { done.Add(j.Key); var got=Read(known[j.Key]); ClosePrinter(known[j.Key]); lock(log) log.Add(j.Key+" read "+got+"@"+w.ElapsedMilliseconds); }
            if (how.StartsWith("late") && (j.Value&0x1184)!=0) { done.Add(j.Key); var got="";
              if (how=="lateseek") { long at; got+="seek "+SeekPrinter(known[j.Key],0,out at,0,false)+" "+Marshal.GetLastWin32Error()+" "; got+=Read(known[j.Key]); }
              if (how=="lateopen") { IntPtr h2; var d2=new Def{A=0x20020}; if (OpenJob(printer+",Job "+j.Key,out h2,ref d2)) { got+="open "+Read(h2); ClosePrinter(h2); } else got+="no open "+Marshal.GetLastWin32Error(); }
              got+=" files "+Files(); ClosePrinter(known[j.Key]); lock(log) log.Add(j.Key+" late "+got+"@"+w.ElapsedMilliseconds); } }
          if (how=="file" && !done.Contains(j.Key) && !spooling) { done.Add(j.Key); lock(log) log.Add(j.Key+" copy "+Copy()+"@"+w.ElapsedMilliseconds); }
        } }
        Thread.Sleep(5); }
      foreach (var h in known.Values) if (h!=IntPtr.Zero && how=="hold") ClosePrinter(h); ClosePrinter(p); });
    th.Start(); Thread.Sleep(300);
    var names=Enumerable.Range(1,count).Select(n=>Path.Combine(folder,how+n+".out")).ToList();
    foreach (var f in names) { Print(printer, Path.GetFileName(f), f); Thread.Sleep(1200); }
    Thread.Sleep(9000); var before=names.Select(f=>File.Exists(f)?new FileInfo(f).Length:-1).ToList(); over=true; th.Join(); Thread.Sleep(6000);
    var sizes=names.Select(f=>File.Exists(f)?new FileInfo(f).Length:-1).ToList();
    return how+" | before the end "+string.Join(",",before)+" | "+string.Join(",",sizes)+" | "+string.Join(" ",log.Take(14)); } }
'@
$folder = (New-Item "$env:TEMP\look" -ItemType Directory -Force).FullName
Add-PrinterDriver -Name 'Generic / Text Only'
Add-Printer -Name 'Old kind' -DriverName 'Generic / Text Only' -PortName 'FILE:'
Get-ItemProperty 'HKLM:\SYSTEM\CurrentControlSet\Control\Print\Printers' | Format-List DefaultSpoolDirectory
"=== spool folder"
Get-ChildItem "$env:windir\System32\spool\PRINTERS" -Force | ForEach-Object { "$($_.Name) $($_.Length)" }
foreach ($printer in 'Microsoft Print to PDF', 'Old kind') {
    $f = (New-Item "$folder\$($printer.Length)" -ItemType Directory -Force).FullName
    "=== $printer"
    foreach ($how in 'lateseek', 'lateopen', 'file') { [L]::Run($printer, $how, 5, $f) }
}
