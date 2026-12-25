# M3 and M4 trial: minutes, apps, websites, keys and clicks, with real browsers. For a throwaway machine only.
param(
    [Parameter(Mandatory)] [string] $Setup,
    [Parameter(Mandatory)] [string] $StandIn,
    [Parameter(Mandatory)] [string] $OutFolder
)
$ErrorActionPreference = 'Stop'
. "$PSScriptRoot\shared.ps1"
New-Item -ItemType Directory -Force $OutFolder | Out-Null
$log = Join-Path $OutFolder 'server.jsonl'
$answers = Join-Path $OutFolder 'answers.json'
$company = 'Trial Company Private Limited'
$title = 'This computer is monitored'
$pages = $null
$pictures = 0

# What Windows itself says of the lock: 0 in its list of sessions is locked, and a locked screen is a desktop of its own.
Add-Type @'
using System; using System.Runtime.InteropServices; using System.Text;
public static class Lock {
    [DllImport("wtsapi32.dll")] static extern bool WTSQuerySessionInformationW(IntPtr server, int session, int kind, out IntPtr info, out int size);
    [DllImport("wtsapi32.dll")] static extern void WTSFreeMemory(IntPtr memory);
    [DllImport("user32.dll", SetLastError = true)] static extern IntPtr OpenInputDesktop(uint flags, bool inherit, uint access);
    [DllImport("user32.dll")] static extern bool CloseDesktop(IntPtr desktop);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern bool GetUserObjectInformationW(IntPtr thing, int what, StringBuilder text, int size, out int needed);
    public static string Now() {
        IntPtr info; int size; string flag = "no answer";
        if (WTSQuerySessionInformationW(IntPtr.Zero, -1, 25, out info, out size)) { flag = Marshal.ReadInt32(info, 16).ToString(); WTSFreeMemory(info); }
        var desktop = OpenInputDesktop(0, false, 1); var name = new StringBuilder(100); int needed;
        if (desktop == IntPtr.Zero) name.Append("refused"); else { GetUserObjectInformationW(desktop, 2, name, 200, out needed); CloseDesktop(desktop); }
        return "session " + flag + ", desktop " + name;
    }
}
'@
function Get-LockFacts { "$([Lock]::Now()), in front: $((Get-Process -Id ([Hands]::InFront()) -ErrorAction SilentlyContinue).ProcessName), LogonUI: $(@(Get-Process LogonUI -ErrorAction SilentlyContinue).Count), LockApp: $(@(Get-Process LockApp -ErrorAction SilentlyContinue).Count)" }
function Get-Total([string] $Part) { [int](Get-Uploads 'minutes' | Measure-Object $Part -Sum).Sum }
function Get-App([string] $App, [bool] $Private) { @(Get-Uploads 'apps' | Where-Object { $_.app -eq $App -and $_.privateWindow -eq $Private }) }

try {
    if (Get-Service $service -ErrorAction SilentlyContinue) { throw 'DayDesk is already on this machine.' }
    Set-Answer -Version 1 -Record $true
    Start-StandIn $StandIn $answers
    $web = Join-Path $OutFolder 'web'
    New-Item -ItemType Directory -Force $web | Out-Null
    Set-Content (Join-Path $web 'bill.html') '<title>Shipping bill 77120</title><h1>A made-up page</h1>'
    # A private visit goes to a page with a title of its own, so that title must not turn up anywhere.
    Set-Content (Join-Path $web 'quiet.html') '<title>Kept to myself</title><h1>Another made-up page</h1>'
    $pages = Start-Process python -ArgumentList '-m', 'http.server', '8099', '--bind', '127.0.0.1', '--directory', "`"$web`"" -PassThru -WindowStyle Hidden
    Start-Process $Setup -ArgumentList '--quiet', '--code', 'DEMO-ENROL-CODE', '--server', 'http://localhost:5080' -Wait
    Wait-For { Get-Window $title } 60 | Out-Null

    # Before the notice is confirmed.
    Start-Process notepad.exe
    Start-Sleep -Seconds 2
    [Hands]::Type(50, 0)
    Start-Sleep -Seconds 65
    $checks['before the notice is confirmed nothing is kept'] = -not (Get-ChildItem "$dataFolder\waiting" -ErrorAction SilentlyContinue)
    Press-Button (Get-OpenWindow $title) 'I have read this'
    Wait-For { @(Get-Uploads 'notices').Count -gt 0 } 20 | Out-Null
    Start-Sleep -Seconds 3

    $notepad = Get-Process notepad | Where-Object { $_.MainWindowHandle -ne 0 } | Select-Object -First 1
    [Hands]::SetForegroundWindow($notepad.MainWindowHandle) | Out-Null
    $place = (Get-Window $notepad.MainWindowTitle).Current.BoundingRectangle
    [Hands]::SetCursorPos($place.Left + $place.Width / 2, $place.Top + $place.Height / 2) | Out-Null
    [Hands]::Move()
    [Hands]::Type(1000, 0)
    [Hands]::Type(1, 40)
    [Hands]::Shift()
    [Hands]::Click(25)
    Start-Sleep -Seconds 3
    $facts.titleOfNotepad = [string] (Get-Process -Id $notepad.Id).MainWindowTitle

    $url = 'http://localhost:8099/bill.html?bill=77120'
    $quiet = 'http://localhost:8099/quiet.html'
    $common = '--no-first-run', '--no-default-browser-check'
    $chrome = "$env:ProgramFiles\Google\Chrome\Application\chrome.exe"
    $edge = "${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe"
    $firefox = "$env:ProgramFiles\Mozilla Firefox\firefox.exe"
    $fresh = New-FirefoxProfile
    # The private window comes first: then the browser has only just begun and tells the least about itself.
    foreach ($visit in @(
        @($chrome, ($common + "--user-data-dir=$env:TEMP\one" + '--incognito' + $quiet)), @($chrome, ($common + "--user-data-dir=$env:TEMP\one" + $url)),
        @($edge, ($common + "--user-data-dir=$env:TEMP\two" + '--inprivate' + $quiet)), @($edge, ($common + "--user-data-dir=$env:TEMP\two" + $url)),
        @($firefox, @('-profile', $fresh, '-private-window', $quiet)), @($firefox, @('-profile', $fresh, $url)))) {
        Start-Process $visit[0] -ArgumentList $visit[1]
        # A browser that starts for the first time takes its time, Firefox once almost a minute. The visit counts from when its window is there.
        $file = [IO.Path]::GetFileNameWithoutExtension($visit[0])
        Wait-For { (Get-Process -Id ([Hands]::InFront()) -ErrorAction SilentlyContinue).ProcessName -eq $file } 120 | Out-Null
        # And its page. Firefox once needed 21 seconds before it had one.
        Wait-For { (Get-Process -Id ([Hands]::InFront()) -ErrorAction SilentlyContinue).MainWindowTitle -match 'Shipping bill|Kept to myself' } 120 | Out-Null
        # Firefox on Windows 11 for Arm once needed more than 14 seconds until it said that its first window is a private one.
        Start-Sleep -Seconds $(if ($file -eq 'firefox') { 30 } else { 12 })
        $pictures++
        Save-Screen "browser-$pictures.png"
    }
    # A note that is saved goes by its file.
    $saved = Join-Path $OutFolder 'Packing list 77120.txt'
    Set-Content $saved 'Two boxes'
    Start-Process notepad.exe -ArgumentList "`"$saved`""
    $facts.savedInFront = Wait-For {
        if ((Get-Process -Id ([Hands]::InFront()) -ErrorAction SilentlyContinue).MainWindowTitle -match 'Packing list') { return $true }
        (New-Object -ComObject WScript.Shell).AppActivate('Packing list 77120') | Out-Null
        return $false
    } 40
    Start-Sleep -Seconds 8
    # Apps from the Store. Only Windows 11 has them here.
    $hasStore = (Get-CimInstance Win32_OperatingSystem).Caption -match 'Windows 11'
    if ($hasStore) {
        foreach ($app in 'Calculator', 'Paint') {
            Start-Process $(if ($app -eq 'Paint') { 'mspaint.exe' } else { 'calc.exe' })
            $facts["$app in front"] = Wait-For {
                if ((Get-Process -Id ([Hands]::InFront()) -ErrorAction SilentlyContinue).MainWindowTitle -match $app) { return $true }
                (New-Object -ComObject WScript.Shell).AppActivate($app) | Out-Null
                return $false
            } 60
            Start-Sleep -Seconds 10
            Save-Screen "store-$app.png"
        }
    }
    Send-Now

    $facts.keys = Get-Total 'keys'
    $facts.clicks = Get-Total 'clicks'
    $checks['1,000 keys and one held down are 1,001'] = $facts.keys -eq 1001
    $checks['25 clicks are 25'] = $facts.clicks -eq 25
    $facts.minutes = @(Get-Uploads 'minutes')
    $checks['each minute comes once'] = @($facts.minutes | Group-Object at | Where-Object Count -gt 1).Count -eq 0 -and $facts.minutes.Count -ge 1
    $facts.apps = @(Get-Uploads 'apps' | ForEach-Object { "$($_.from.Substring(11, 8)) $($_.to.Substring(11, 8)) $($_.app) | $($_.title) | $($_.address) | $($_.privateWindow)" })
    $checks['Notepad is there with its title'] = @(Get-App 'Notepad' $false | Where-Object { $_.title -match 'Notepad' }).Count -ge 1
    $checks['a saved note has its file as its title'] = @(Get-App 'Notepad' $false | Where-Object { $_.title -match '^Packing list 77120(\.txt)? - Notepad$' }).Count -ge 1
    if ($hasStore) {
        # Notepad of Windows 11 puts what was typed into its title.
        $checks['the title of a note without its first words'] = $facts.titleOfNotepad -match 'abc' -and @(Get-App 'Notepad' $false | Where-Object { $_.title -eq '*Untitled - Notepad' }).Count -ge 1
        $checks['Windows own frame is never named'] = @($facts.apps | Where-Object { $_ -match 'Application Frame Host' }).Count -eq 0
        foreach ($app in 'Calculator', 'Paint') { $checks["$app from the Store shows by its own name"] = @(Get-App $app $false).Count -ge 1 }
    }
    foreach ($browser in 'Google Chrome', 'Microsoft Edge', 'Firefox') {
        $checks["$browser shows the page and its address"] =
            @(Get-App $browser $false | Where-Object { $_.title -match 'Shipping bill' -and $_.address -match 'localhost:8099/bill.html\?bill=77120' }).Count -ge 1
        $private = Get-App $browser $true
        $checks["$browser in private shows its address and never a title"] =
            @($private | Where-Object { $_.address -match 'localhost:8099/quiet.html' }).Count -ge 1 -and -not ($private | Where-Object { $_.title })
    }
    $checks['the title of a private page is nowhere'] = -not (Select-String -Path $log -Pattern 'Kept to myself')
    $times = @(Get-Uploads 'apps' | Sort-Object { [datetimeoffset]$_.from })
    $overlaps = 0
    for ($i = 1; $i -lt $times.Count; $i++) { if ([datetimeoffset]$times[$i].from -lt [datetimeoffset]$times[$i - 1].to) { $overlaps++ } }
    $checks['no two apps at the same time'] = $overlaps -eq 0
    $parts = @($facts.minutes | ForEach-Object { $_.PSObject.Properties.Name } | Sort-Object -Unique) -join ' '
    $checks["a minute has its counts and nothing else: $parts"] = $parts -eq 'account at clicks keys mouse state'
    # The letters were typed in the order of the alphabet, so any trace of them would show. Notepad of Windows 11 puts them
    # into its title.
    $checks['nowhere is it kept which keys they were'] = -not (Get-ChildItem $log, "$dataFolder\program.log" -ErrorAction SilentlyContinue | Select-String -Pattern 'abcdef')

    # This comes last, because nobody can unlock this machine again. M5's rule is tried here for that reason.
    # GitHub's machine signs in by itself, and on Windows 11 it also takes its own lock away again at once. An office PC doesn't.
    $signIn = 'HKLM:\SOFTWARE\Microsoft\Windows NT\CurrentVersion\Winlogon'
    $facts.signsInByItself = @('AutoAdminLogon', 'ForceAutoLogon' | ForEach-Object { "$_ $((Get-ItemProperty $signIn -ErrorAction SilentlyContinue).$_)" })
    foreach ($name in 'AutoAdminLogon', 'ForceAutoLogon') { Set-ItemProperty $signIn $name '0' }
    $facts.lock = @("before: $(Get-LockFacts)")
    $facts.locks = [Hands]::LockWorkStation()
    $facts.lockedAfter = Wait-For { Get-Process LogonUI -ErrorAction SilentlyContinue } 20
    Start-Sleep -Seconds 3
    $facts.lock += "after 3 seconds: $(Get-LockFacts)"
    try { Save-Screen 'locked.png' } catch { $facts.lock += "no picture of it: $_" }
    Set-Answer -Version 2 -Record $true -Screenshots @{ everyMinutes = 5; blur = $false } -Commands @(@{ name = 'capture_now'; id = [guid]::NewGuid(); screen = 1 })
    Start-Sleep -Seconds 125
    $facts.lock += "after 2 minutes: $(Get-LockFacts)"
    Send-Now
    $checks['a locked screen is a locked minute'] = @(Get-Uploads 'minutes' | Where-Object { $_.state -eq 'locked' -and $_.keys -eq 0 }).Count -ge 1
    $facts.afterTheLock = @(Get-Uploads 'minutes' | Select-Object -Last 4 | ForEach-Object { "$($_.at) $($_.state) $($_.keys)" }) + @(Get-Messages 'check-in' | Select-Object -Last 3 | ForEach-Object { "check-in $($_.at) $($_.body.settingsVersion)" }) + @(Get-Messages 'upload-link' | ForEach-Object { "picture $($_.at) $($_.body.reason)" })
    $checks['no picture is taken of a locked screen'] = @(Get-Messages 'check-in' | Where-Object { $_.body.settingsVersion -eq 2 }).Count -ge 1 -and @(Get-Messages 'upload-link').Count -eq 0
}
catch {
    $checks["stopped early: $_ $($_.ScriptStackTrace)"] = $false
}
finally {
    $ErrorActionPreference = 'Continue'
    Copy-Item "$dataFolder\program.log" $OutFolder -ErrorAction SilentlyContinue
    $left = Remove-Program
    $checks["nothing stays behind $left"] = -not $left
    if ($server) { Stop-Process -Id $server.Id -ErrorAction SilentlyContinue }
    if ($pages) { Stop-Process -Id $pages.Id -ErrorAction SilentlyContinue }
    Write-Verdict
}
