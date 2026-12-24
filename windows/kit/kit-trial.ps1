# Trial of the PC tests in DayDesk-PC-tests.cmd: stopped and closed in the middle, and then from start to end. For a
# throwaway machine with Windows Server 2022 only, whose taskbar and Notepad are those of Windows 10.
param(
    [Parameter(Mandatory)] [string] $Setup,
    [Parameter(Mandatory)] [string] $StandIn,
    [Parameter(Mandatory)] [string] $OutFolder
)
$ErrorActionPreference = 'Stop'
. "$PSScriptRoot\..\trials\shared.ps1"
New-Item -ItemType Directory -Force $OutFolder | Out-Null
$log = Join-Path $OutFolder 'server.jsonl'
$answers = Join-Path $OutFolder 'answers.json'
$company = 'Trial Company Private Limited'
$notice = 'This PC is monitored'
$kit = Join-Path $PSScriptRoot 'DayDesk-PC-tests.cmd'
$folder = "$env:LOCALAPPDATA\DayDesk-PC-tests"
$onDesktop = Join-Path ([Environment]::GetFolderPath('Desktop')) 'DayDesk PC test results.txt'
$rules = [ordered]@{ site = [guid]::NewGuid(); video = [guid]::NewGuid(); word = [guid]::NewGuid() }
$told = @(
    @{ id = $rules.site; type = 'web'; minutes = 0; sites = @('example.com'); do = @{ block = $true } }
    @{ id = $rules.video; type = 'web'; minutes = 1; sites = @('youtube.com'); do = @{ warn = $true } }
    @{ id = $rules.word; type = 'word'; words = 'daydesktest'; do = @{ screenshot = $true } })
$pictures = @{ everyMinutes = 60; blur = $false }

function Get-Part([string] $Role) { Get-CimInstance Win32_Process -Filter "Name='powershell.exe'" | Where-Object { $_.CommandLine -match "kit\.ps1.* -Role $Role " } | Select-Object -First 1 }
function Get-Routes { @(Get-NetRoute -PolicyStore ActiveStore | Where-Object { $_.DestinationPrefix -in '0.0.0.0/0', '::/0' } | ForEach-Object { "$($_.DestinationPrefix) $($_.InterfaceIndex) $($_.NextHop) $($_.RouteMetric)" } | Sort-Object) -join '; ' }
function Test-Site { try { $c = New-Object Net.Sockets.TcpClient; $c.BeginConnect('example.com', 443, $null, $null).AsyncWaitHandle.WaitOne(5000) -and $c.Connected } catch { $false } finally { $c.Close() } }
# Behind Windows' small arrow a sign has no name until that is open. Only for when the tests aren't at work.
function Get-Sign {
    foreach ($try in 1, 2) {
        $names = foreach ($kind in 'Shell_TrayWnd', 'NotifyIconOverflowWindow') {
            $of = New-Object System.Windows.Automation.PropertyCondition([System.Windows.Automation.AutomationElement]::ClassNameProperty, $kind)
            $bar = [System.Windows.Automation.AutomationElement]::RootElement.FindFirst('Children', $of)
            if ($bar) { Get-WindowTexts $bar | Where-Object { $_ -match '^DayDesk(: Private time is on)?$' } }
        }
        if ($names) { return @($names)[0] }
        $of = New-Object System.Windows.Automation.PropertyCondition([System.Windows.Automation.AutomationElement]::ClassNameProperty, 'Shell_TrayWnd')
        Press-Button ([System.Windows.Automation.AutomationElement]::RootElement.FindFirst('Children', $of)) 'Notification Chevron'
        Start-Sleep -Seconds 1
    }
}
# A folder of the last run would say that this one has got further than it has.
function Start-Kit([string] $Only) {
    Remove-Item $folder -Recurse -Force -ErrorAction SilentlyContinue
    Remove-Item $onDesktop -ErrorAction SilentlyContinue
    $just = if ($Only) { " -Only `"$Only`"" }
    $words = "/c `"`"$kit`" -Trial$just`""
    $script:open = Start-Process cmd.exe -ArgumentList $words -PassThru
    if ($null -eq (Wait-For { Get-Window 'PC tests for DayDesk' } 60)) { Save-Screen 'no-kit.png'; throw 'The small window of the tests did not come.' }
    Save-Screen "start-$Only.png"
    Press-Button (Get-Window 'PC tests for DayDesk') 'Start'
}
function Get-Said { if (Test-Path $onDesktop) { [IO.File]::ReadAllLines($onDesktop) } }
function Test-Finished { Test-Path "$folder\clean.txt" }
function Close-Kit {
    $window = Get-Window 'PC tests for DayDesk'
    if ($window) { Wait-For { (Get-WindowTexts (Get-Window 'PC tests for DayDesk')) -contains 'Close' } 20 | Out-Null; Press-Button (Get-Window 'PC tests for DayDesk') 'Close' }
    $null -ne (Wait-For { $open.HasExited -and -not (Get-Part '\w+') } 60)
}
function Test-Left([string] $Sign = 'DayDesk') {
    @(
        if ((Get-Routes) -ne $routes) { "routes: $(Get-Routes)" }
        if (-not (Wait-For { Test-Site } 30)) { 'no internet' }
        if (($there = [string](Get-Sign)) -ne $Sign) { "sign: $there" }
        if (Test-Path "$folder\routes.xml") { 'routes.xml' }
        Get-CimInstance Win32_Process | Where-Object { $_.Name -in 'notepad.exe', 'chrome.exe' -and $_.CommandLine -like '*DayDesk-PC-tests*' } | ForEach-Object { $_.Name }
    ) -join ', '
}

try {
    if (Get-Service $service -ErrorAction SilentlyContinue) { throw 'DayDesk is already on this machine.' }
    $scanner = "$env:ProgramFiles\Windows Defender\MpCmdRun.exe"
    if (Test-Path $scanner) { $facts.defender = (& $scanner -Scan -ScanType 3 -File $kit -DisableRemediation 2>&1 | Out-String).Trim() }
    Set-Answer -Version 1 -Record $true -Interactive -Screenshots $pictures -Rules $told -IdleAfter 1
    Start-StandIn $StandIn $answers
    Start-Process $Setup -ArgumentList '--quiet', '--code', 'DEMO-ENROL-CODE', '--server', 'http://localhost:5080' -Wait
    Press-Button (Get-OpenWindow $notice) 'I have read this'
    Wait-For { Get-Sign } 30 | Out-Null
    $routes = Get-Routes
    $facts.routes = $routes

    # PROBE
    Set-Content "$env:TEMP\v.ps1" @'
param($How)
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes, System.Windows.Forms, System.Drawing
Add-Type 'using System; using System.Runtime.InteropServices; public static class V { [DllImport("user32.dll")] public static extern bool SetProcessDPIAware(); [DllImport("kernel32.dll")] public static extern IntPtr GetConsoleWindow(); [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr w, int h); [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern IntPtr FindWindowEx(IntPtr parent, IntPtr after, string kind, string name); }'
$all = [System.Windows.Automation.Condition]::TrueCondition
if ($How -match 'dpi') { [V]::SetProcessDPIAware() | Out-Null }
if ($How -match 'small') { [V]::ShowWindow([V]::GetConsoleWindow(), 6) | Out-Null }
if ($How -match 'reg') { try { Add-Type -AssemblyName UIAutomationClientsideProviders; [System.Windows.Automation.ClientSettings]::RegisterClientSideProviderAssembly(([AppDomain]::CurrentDomain.GetAssemblies() | Where-Object { $_.GetName().Name -eq 'UIAutomationClientsideProviders' }).GetName()) } catch { "$_" } }
if ($How -match 'cs') { Add-Type -ReferencedAssemblies UIAutomationClient, UIAutomationTypes 'using System.Reflection; using System.Windows.Automation; public static class W { public static string One() { return AutomationElement.RootElement.FindAll(TreeScope.Children, Condition.TrueCondition).Count + " "; } public static string Two() { ClientSettings.RegisterClientSideProviderAssembly(new AssemblyName("UIAutomationClientsideProviders, Version=4.0.0.0, Culture=neutral, PublicKeyToken=31bf3856ad364e35")); return "ok "; } }' }
if ($How -match 'csone') { try { [W]::One() } catch { "$_" } }
if ($How -match 'cstwo') { try { [W]::Two() } catch { "$($_.Exception.InnerException)" } }
if ($How -match 'load') { Add-Type -AssemblyName UIAutomationClientsideProviders }
if ($How -match 'pattern') { try { $b = [System.Windows.Automation.AutomationElement]::RootElement.FindFirst('Descendants', (New-Object System.Windows.Automation.PropertyCondition([System.Windows.Automation.AutomationElement]::NameProperty, 'Start'))); $b.GetSupportedPatterns() | Out-Null; $b.GetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern) | Out-Null } catch { "$_" } }
if ($How -match 'root') { $n = New-Object System.Windows.Automation.PropertyCondition([System.Windows.Automation.AutomationElement]::NameProperty, 'Welcome back'); [System.Windows.Automation.AutomationElement]::RootElement.FindFirst('Children', $n) | Out-Null }
if ($How -match 'class') { $n = New-Object System.Windows.Automation.PropertyCondition([System.Windows.Automation.AutomationElement]::ClassNameProperty, 'Shell_TrayWnd'); $e = [System.Windows.Automation.AutomationElement]::RootElement.FindFirst('Children', $n) }
else { $e = [System.Windows.Automation.AutomationElement]::FromHandle([V]::FindWindowEx([IntPtr]::Zero, [IntPtr]::Zero, 'Shell_TrayWnd', $null)) }
$found = @($e.FindAll('Descendants', $all))
"$How $($found.Count) chevron=$(@($found | Where-Object { $_.Current.Name -eq 'Notification Chevron' }).Count) thread=$([Threading.Thread]::CurrentThread.ApartmentState) proxies=$(@([AppDomain]::CurrentDomain.GetAssemblies() | Where-Object { $_.FullName -match 'Clientside' }).Count)"
'@
    $facts.probe = @(foreach ($how in 'plain', 'csone', 'cstwo', 'dpi csone') { "$(powershell.exe -NoProfile -ExecutionPolicy Bypass -File "$env:TEMP\v.ps1" $how)" })
    $facts.probeNew = @(foreach ($how in 'plain', 'reg') { Start-Process powershell.exe -ArgumentList "-NoProfile -ExecutionPolicy Bypass -Command `"& '$env:TEMP\v.ps1' '$how' > '$env:TEMP\v.txt'`"" -Wait; "$(Get-Content "$env:TEMP\v.txt")" })
    $facts.here = @([AppDomain]::CurrentDomain.GetAssemblies() | Where-Object { $_.FullName -match 'Automation(Client|Types|Prov)' } | ForEach-Object FullName)
    if ($facts.probe) { throw 'probe' }

    # Stop, while Private time is on.
    Start-Kit 'Reminder'
    # Its own Notepad opens when Private time has begun.
    $facts.privateAfter = Wait-For { Test-Path "$folder\private.txt" } 90
    Start-Sleep -Seconds 5
    Save-Screen 'private.png'
    Press-Button (Get-Window 'PC tests for DayDesk') 'Stop'
    $facts.stoppedAfter = Wait-For { Test-Finished } 60
    $facts.saidByStop = @(Get-Said)
    $facts.leftByStop = Test-Left
    $checks['Stop ends Private time and closes what was opened'] = $null -ne $facts.privateAfter -and $null -ne $facts.stoppedAfter -and -not $facts.leftByStop
    $checks['and it says that it was stopped'] = (Get-Content $onDesktop -Raw) -match 'Stopped by hand'
    $checks['Close ends every part of it'] = Close-Kit

    # The window with the tests is closed while the internet is off.
    foreach ($part in 'Main', 'Net') {
        Start-Kit 'No internet'
        $off = Wait-For { (Get-Content "$folder\net-state.txt" -ErrorAction SilentlyContinue) -eq 'off' } 120
        $facts["offAfter$part"] = $off
        $gone = -not (Get-Routes)
        $ends = Get-Part $part
        Stop-Process -Id $ends.ProcessId -Force
        $facts["backAfter$part"] = Wait-For { (Get-Routes) -eq $routes } 30
        Wait-For { Test-Finished } 180 | Out-Null
        $facts["saidBy$part"] = @(Get-Said)
        $facts["leftBy$part"] = Test-Left
        $checks["the internet comes back when $part is closed"] = $null -ne $off -and $gone -and $null -ne $facts["backAfter$part"] -and $facts["backAfter$part"] -lt 20 -and -not $facts["leftBy$part"]
        $checks["and every part ends after $part is closed"] = Close-Kit
    }

    # From start to end. What someone does on the website in between is done here when it waits for it.
    $begun = (Get-Date).ToUniversalTime()
    Start-Kit
    $facts.waitsAfter = Wait-For { (Test-Path "$folder\waiting.txt") -or (Test-Finished) } 2700
    Save-Screen 'waits.png'
    Set-Answer -Version 2 -Record $true -Screenshots $pictures -Rules $told -IdleAfter 1
    $facts.finishedAfter = Wait-For { Test-Finished } 900
    Start-Sleep -Seconds 2
    Save-Screen 'finished.png'
    $steps = @(Get-Content "$folder\steps.json" -Raw | ConvertFrom-Json | ForEach-Object { $_ })
    $facts.steps = @($steps | ForEach-Object { "$($_.from) $($_.to) $($_.step): $($_.result). $($_.said)" })
    $checks['all nine steps were done'] = $steps.Count -eq 9
    foreach ($step in $steps) { $checks["$($step.step): $($step.said)"] = $step.result -eq 'passed' }
    $facts.leftAtTheEnd = Test-Left -Sign ''
    $checks['everything is as it was'] = -not $facts.leftAtTheEnd
    $facts.onDesktop = @(Get-Said)
    $checks['the results are on the Desktop'] = $facts.onDesktop.Count -ge 10
    Copy-Item "$folder\pictures\*" $OutFolder -ErrorAction SilentlyContinue
    $checks['Close ends every part of it at the end'] = Close-Kit

    # What the website would have of it.
    Send-Now
    $checks['the word fired'] = @(Get-Uploads 'ruleFires' | Where-Object rule -eq $rules.word).Count -ge 1
    $checks['the blocked site fired'] = @(Get-Uploads 'ruleFires' | Where-Object { $_.rule -eq $rules.site -and $_.block -eq 'done' }).Count -ge 2
    $facts.notes = @(Get-Uploads 'ruleAnswers' | ForEach-Object note)
    $checks['the reason arrived'] = $facts.notes -contains 'test by the kit'
    $facts.idle = @(Get-Uploads 'idleAnswers')
    $checks['the answer after the pause arrived'] = $facts.idle.Count -eq 1
    $facts.prints = @(Get-Uploads 'prints')
    $checks['the print arrived'] = $facts.prints.Count -eq 1 -and $facts.prints[0].pages -eq 1 -and $facts.prints[0].document -match 'DayDesk print test'
    $keys = $steps | Where-Object step -eq 'Key count'
    $day = (Get-Date).ToString('yyyy-MM-dd')
    $first = ([datetime]"$day $($keys.said -replace '^.*from (\d\d:\d\d) to.*$', '$1')").ToUniversalTime()
    $last = ([datetime]"$day $($keys.said -replace '^.* to (\d\d:\d\d)\..*$', '$1')").ToUniversalTime()
    $facts.keyMinutes = @(Get-Uploads 'minutes' | Where-Object { ([datetimeoffset]$_.at).UtcDateTime -ge $first -and ([datetimeoffset]$_.at).UtcDateTime -le $last } | ForEach-Object { "$($_.at) $($_.keys)" })
    $facts.keys = (Get-Uploads 'minutes' | Where-Object { ([datetimeoffset]$_.at).UtcDateTime -ge $first -and ([datetimeoffset]$_.at).UtcDateTime -le $last } | Measure-Object keys -Sum).Sum
    $checks['1,000 keys are 1,000 in the minutes that it names'] = $facts.keys -eq 1000
    $checks['nothing of it looks like tampering'] = @(Get-Uploads 'events' | Where-Object kind -eq 'tamper').Count -eq 0
}
catch {
    $checks["stopped early: $_ $($_.ScriptStackTrace)"] = $false
    Save-Screen 'stopped.png'
    $facts.saidAtTheEnd = @(Get-Said)
}
finally {
    $ErrorActionPreference = 'Continue'
    Copy-Item "$folder\pictures\*", "$folder\steps.json", "$dataFolder\program.log" $OutFolder -ErrorAction SilentlyContinue
    $left = Remove-Program
    $checks["nothing stays behind $left"] = -not $left
    if ($server) { Stop-Process -Id $server.Id -ErrorAction SilentlyContinue }
    Write-Verdict
}
