# M18 trial: a rule by productivity profile. What isn't on it closes or is asked about, and "Ask for it" goes to the site.
# For a throwaway machine only.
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

Add-Type @'
using System; using System.Runtime.InteropServices;
public static class Seen {
    [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr window, System.Text.StringBuilder text, int longest);
    public static string Title() { var text = new System.Text.StringBuilder(500); GetWindowText(GetForegroundWindow(), text, 500); return text.ToString(); }
}
'@
$rule = [guid]::NewGuid()
$held = 'Not on your profile'
$slow = 'slow.test'
function Get-Title { [Seen]::Title() }
function Get-Fires([string] $What) { @(Get-Uploads 'ruleFires' | Where-Object { $_.rule -eq $rule -and $_.what -eq $What }) }
function Get-Asked { @(Get-Messages 'judge' | ForEach-Object { $_.body.items } | ForEach-Object { if ($_.site) { $_.site } else { $_.app } }) }
function Get-Running([string] $Name) { @(Get-Process $Name -ErrorAction SilentlyContinue).Count }
function Click-Button($Window, [string] $Name) {
    Click-On $Window.FindFirst('Descendants', (New-Object System.Windows.Automation.PropertyCondition([System.Windows.Automation.AutomationElement]::NameProperty, $Name)))
}
function Say([string] $App, [string] $Answer) { @{ rule = $rule; app = $App; answer = $Answer } }
function Say-Site([string] $Site, [string] $Answer) { @{ rule = $rule; site = $Site; answer = $Answer } }

try {
    if (Get-Service $service -ErrorAction SilentlyContinue) { throw 'DayDesk is already on this machine.' }
    $web = Join-Path $OutFolder 'web'
    New-Item -ItemType Directory -Force $web | Out-Null
    Set-Content (Join-Path $web 'shop.html') '<title>Shoe shop</title><h1>A made-up shop</h1>'
    Set-Content (Join-Path $web 'stock.html') '<title>Stock</title><h1>A made-up stock list</h1>'
    $pages = Start-Process python -ArgumentList '-m', 'http.server', '8099', '--bind', '127.0.0.1', '--directory', "`"$web`"" -PassThru -WindowStyle Hidden
    Add-Content "$env:SystemRoot\System32\drivers\etc\hosts" "`r`n127.0.0.1 $slow"
    $rules = @(@{ id = $rule; type = 'profile'; minutes = 0; do = @{ block = $true; ask = $true } })
    $first = @((Say 'Character Map' 'block'), (Say-Site '127.0.0.1' 'block'), (Say 'Notepad' 'ask'), (Say-Site $slow 'ask'))
    Set-Answer -Version 1 -Record $true -Interactive -Rules $rules -Judge @{ version = 'one'; answers = $first }
    Start-StandIn $StandIn $answers
    Start-Process $Setup -ArgumentList '--quiet', '--code', 'DEMO-ENROL-CODE', '--server', 'http://localhost:5080' -Wait
    Press-Button (Get-OpenWindow $title) 'I have read this'
    Wait-For { @(Get-Uploads 'notices').Count -gt 0 } 20 | Out-Null
    Start-Sleep -Seconds 5

    # An app that isn't on the profile: it closes, the window says why, and someone asks for it.
    Start-Process charmap.exe
    $sinceClosed = [Diagnostics.Stopwatch]::StartNew()
    $facts.closedIn = Wait-For { (Get-Running 'charmap') -eq 0 } 30
    $checks['an app that is not on the profile closes'] = $null -ne $facts.closedIn
    $window = Get-OpenWindow $held
    Start-Sleep -Milliseconds 500
    Save-Screen 'profile-app-closed.png'
    $facts.appSays = @(Get-WindowTexts $window)
    $said = $facts.appSays -join '|'
    $checks['the window names the app, the company and why it closed'] = $said -match "Character Map isn't on your productivity profile at $company\." -and
        $said -match 'It was closed, because your company allows only what is on the profile\.' -and $said -match 'OK' -and $said -notmatch 'Close it'
    $checks['only one window says so'] = -not (Get-Window 'DayDesk')
    $edit = New-Object System.Windows.Automation.PropertyCondition([System.Windows.Automation.AutomationElement]::ControlTypeProperty, [System.Windows.Automation.ControlType]::Edit)
    $box = $window.FindFirst('Descendants', $edit)
    Click-On $box
    $facts.boxReady = Wait-For { [System.Windows.Automation.AutomationElement]::FocusedElement.Current.ProcessId -eq $window.Current.ProcessId } 15
    [System.Windows.Forms.SendKeys]::SendWait('For the labels')
    Start-Sleep -Milliseconds 500
    Save-Screen 'profile-app-reason.png'
    Press-Button $window 'Ask for it'

    # Opened again at once: it is told once a minute, but it never closes without a word.
    Wait-For { -not (Get-Window $held) } 10 | Out-Null
    Start-Process charmap.exe
    $facts.closedAgainIn = Wait-For { (Get-Running 'charmap') -eq 0 -and (Get-Window $held) } 30
    $facts.againAfter = $sinceClosed.Elapsed.TotalSeconds
    $checks['opened again at once it closes with its window again'] = $null -ne $facts.closedAgainIn
    if ($null -ne $facts.closedAgainIn) { Press-Button (Get-OpenWindow $held) 'OK' }
    # What comes right after a fire that has just been sent goes with the next ones, 75 seconds later (RulesWait).
    Wait-For { @(Get-Uploads 'ruleAnswers').Count } 100 | Out-Null
    $facts.answers = @(Get-Uploads 'ruleAnswers')
    $fire = @(Get-Fires 'Character Map')
    $facts.appFires = $fire
    $checks['the site hears that it closed'] = $fire.Count -in $(if ($facts.againAfter -lt 55) { 1 } else { 1, 2 }) -and $fire[0].block -eq 'done' -and -not $fire[0].site
    $checks['and that it was asked for, with the reason'] = $facts.answers.Count -eq 1 -and $facts.answers[0].fire -eq $fire[0].id -and
        $facts.answers[0].ask -eq $true -and $facts.answers[0].note -eq 'For the labels' -and -not $facts.answers[0].site

    # A site that isn't on it, and one that is only asked about.
    $common = '--no-first-run', '--no-default-browser-check', "--user-data-dir=$env:TEMP\one"
    $chrome = "$env:ProgramFiles\Google\Chrome\Application\chrome.exe"
    Start-Process $chrome -ArgumentList ($common + 'http://127.0.0.1:8099/shop.html')
    $facts.siteTook = Wait-For { (Get-Title) -like 'Site blocked*' } 60
    $window = Get-OpenWindow $held
    Save-Screen 'profile-site-closed.png'
    $checks['a site that is not on the profile closes, with the same window'] = $null -ne $facts.siteTook -and
        (@(Get-WindowTexts $window) -join '|') -match "127\.0\.0\.1 isn't on your productivity profile"
    Press-Button $window 'OK'
    Start-Process $chrome -ArgumentList ($common + "http://${slow}:8099/stock.html")
    $facts.siteAskedIn = Wait-For { $one = Get-Window $held; $one -and (@(Get-WindowTexts $one) -join '|') -match "slow\.test isn't" } 60
    Start-Sleep -Seconds 3
    $facts.siteAsked = Get-Title
    Save-Screen 'profile-site-asked.png'
    $checks['a site that is only asked about stays open'] = $facts.siteAsked -like 'Stock*'
    # With the mouse, as a person does it: then this window is in front, and not the browser.
    Click-Button (Get-OpenWindow $held) 'Close it'
    $facts.siteLeft = Wait-For { (Get-Title) -notlike 'Stock*' } 15
    Start-Sleep -Seconds 2
    $facts.siteAfter = Get-Title
    Save-Screen 'profile-site-left.png'
    $checks['Close it closes it, and nothing else'] = $null -ne $facts.siteLeft -and $facts.siteAfter -notlike 'Stock*' -and $facts.siteAfter -notlike 'Site blocked*' -and (Get-Running 'chrome') -gt 0
    Get-Process chrome -ErrorAction SilentlyContinue | Stop-Process -Force

    # An app that is only asked about: once, until it was closed.
    Open-Program 'notepad.exe'
    $facts.askedIn = Wait-For { Get-Window $held } 30
    $window = Get-OpenWindow $held
    Save-Screen 'profile-app-asked.png'
    $said = @(Get-WindowTexts $window) -join '|'
    $checks['an app that is only asked about stays open, with its window'] = (Get-Running 'notepad') -ge 1 -and $said -match "Notepad isn't on your productivity profile" -and $said -match 'Close it' -and $said -notmatch 'It was closed'
    Press-Button $window 'Ask for it'
    # Out of sight for longer than a visit may pause, and back.
    $note = Get-Process notepad | Where-Object { $_.MainWindowHandle -ne 0 } | Select-Object -First 1
    $noteWindow = $note.MainWindowHandle
    (New-Object -ComObject Shell.Application).MinimizeAll()
    Start-Sleep -Seconds 40
    $facts.noteBack = Wait-For {
        [System.Windows.Automation.AutomationElement]::FromHandle($noteWindow).GetCurrentPattern([System.Windows.Automation.WindowPattern]::Pattern).SetWindowVisualState('Normal')
        (New-Object -ComObject WScript.Shell).AppActivate($note.Id) | Out-Null
        Start-Sleep -Milliseconds 500
        (Get-Title) -like '*Notepad*'
    } 30
    Start-Sleep -Seconds 6
    $checks['after the answer the window does not come again'] = $null -ne $facts.noteBack -and -not (Get-Window $held)
    Get-Process notepad -ErrorAction SilentlyContinue | Stop-Process -Force
    Start-Sleep -Seconds 40
    Open-Program 'notepad.exe'
    $facts.askedAgainIn = Wait-For { Get-Window $held } 30
    $checks['once it was closed the window comes again'] = $null -ne $facts.askedAgainIn
    if ($null -ne $facts.askedAgainIn) { Press-Button (Get-OpenWindow $held) 'Close it' }
    $facts.noteLeft = Wait-For { -not (Get-Process notepad -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowHandle -ne 0 }) } 20
    $checks['Close it closes the app'] = $null -ne $facts.noteLeft
    Get-Process notepad -ErrorAction SilentlyContinue | Stop-Process -Force
    $facts.askedOnce = @(Get-Asked)
    $checks['each name is asked for once'] = @($facts.askedOnce | Group-Object | Where-Object Count -gt 1).Count -eq 0 -and 'Character Map' -in $facts.askedOnce -and $slow -in $facts.askedOnce

    # Someone allowed the first app: the answers have another version, and it opens.
    Set-Answer -Version 1 -Record $true -Interactive -Rules $rules -Judge @{ version = 'two'; answers = @(,(Say-Site '127.0.0.1' 'block')) }
    $seen = @(Get-Messages 'check-in').Count
    Wait-For { @(Get-Messages 'check-in').Count -ge $seen + 2 } 150 | Out-Null
    Open-Program 'charmap.exe'
    Wait-For { @(Get-Asked | Where-Object { $_ -eq 'Character Map' }).Count -ge 2 } 20 | Out-Null
    Start-Sleep -Seconds 5
    $checks['what was allowed is asked for again, and opens'] = (Get-Running 'charmap') -eq 1 -and @(Get-Asked | Where-Object { $_ -eq 'Character Map' }).Count -eq 2 -and -not (Get-Window $held)
    Stop-Process -Name charmap -ErrorAction SilentlyContinue

    # A computer that several people share, in Background mode: only this window, and it is about the computer.
    Set-Answer -Version 2 -Record $true -Rules $rules -Judge @{ version = 'three'; answers = @(,(Say 'Character Map' 'ask')) }
    Wait-For { @(Get-Messages 'check-in' | Where-Object { $_.body.settingsVersion -eq 2 }).Count } 130 | Out-Null
    Open-Program 'charmap.exe'
    $facts.sharedIn = Wait-For { Get-Window 'Not on the profile' } 30
    $window = Get-OpenWindow 'Not on the profile'
    Save-Screen 'profile-shared.png'
    $checks['on a shared computer it speaks of the computer'] = (@(Get-WindowTexts $window) -join '|') -match "Character Map isn't on the productivity profile of this computer at $company\."
    # A check-in comes meanwhile, and with it the orders once more.
    Start-Sleep -Seconds 40
    $checks['and the window stays until someone answers'] = $null -ne (Wait-For { Get-Window 'Not on the profile' } 5)
    Click-Button (Get-OpenWindow 'Not on the profile') 'Close it'
    $facts.sharedLeft = Wait-For { (Get-Running 'charmap') -eq 0 } 20
    $checks['and closes it there too'] = $null -ne $facts.sharedLeft

    Wait-For { @(Get-Fires 'Character Map').Count -ge 2 -and @(Get-Uploads 'ruleAnswers').Count -ge 2 } 150 | Out-Null
    $facts.fires = @(Get-Uploads 'ruleFires')
    $facts.asked = @(Get-Asked)
    $checks['each firing says what it was, whether it is a site, and how it went'] =
        @(Get-Fires '127.0.0.1' | Where-Object { $_.site -eq $true -and $_.block -eq 'done' }).Count -eq 1 -and
        @(Get-Fires $slow | Where-Object { $_.site -eq $true -and $_.block -eq 'ask' }).Count -eq 1 -and
        @(Get-Fires 'Notepad' | Where-Object { $_.block -eq 'ask' -and -not $_.site }).Count -ge 2 -and @(Get-Fires 'Character Map')[-1].block -eq 'ask'
    $checks['no browser, no part of Windows and not DayDesk is ever asked for'] = @($facts.asked | Where-Object { $_ -match 'Chrome|Explorer|DayDesk|localhost|Computer Performance' }).Count -eq 0
    $checks['no name and no reason is in the log'] = -not (Get-ChildItem "$dataFolder\program.log" -ErrorAction SilentlyContinue | Select-String -Pattern 'Character|slow\.test|labels')
}
catch {
    $checks["stopped early: $_ $($_.ScriptStackTrace)"] = $false
    Save-Screen 'stopped.png'
}
finally {
    $ErrorActionPreference = 'Continue'
    Copy-Item "$dataFolder\program.log" $OutFolder -ErrorAction SilentlyContinue
    $left = Remove-Program
    $checks["nothing stays behind $left"] = -not $left
    Get-Process chrome, notepad, charmap -ErrorAction SilentlyContinue | Stop-Process -Force
    if ($server) { Stop-Process -Id $server.Id -ErrorAction SilentlyContinue }
    if ($pages) { Stop-Process -Id $pages.Id -ErrorAction SilentlyContinue }
    Write-Verdict
}
