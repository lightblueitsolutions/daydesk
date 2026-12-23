Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes, System.Windows.Forms, System.Drawing
Add-Type @'
using System; using System.Text; using System.Runtime.InteropServices;
public static class W {
 [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
 [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetWindowText(IntPtr h, StringBuilder b, int n);
 [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetClassName(IntPtr h, StringBuilder b, int n);
 [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint p);
}
'@
$Auto = [System.Windows.Automation.AutomationElement]; $Scope = [System.Windows.Automation.TreeScope]
$edit = New-Object System.Windows.Automation.PropertyCondition($Auto::ControlTypeProperty, [System.Windows.Automation.ControlType]::Edit)
$page = "$env:TEMP\p.html"; Set-Content $page '<title>Shipping bill 77120</title><input id=x autofocus value=hello><p>Hi'
$srv = Start-Process python -ArgumentList '-m','http.server','8099','--directory',$env:TEMP -PassThru -WindowStyle Hidden
$c="$env:ProgramFiles\Google\Chrome\Application\chrome.exe"; $e="${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe"; $f="$env:ProgramFiles\Mozilla Firefox\firefox.exe"
$u='http://localhost:8099/p.html?bill=77120'
$n='--no-first-run','--no-default-browser-check',"--user-data-dir=$env:TEMP\prof"
foreach ($t in @(
 @('chrome',$c,($n+$u)), @('chrome-incognito',$c,($n+'--incognito'+$u)), @('edge',$e,(($n -replace 'prof','prof2')+$u)), @('edge-inprivate',$e,(($n -replace 'prof','prof2')+'--inprivate'+$u)),
 @('firefox',$f,@($u)), @('firefox-private',$f,@('-private-window',$u)), @('calc','calc.exe',@()), @('notepad','notepad.exe',@()))) {
  "===== $($t[0])"
  try { if ($t[2].Count) { Start-Process $t[1] -ArgumentList $t[2] } else { Start-Process $t[1] } } catch { "cannot start: $_"; continue }
  Start-Sleep 9
  $h=[W]::GetForegroundWindow(); $b=New-Object Text.StringBuilder 500; [void][W]::GetWindowText($h,$b,500); $k=New-Object Text.StringBuilder 200; [void][W]::GetClassName($h,$k,200); $p=0; [void][W]::GetWindowThreadProcessId($h,[ref]$p)
  $proc=Get-Process -Id $p
  "title=[$b] class=[$k] exe=[$($proc.Path)] desc=[$($proc.MainModule.FileVersionInfo.FileDescription)]"
  $w=$Auto::FromHandle($h); "root name=[$($w.Current.Name)] class=[$($w.Current.ClassName)]"
  $sw=[Diagnostics.Stopwatch]::StartNew()
  foreach ($i in $w.FindAll($Scope::Descendants,$edit)) { $v=$null; [void]$i.TryGetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern,[ref]$v)
   "edit name=[$($i.Current.Name)] id=[$($i.Current.AutomationId)] class=[$($i.Current.ClassName)] focus=$($i.Current.HasKeyboardFocus) value=[$($v.Current.Value)]" }
  "took $($sw.ElapsedMilliseconds) ms"
  foreach ($word in 'ncognito','nPrivate','rivate') { foreach ($i in $w.FindAll($Scope::Descendants,[System.Windows.Automation.Condition]::TrueCondition)) { if ($i.Current.Name -match $word -and $i.Current.Name.Length -lt 120) { "has $word : [$($i.Current.Name)] type=$($i.Current.ControlType.ProgrammaticName) class=[$($i.Current.ClassName)] id=[$($i.Current.AutomationId)]" } } }
}
