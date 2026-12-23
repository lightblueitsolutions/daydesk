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
foreach ($t in @(@('firefox',$f,@($u)), @('firefox-private',$f,@('-private-window',$u)))) {
  "===== $($t[0])"
  Start-Process $t[1] -ArgumentList $t[2]
  Start-Sleep 9
  $h=[W]::GetForegroundWindow(); $w=$Auto::FromHandle($h)
  for ($round=0; $round -lt 3; $round++) {
  $sw=[Diagnostics.Stopwatch]::StartNew()
  $all=$w.FindAll($Scope::Descendants,[System.Windows.Automation.Condition]::TrueCondition)
  "round $round all=$($all.Count) took $($sw.ElapsedMilliseconds) ms"
  foreach ($i in $all) { $c=$i.Current; if ($c.AutomationId -match 'urlbar' -or $c.ClassName -match 'urlbar|private' -or $c.Name -match 'address|8099') { $v=$null; [void]$i.TryGetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern,[ref]$v)
    "name=[$($c.Name)] id=[$($c.AutomationId)] class=[$($c.ClassName)] type=$($c.ControlType.ProgrammaticName) focus=$($c.HasKeyboardFocus) value=[$($v.Current.Value)]" } }
  Start-Sleep 2 }
}
