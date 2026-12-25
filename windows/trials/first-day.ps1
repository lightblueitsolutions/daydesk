# GitHub's Windows 11 machine still stands at the questions that Windows asks on a new PC's first day, and shows no taskbar
# until someone answers them. Answers them as a person does, with the button at the bottom right.
param([Parameter(Mandatory)] [string] $OutFolder)
$ErrorActionPreference = 'Stop'
. "$PSScriptRoot\shared.ps1"
New-Item -ItemType Directory -Force $OutFolder | Out-Null
Add-Type @'
using System; using System.Runtime.InteropServices;
public static class FirstDay {
    [DllImport("user32.dll")] static extern bool SetCursorPos(int x, int y);
    [DllImport("user32.dll")] static extern void mouse_event(uint what, int x, int y, int data, IntPtr extra);
    [DllImport("user32.dll")] static extern void keybd_event(byte key, byte scan, uint what, IntPtr extra);
    [DllImport("user32.dll", SetLastError = true)] static extern bool SystemParametersInfoW(uint what, uint number, IntPtr value, uint how);
    // Only who had the last key press may change this. F15 does nothing.
    public static bool LetNewWindowsComeToTheFront() { keybd_event(0x7E, 0, 0, IntPtr.Zero); keybd_event(0x7E, 0, 2, IntPtr.Zero); System.Threading.Thread.Sleep(200); return SystemParametersInfoW(0x2001, 0, IntPtr.Zero, 0); }
    public static void ClickAt(double x, double y) { SetCursorPos((int)x, (int)y); System.Threading.Thread.Sleep(200); mouse_event(2, 0, 0, 0, IntPtr.Zero); mouse_event(4, 0, 0, 0, IntPtr.Zero); }
}
'@
function Get-Questions { [System.Windows.Automation.AutomationElement]::RootElement.FindFirst('Children', (New-Object System.Windows.Automation.PropertyCondition([System.Windows.Automation.AutomationElement]::ClassNameProperty, 'Shell_OOBEProxy'))) }
# By itself this machine sometimes opens a window that offers Linux, and that takes the keyboard from the trials.
$linux = 'HKLM:\SOFTWARE\Microsoft\Windows NT\CurrentVersion\Image File Execution Options\wsl.exe'
New-Item $linux -Force | Out-Null
# This one ends at once and shows nothing.
$quiet = "$env:windir\System32\systray.exe"
if (-not (Test-Path $quiet)) { throw "There is no $quiet." }
Set-ItemProperty $linux -Name Debugger -Value $quiet
Get-Process wsl -ErrorAction SilentlyContinue | Stop-Process -Force
$at = 0
$done = Wait-For {
    $questions = Get-Questions
    if (-not $questions) { return $true }
    # The page is one of the web kind and names no buttons, but "Next" and "Accept" stand at the same place each time.
    $screen = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
    [FirstDay]::ClickAt($screen.Width * 0.846, $screen.Height * 0.854)
    $script:at++
    if ($at -le 5) { Save-Screen "first-day-$at.png" }
    Start-Sleep -Seconds 2
    return $false
} 90
if ($null -eq $done) { Save-Screen 'first-day.png'; throw 'Windows still asks its first questions.' }
# Then it opens the Start menu by itself, over everything else. While that is open the taskbar isn't in Windows' list.
$bar = New-Object System.Windows.Automation.PropertyCondition([System.Windows.Automation.AutomationElement]::ClassNameProperty, 'Shell_TrayWnd')
Start-Sleep -Seconds 5
$closed = Wait-For {
    if ([System.Windows.Automation.AutomationElement]::RootElement.FindFirst('Children', $bar)) { return $true }
    [System.Windows.Forms.SendKeys]::SendWait('{ESC}')
    Start-Sleep -Seconds 2
    return $false
} 40
Save-Screen 'first-day.png'
if ($null -eq $closed) { throw 'The Start menu did not close.' }
# Nobody clicks on this machine, and then Windows 11 opens the next program behind the others, with a red button on the taskbar.
Write-Host "New windows come to the front: $([FirstDay]::LetNewWindowsComeToTheFront())"
Write-Host "Ready after $done seconds."
