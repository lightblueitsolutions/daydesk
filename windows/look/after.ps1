$ErrorActionPreference = 'Continue'
Add-Type @'
using System; using System.Text; using System.Runtime.InteropServices;
public static class F { [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow(); [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetWindowText(IntPtr w, StringBuilder t, int n); [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr w, out uint p);
 public static string Now() { var w = GetForegroundWindow(); var t = new StringBuilder(300); GetWindowText(w, t, 300); uint p; GetWindowThreadProcessId(w, out p); return w + " '" + t + "' process " + p; } }
'@
Get-Content "$env:TEMP\helper-ends.txt" -ErrorAction SilentlyContinue | ForEach-Object { "END $_" }
'--- left'
Get-CimInstance Win32_Process | Where-Object { $_.Name -like '*DayDesk*' -or $_.CommandLine -like '*DayDesk*' } | Select-Object ProcessId, ParentProcessId, CreationDate, CommandLine | Format-List
Get-ChildItem "$env:ProgramFiles\DayDesk*", "$env:ProgramData\DayDesk*" -Recurse -ErrorAction SilentlyContinue | Select-Object FullName, Length
Get-Date
foreach ($left in Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -match ' helper ' -and $_.Name -like '*DayDesk*' }) {
    dotnet tool install dotnet-stack --tool-path "$env:RUNNER_TEMP\tools" | Out-Null
    "STACK of $($left.ProcessId)"
    & "$env:RUNNER_TEMP\tools\dotnet-stack.exe" report -p $left.ProcessId 2>&1 | ForEach-Object { "STACK $_" }
    Get-Process -Id $left.ProcessId | ForEach-Object { "STACK window '$($_.MainWindowTitle)' threads $($_.Threads.Count) cpu $($_.CPU)" }
}
$all = Get-CimInstance Win32_Process
foreach ($one in $all | Where-Object Name -in 'wsl.exe', 'WindowsTerminal.exe') { $up = $all | Where-Object ProcessId -eq $one.ParentProcessId; "WSL $($one.CommandLine) at $($one.CreationDate) from $($up.Name) $($up.CommandLine)" }
Get-ScheduledTask | Where-Object { "$($_.Actions.Execute) $($_.Actions.Arguments)" -match 'wsl' } | ForEach-Object { "WSL task $($_.TaskName)" }
'--- in front'
[F]::Now()
$map = Start-Process charmap.exe -PassThru; Start-Sleep 4
[F]::Now(); "charmap is $($map.Id), $($map.Path)"
Get-Item "$env:windir\System32\charmap.exe" | ForEach-Object { $_.VersionInfo | Format-List FileDescription, FileVersion, OriginalFilename }
Get-Process | Where-Object MainWindowTitle | Select-Object Id, ProcessName, MainWindowTitle | Format-Table
$map | Stop-Process
Get-AppxPackage *Notepad* | Select-Object Name, Version | Format-List
'--- taskbar'
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
[System.Windows.Automation.AutomationElement]::RootElement.FindAll('Children', [System.Windows.Automation.Condition]::TrueCondition) | ForEach-Object { "$($_.Current.ClassName) | $($_.Current.Name)" }
$bar = [System.Windows.Automation.AutomationElement]::RootElement.FindFirst('Children', (New-Object System.Windows.Automation.PropertyCondition([System.Windows.Automation.AutomationElement]::ClassNameProperty, 'Shell_TrayWnd')))
if ($bar) { $bar.FindAll('Descendants', [System.Windows.Automation.Condition]::TrueCondition) | ForEach-Object { "  $($_.Current.ControlType.ProgrammaticName) | $($_.Current.ClassName) | $($_.Current.Name) | $($_.Current.IsOffscreen)" } }
exit 0
