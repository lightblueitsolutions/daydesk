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
    public static void ClickAt(double x, double y) { SetCursorPos((int)x, (int)y); System.Threading.Thread.Sleep(200); mouse_event(2, 0, 0, 0, IntPtr.Zero); mouse_event(4, 0, 0, 0, IntPtr.Zero); }
}
'@
function Get-Questions { [System.Windows.Automation.AutomationElement]::RootElement.FindFirst('Children', (New-Object System.Windows.Automation.PropertyCondition([System.Windows.Automation.AutomationElement]::ClassNameProperty, 'Shell_OOBEProxy'))) }
$buttons = New-Object System.Windows.Automation.PropertyCondition([System.Windows.Automation.AutomationElement]::ControlTypeProperty, [System.Windows.Automation.ControlType]::Button)
$at = 0
$done = Wait-For {
    $questions = Get-Questions
    if (-not $questions) { return $true }
    $shown = @([System.Windows.Automation.AutomationElement]::RootElement.FindAll('Descendants', $buttons) | Where-Object { $_.Current.Name -in 'Next', 'Accept' -and -not $_.Current.IsOffscreen })
    if ($shown) {
        $box = $shown[-1].Current.BoundingRectangle
        Write-Host "Pressing $($shown[-1].Current.Name) at $($box.X), $($box.Y)"
        [FirstDay]::ClickAt($box.X + $box.Width / 2, $box.Y + $box.Height / 2)
    }
    $script:at++
    Save-Screen "first-day-$at.png"
    Start-Sleep -Seconds 2
    return $false
} 90
Start-Sleep -Seconds 5
Save-Screen 'first-day.png'
if ($null -eq $done) { throw 'Windows still asks its first questions.' }
Write-Host "Ready after $done seconds."
