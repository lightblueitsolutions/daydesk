# M17 and M18 trial: blocked sites and apps, words, the warning, pictures and clips of a rule. For a throwaway machine only.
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
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr window, out int process);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr window, System.Text.StringBuilder text, int longest);
    public static int InFront() { int process; GetWindowThreadProcessId(GetForegroundWindow(), out process); return process; }
    public static string Title() { var text = new System.Text.StringBuilder(500); GetWindowText(GetForegroundWindow(), text, 500); return text.ToString(); }
}
'@
$rules = [ordered]@{ site = [guid]::NewGuid(); app = [guid]::NewGuid(); open = [guid]::NewGuid(); later = [guid]::NewGuid(); word = [guid]::NewGuid(); copy = [guid]::NewGuid() }
function Get-Fires([string] $Rule) { @(Get-Uploads 'ruleFires' | Where-Object rule -eq $rules[$Rule]) }
function Get-Title { [Seen]::Title() }
function Wait-ForSettings([int] $Version) {
    Wait-For { @(Get-Messages 'check-in' | Where-Object { $_.body.settingsVersion -eq $Version }).Count } 130 | Out-Null
}

try {
    if (Get-Service $service -ErrorAction SilentlyContinue) { throw 'DayDesk is already on this machine.' }
    $web = Join-Path $OutFolder 'web'
    New-Item -ItemType Directory -Force $web | Out-Null
    Set-Content (Join-Path $web 'shop.html') '<title>Shoe shop</title><h1>A made-up shop</h1>'
    Set-Content (Join-Path $web 'prices.html') '<title>Orders</title><h1>Export price list 4417</h1>'
    # With a title of its own: Chrome still has Orders open when this one comes, and its minute counts from when it is there.
    Set-Content (Join-Path $web 'stock.html') '<title>Stock</title><h1>A made-up stock list</h1>'
    $pages = Start-Process python -ArgumentList '-m', 'http.server', '8099', '--bind', '127.0.0.1', '--directory', "`"$web`"" -PassThru -WindowStyle Hidden
    # The shop is at 127.0.0.1. What stands for DayDesk is at localhost, and is never blocked.
    Set-Answer -Version 1 -Record $true -Interactive -Screenshots @{ everyMinutes = 60; blur = $false } -Rules @(
        @{ id = $rules.site; type = 'web'; minutes = 0; sites = @('127.0.0.1'); do = @{ block = $true } }
        @{ id = $rules.app; type = 'web'; minutes = 0; app = 'Character Map'; do = @{ block = $true; screenshot = $true } }
        @{ id = $rules.open; type = 'web'; minutes = 0; app = 'Notepad'; do = @{ block = $true } }
        @{ id = $rules.word; type = 'word'; words = 'PRICE list 4417'; do = @{ warn = $true; record = 1 } }
        @{ id = $rules.copy; type = 'clip'; words = 'secret recipe'; do = @{} })
    Start-StandIn $StandIn $answers
    Start-Process $Setup -ArgumentList '--quiet', '--code', 'DEMO-ENROL-CODE', '--server', 'http://localhost:5080' -Wait
    Wait-For { Get-Window $title } 60 | Out-Null

    Start-Process charmap.exe
    Start-Sleep -Seconds 5
    $checks['before the notice is confirmed nothing is blocked'] = @(Get-Process charmap -ErrorAction SilentlyContinue).Count -eq 1
    Stop-Process -Name charmap
    Press-Button (Get-OpenWindow $title) 'I have read this'
    Wait-For { @(Get-Uploads 'notices').Count -gt 0 } 20 | Out-Null
    Start-Sleep -Seconds 5
    $begun = Get-Date

    # An app that closes, and one with a question about unsaved work.
    Start-Process charmap.exe
    $facts.appClosedIn = Wait-For { @(Get-Process charmap -ErrorAction SilentlyContinue).Count -eq 0 } 20
    $checks['a blocked app is closed'] = $null -ne $facts.appClosedIn
    Start-Sleep -Seconds 1
    Save-Screen 'app-blocked.png'
    $facts.appSays = @(Get-WindowTexts (Get-OpenWindow 'DayDesk'))
    $checks['a small window says so'] = ($facts.appSays -join '|') -match 'This app is blocked by your company\.'
    Press-Button (Get-OpenWindow 'DayDesk') 'OK'

    # Each browser: the made-up shop goes, and what stands for DayDesk comes in the same tab.
    $common = '--no-first-run', '--no-default-browser-check'
    $shop = 'http://127.0.0.1:8099/shop.html'
    $chrome = "$env:ProgramFiles\Google\Chrome\Application\chrome.exe"
    $edge = "${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe"
    $firefox = "$env:ProgramFiles\Mozilla Firefox\firefox.exe"
    $fresh = New-FirefoxProfile
    foreach ($visit in @(
        @($chrome, ($common + "--user-data-dir=$env:TEMP\one" + $shop)), @($edge, ($common + "--user-data-dir=$env:TEMP\two" + $shop)), @($firefox, @('-profile', $fresh, $shop)))) {
        $file = [IO.Path]::GetFileNameWithoutExtension($visit[0])
        Start-Process $visit[0] -ArgumentList $visit[1]
        Wait-For { (Get-Process -Id ([Seen]::InFront()) -ErrorAction SilentlyContinue).ProcessName -eq $file } 40 | Out-Null
        $took = Wait-For { (Get-Title) -like 'Site blocked*' } 40
        Save-Screen "site-$file.png"
        $facts["$file-took"] = $took
        $facts["$file-title"] = Get-Title
        $checks["$file leaves a blocked site"] = $null -ne $took
        if ($file -ne 'chrome') { Get-Process $file -ErrorAction SilentlyContinue | Stop-Process -Force; Start-Sleep -Seconds 1 }
    }

    # Words on the screen, the warning, and its answer. Their clip never shows the minute in which monitoring began, so
    # there have to be 30 seconds after that one.
    $rest = ($begun.AddSeconds(60 - $begun.Second + 35) - (Get-Date)).TotalSeconds
    if ($rest -gt 0) { Start-Sleep -Seconds ([Math]::Ceiling($rest)) }
    Start-Process $chrome -ArgumentList ($common + "--user-data-dir=$env:TEMP\one" + 'http://localhost:8099/prices.html')
    $heads = "DayDesk $([char]0xB7) Heads up"
    $facts.warnedIn = Wait-For { Get-Window $heads } 40
    $warning = Get-OpenWindow $heads
    Save-Screen 'warning.png'
    $facts.warning = @(Get-WindowTexts $warning)
    $checks['the warning has its words'] = ($facts.warning -join '|') -match "This isn't allowed here at this time under your company's rules\." -and ($facts.warning -join '|') -match 'OK, closing it'
    Press-Button $warning 'This is for work'
    $reason = Get-OpenWindow 'Why is this for work?'
    # Nobody types before the cursor is in the box. On a slow machine that took more than a second once, and the first word was lost.
    $ready = Wait-For {
        $at = [System.Windows.Automation.AutomationElement]::FocusedElement
        $at -and $at.Current.ProcessId -eq $reason.Current.ProcessId -and $at.Current.ControlType -in [System.Windows.Automation.ControlType]::Edit, [System.Windows.Automation.ControlType]::Document
    } 15
    if ($null -eq $ready) {
        $at = [System.Windows.Automation.AutomationElement]::FocusedElement
        throw "The box for the reason never had the cursor. In front: '$(Get-Title)' of $((Get-Process -Id ([Seen]::InFront()) -ErrorAction SilentlyContinue).ProcessName). The cursor: '$($at.Current.Name)', $($at.Current.ControlType.ProgrammaticName), process $($at.Current.ProcessId), and DayDesk's is $($reason.Current.ProcessId)."
    }
    [System.Windows.Forms.SendKeys]::SendWait('For the buyer')
    Start-Sleep -Milliseconds 500
    Save-Screen 'warning-reason.png'
    Press-Button (Get-OpenWindow 'Why is this for work?') 'Send'
    # What comes right after a fire that has just been sent goes with the next ones, 75 seconds later (RulesWait).
    Wait-For { @(Get-Uploads 'ruleAnswers').Count } 100 | Out-Null
    $facts.answers = @(Get-Uploads 'ruleAnswers')
    $checks['the answer goes to the site'] = $facts.answers.Count -eq 1 -and $facts.answers[0].note -eq 'For the buyer' -and $facts.answers[0].fire -eq @(Get-Fires 'word')[0].id
    Set-Clipboard 'The secret recipe of the house'
    Wait-For { @(Get-Fires 'copy').Count } 100 | Out-Null
    $checks['words that are copied fire, and are not in what is said of it'] = @(Get-Fires 'copy').Count -eq 1 -and -not @(Get-Fires 'copy')[0].what

    # Unsaved work is never lost. Notepad asks before it closes, but on Windows 11 it closes at once and keeps what was typed
    # by itself. So there a small program of the trial's own does the asking.
    $asks = 'notepad'
    $asksName = 'Notepad'
    if ((Get-CimInstance Win32_OperatingSystem).Caption -match 'Windows 11') {
        $asks = 'unsaved-letter'
        $asksName = 'Unsaved Letter'
        Add-Type -OutputType WindowsApplication -OutputAssembly "$OutFolder\$asks.exe" -ReferencedAssemblies System.Windows.Forms, System.Drawing @'
using System; using System.Windows.Forms;
[assembly: System.Reflection.AssemblyTitle("Unsaved Letter")]
static class UnsavedLetter {
    [STAThread] static void Main() {
        var window = new Form { Text = "Unsaved Letter", Width = 500, Height = 300 };
        window.Controls.Add(new TextBox { Multiline = true, Dock = DockStyle.Fill });
        window.FormClosing += (s, e) => e.Cancel = MessageBox.Show(window, "Do you want to save the changes?", "Unsaved Letter", MessageBoxButtons.YesNoCancel) == DialogResult.Cancel;
        Application.Run(window);
    }
}
'@
    }
    Set-Answer -Version 2 -Record $true -Interactive -Screenshots @{ everyMinutes = 60; blur = $false }
    Wait-ForSettings 2
    Start-Process charmap.exe
    Start-Sleep -Seconds 5
    $checks['when the rule goes, the app opens again'] = @(Get-Process charmap -ErrorAction SilentlyContinue).Count -eq 1
    Stop-Process -Name charmap
    Start-Process $(if ($asks -eq 'notepad') { 'notepad.exe' } else { "$OutFolder\$asks.exe" })
    $facts.asksInFront = Wait-For { (Get-Title) -like "*$asksName" } 30
    [System.Windows.Forms.SendKeys]::SendWait('Not saved yet')
    Set-Answer -Version 3 -Record $true -Interactive -Screenshots @{ everyMinutes = 60; blur = $false } -Rules @(
        @{ id = $rules.site; type = 'web'; minutes = 0; sites = @('127.0.0.1'); do = @{ block = $true } }
        @{ id = $rules.open; type = 'web'; minutes = 0; app = $asksName; do = @{ block = $true } })
    $facts.askedIn = Wait-For { Get-Window 'DayDesk' } 130
    Save-Screen 'app-unsaved.png'
    Wait-For { @(Get-Fires 'open').Count } 150 | Out-Null
    $facts.stillOpen = @(Get-Process $asks -ErrorAction SilentlyContinue).Count
    $checks['an app is never ended by force, and the site hears that it is open'] =
        $facts.stillOpen -ge 1 -and @(Get-Fires 'open').Count -eq 1 -and @(Get-Fires 'open')[0].block -eq 'failed'
    Stop-Process -Name $asks -ErrorAction SilentlyContinue

    # Background mode: the same without a word on the PC. One site closes only after a minute, and then stays closed.
    $slow = 'slow.test'
    Add-Content "$env:SystemRoot\System32\drivers\etc\hosts" "`r`n127.0.0.1 $slow"
    Set-Answer -Version 4 -Record $true -Screenshots @{ everyMinutes = 60; blur = $false } -Rules @(
        @{ id = $rules.site; type = 'web'; minutes = 0; sites = @('127.0.0.1'); do = @{ block = $true; warn = $true } }
        @{ id = $rules.later; type = 'web'; minutes = 1; sites = @($slow); do = @{ block = $true } })
    Wait-ForSettings 4
    $before = @(Get-Fires 'site').Count
    Start-Process $firefox -ArgumentList '-profile', $fresh, $shop
    Wait-For { (Get-Title) -like '*Mozilla Firefox' } 40 | Out-Null
    $facts.quietIn = Wait-For { @(Get-Fires 'site').Count -gt $before } 100
    Start-Sleep -Seconds 2
    Save-Screen 'site-background.png'
    $facts.quietTitle = Get-Title
    $checks['in Background mode the site goes without a word'] = $null -ne $facts.quietIn -and @(Get-Fires 'site')[-1].block -eq 'done' -and
        $facts.quietTitle -notmatch 'Shoe|blocked' -and -not (Get-Window 'DayDesk') -and -not (Get-Window $heads)
    Get-Process firefox -ErrorAction SilentlyContinue | Stop-Process -Force
    foreach ($time in 1, 2) {
        Start-Process $chrome -ArgumentList ($common + "--user-data-dir=$env:TEMP\one" + "http://${slow}:8099/stock.html")
        # Chrome is open already, and its window may stay behind another one. The minute counts from when it is in front.
        $facts["seen-$time"] = Wait-For {
            if ((Get-Title) -like 'Stock*' -or ($time -eq 2 -and (Get-Title) -like '*Google Chrome')) { return $true }
            (New-Object -ComObject WScript.Shell).AppActivate((Get-Process chrome | Where-Object { $_.MainWindowHandle -ne 0 } | Select-Object -First 1).Id) | Out-Null
            return $false
        } 40
        if ($time -eq 1) {
            $facts['later-1'] = Wait-For { (Get-Title) -notlike 'Stock*' } 100
            # The site hears of one try a minute for each rule (docs/device-messages.md), so the next one comes after it.
            Start-Sleep -Seconds 65
        }
        else {
            # If its minute began again, the page would still be there.
            Start-Sleep -Seconds 25
            $facts.secondVisit = Get-Title
        }
    }
    Wait-For { @(Get-Fires 'later').Count -ge 2 } 150 | Out-Null
    $facts.later = @(Get-Fires 'later' | ForEach-Object block)
    $checks['a site closes when its minute is over, and stays closed'] = ($facts.later -join ' ') -eq 'done again' -and $facts['later-1'] -gt 40 -and $facts.secondVisit -and $facts.secondVisit -notlike 'Stock*'

    # Without the site there is a page of the program's own.
    Set-Answer -Version 5 -Record $true -Interactive -Screenshots @{ everyMinutes = 60; blur = $false } -Rules @(
        @{ id = $rules.site; type = 'web'; minutes = 0; sites = @('127.0.0.1'); do = @{ block = $true } })
    Wait-ForSettings 5
    Stop-Process -Id $server.Id
    Start-Sleep -Seconds 75
    Start-Process $chrome -ArgumentList ($common + "--user-data-dir=$env:TEMP\one" + $shop)
    $facts.offlineTook = Wait-For { (Get-Title) -like 'Site blocked*' } 40
    Start-Sleep -Seconds 1
    Save-Screen 'site-offline.png'
    $facts.offlineTitle = Get-Title
    $checks['a blocked site has the same words without internet'] = $null -ne $facts.offlineTook
    Start-StandIn $StandIn $answers -KeepLog
    Wait-For { @(Get-Fires 'site').Count -ge 2 -and @(Get-Messages 'media-done').Count -ge 3 } 150 | Out-Null

    $facts.fires = @(Get-Uploads 'ruleFires')
    $checks['each fire has its site or its app, and how it went'] =
        @(Get-Fires 'site' | Where-Object { $_.what -eq '127.0.0.1' -and $_.block -eq 'done' }).Count -ge 2 -and
        @(Get-Fires 'app' | Where-Object { $_.what -eq 'Character Map' -and $_.block -eq 'done' }).Count -eq 1
    $checks['no browser is taken for one that hides its site'] = @($facts.fires | Where-Object block -eq 'unseen').Count -eq 0
    $checks['fires come alone in their batch'] = @(Get-Messages 'upload-batch' | Where-Object { $_.body.ruleFires -and ($_.body.minutes -or $_.body.apps -or $_.body.clipboard) }).Count -eq 0
    $facts.pictures = @(Get-Messages 'upload-link' | ForEach-Object { "$($_.body.reason) $($_.body.fire)" })
    $checks['the picture of a rule names what it is for'] = @(Get-Messages 'upload-link' | Where-Object { $_.body.reason -eq 'rule' -and $_.body.fire -eq @(Get-Fires 'app')[0].id }).Count -eq 1
    $clips = @(Get-Messages 'clip-link')
    $facts.clips = @($clips | ForEach-Object body)
    # A minute, and the half minute before the words were read. On a slow machine their page can be out of sight for a minute
    # and come back, and that is another fire with a clip of its own.
    $checks['so does its clip, which opens with the half minute before'] = $clips.Count -ge 1 -and $clips.Count -le @(Get-Fires 'word').Count -and @($clips.body.fire | Sort-Object -Unique).Count -eq $clips.Count -and
        -not @($clips.body.fire | Where-Object { $_ -notin @(Get-Fires 'word').id }) -and $clips[0].body.fire -eq @(Get-Fires 'word')[0].id -and $clips[0].body.screen -eq 1 -and $clips[0].body.seconds -ge 80
    $checks['the words themselves are nowhere, nor is the reason in the log'] = -not ($facts.fires | ConvertTo-Json | Select-String -Pattern 'recipe|price') -and
        -not (Get-ChildItem "$dataFolder\program.log" -ErrorAction SilentlyContinue | Select-String -Pattern 'recipe|price|buyer')

    # The last one, because nobody can unlock this machine again.
    $lock = [guid]::NewGuid()
    Set-Answer -Version 5 -Record $true -Interactive -Screenshots @{ everyMinutes = 60; blur = $false } -Commands @(@{ name = 'rule'; id = $lock; type = 'late'; do = @{ lock = $true } })
    $facts.lockedIn = Wait-For { [Seen]::InFront() -eq 0 -or (Get-Process -Id ([Seen]::InFront()) -ErrorAction SilentlyContinue).ProcessName -eq 'LockApp' } 130
    $checks['what the site judged can lock Windows'] = $null -ne $facts.lockedIn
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
    if ($server) { Stop-Process -Id $server.Id -ErrorAction SilentlyContinue }
    if ($pages) { Stop-Process -Id $pages.Id -ErrorAction SilentlyContinue }
    Write-Verdict
}
