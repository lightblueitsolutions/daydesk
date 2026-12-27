# M3 and M18 trial with two browsers that aren't Chrome, Edge or Firefox: their sites, their private window, and a blocked
# site. One is Ulaa, which is fetched from its maker, so this trial stands apart from those that a release waits for. The
# other is one that DayDesk has never heard of, and that is installed while it runs. For a throwaway machine only.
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

# The parts of a browser's window by the names that its maker gave them, to see where it keeps its address.
Add-Type -ReferencedAssemblies UIAutomationClient, UIAutomationTypes, WindowsBase @'
using System; using System.Collections.Generic; using System.Windows.Automation;
public static class Parts {
    public static string[] Of(IntPtr window) {
        var found = new List<string>(); var next = new Queue<AutomationElement>(); next.Enqueue(AutomationElement.FromHandle(window));
        for (int seen = 0; seen < 800 && next.Count > 0; seen++) {
            var part = next.Dequeue();
            try {
                if (part.Current.ControlType == ControlType.Document) continue;
                object value; var text = part.TryGetCurrentPattern(ValuePattern.Pattern, out value) ? ((ValuePattern)value).Current.Value : "";
                var line = part.Current.ClassName + " | " + part.Current.Name + " | " + text;
                if (part.Current.ClassName.Length > 0 && !found.Contains(line)) found.Add(line);
                for (var inside = TreeWalker.RawViewWalker.GetFirstChild(part); inside != null; inside = TreeWalker.RawViewWalker.GetNextSibling(inside)) next.Enqueue(inside);
            } catch (ElementNotAvailableException) { }
        }
        return found.ToArray();
    }
}
'@
function Get-Front { Get-Process -Id ([Hands]::InFront()) -ErrorAction SilentlyContinue }
function Close-Browser([string] $File) { Get-Process $File -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue; Start-Sleep -Seconds 2 }

# A private window first, then a normal one, then the shop, which is blocked. Each browser has its own page numbers.
function Try-Browser([string] $Program, [string] $Number) {
    $file = [IO.Path]::GetFileNameWithoutExtension($Program)
    $common = '--no-first-run', '--no-default-browser-check', "--user-data-dir=$env:TEMP\$file"
    foreach ($visit in @(
        @('private', ($common + '--incognito' + "http://localhost:8099/quiet.html?$Number"), 'Kept to myself'), @('normal', ($common + "http://localhost:8099/bill.html?$Number"), 'Shipping bill'))) {
        Start-Process $Program -ArgumentList $visit[1]
        $facts["$file-$($visit[0])-took"] = Wait-For { (Get-Front).ProcessName -eq $file -and (Get-Front).MainWindowTitle -match $visit[2] } 90
        Start-Sleep -Seconds 12
        Save-Screen "$file-$($visit[0]).png"
        $front = Get-Front
        $facts["$file-$($visit[0])-title"] = "$($front.ProcessName) | $($front.MainWindowTitle)"
        # Only to look at, so a window that can't be read ends nothing.
        try { $facts["$file-$($visit[0])-parts"] = @([Parts]::Of($front.MainWindowHandle) | Select-Object -First 60) } catch { $facts["$file-$($visit[0])-parts"] = "$_" }
    }
    $before = @(Get-Uploads 'ruleFires').Count
    # DayDesk tells of a rule's blocked tries once a minute, so the second browser waits until that is over.
    if ($before) { Start-Sleep -Seconds 65 }
    Start-Process $Program -ArgumentList ($common + 'http://127.0.0.1:8099/shop.html')
    $took = Wait-For { (Get-Front).ProcessName -eq $file -and (Get-Front).MainWindowTitle -like 'Site blocked*' } 60
    Start-Sleep -Seconds 1
    Save-Screen "$file-blocked.png"
    $facts["$file-blockedIn"] = $took
    $facts["$file-afterBlock"] = "$((Get-Front).ProcessName) | $((Get-Front).MainWindowTitle)"
    $checks["$file leaves a blocked site"] = $null -ne $took
    # They are sent at most once in 75 seconds.
    $facts["$file-told"] = Wait-For { @(Get-Uploads 'ruleFires').Count -gt $before } 160
    $checks["$file's block reaches the site"] = @(Get-Uploads 'ruleFires' | Select-Object -Skip $before | Where-Object { $_.rule -eq $rule -and $_.block -eq 'done' }).Count -ge 1
    Close-Browser $file
}

try {
    if (Get-Service $service -ErrorAction SilentlyContinue) { throw 'DayDesk is already on this machine.' }
    $places = "$env:ProgramFiles\Zoho\Ulaa\Application\ulaa.exe", "$env:LOCALAPPDATA\Zoho\Ulaa\Application\ulaa.exe"
    $facts.foundAfter = Wait-For { @($places | Where-Object { Test-Path $_ }).Count } 240
    $ulaa = @($places | Where-Object { Test-Path $_ })[0]
    if (-not $ulaa) { throw 'Ulaa is not on this machine.' }
    $about = (Get-Item $ulaa).VersionInfo
    $facts.ulaa = "$ulaa | $($about.FileDescription) | $($about.ProductName) | $($about.FileVersion)"
    $facts.listed = @('HKLM:', 'HKCU:' | ForEach-Object { Get-ChildItem "$_\SOFTWARE\Clients\StartMenuInternet" -ErrorAction SilentlyContinue } | ForEach-Object Name)
    # It may open by itself after it was installed.
    Start-Sleep -Seconds 10
    Close-Browser ulaa

    $web = Join-Path $OutFolder 'web'
    New-Item -ItemType Directory -Force $web | Out-Null
    Set-Content (Join-Path $web 'bill.html') '<title>Shipping bill 77120</title><h1>A made-up page</h1>'
    Set-Content (Join-Path $web 'quiet.html') '<title>Kept to myself</title><h1>Another made-up page</h1>'
    Set-Content (Join-Path $web 'shop.html') '<title>Shoe shop</title><h1>A made-up shop</h1>'
    $pages = Start-Process python -ArgumentList '-m', 'http.server', '8099', '--bind', '127.0.0.1', '--directory', "`"$web`"" -PassThru -WindowStyle Hidden
    # The shop is at 127.0.0.1. What stands for DayDesk is at localhost, and is never blocked.
    $rule = [guid]::NewGuid()
    Set-Answer -Version 1 -Record $true -Interactive -Rules @(@{ id = $rule; type = 'web'; minutes = 0; sites = @('127.0.0.1'); do = @{ block = $true } })
    Start-StandIn $StandIn $answers
    Start-Process $Setup -ArgumentList '--quiet', '--code', 'DEMO-ENROL-CODE', '--server', 'http://localhost:5080' -Wait
    Wait-For { Get-Window $title } 60 | Out-Null
    Press-Button (Get-OpenWindow $title) 'I have read this'
    Wait-For { @(Get-Uploads 'notices').Count -gt 0 } 20 | Out-Null
    Start-Sleep -Seconds 5

    Try-Browser $ulaa '1001'

    # Chrome under another name, written into Windows' list of browsers only now.
    $other = Join-Path $env:TEMP 'newcomer-app'
    Copy-Item "$env:ProgramFiles\Google\Chrome\Application" $other -Recurse
    Rename-Item (Join-Path $other 'chrome.exe') 'newcomer.exe'
    $entry = 'HKCU:\SOFTWARE\Clients\StartMenuInternet\Newcomer\shell\open\command'
    New-Item $entry -Force | Out-Null
    Set-Item $entry "`"$(Join-Path $other 'newcomer.exe')`""
    Try-Browser (Join-Path $other 'newcomer.exe') '2002'
    Send-Now

    $facts.apps = @(Get-Uploads 'apps' | ForEach-Object { "$($_.app) | $($_.title) | $($_.address) | $($_.privateWindow)" })
    $facts.fires = @(Get-Uploads 'ruleFires')
    foreach ($one in @(@('Ulaa', '1001'), @('the unknown browser', '2002'))) {
        $here = @(Get-Uploads 'apps' | Where-Object { $_.address -match "\?$($one[1])" })
        $checks["$($one[0]) shows the page and its address"] = @($here | Where-Object { $_.title -match 'Shipping bill' -and $_.address -match 'bill\.html' -and -not $_.privateWindow }).Count -ge 1
        $private = @($here | Where-Object { $_.address -match 'quiet\.html' })
        $checks["$($one[0]) in private shows its address and never a title"] = $private.Count -ge 1 -and @($private | Where-Object { -not $_.privateWindow -or $_.title }).Count -eq 0
    }
    $checks['Ulaa goes by its own name'] = @(Get-Uploads 'apps' | Where-Object { $_.app -eq 'Ulaa' }).Count -ge 1
    $checks['the title of a private page is nowhere'] = -not (Select-String -Path $log -Pattern 'Kept to myself')
    $checks['no browser is taken for one that hides its sites'] = @($facts.fires | Where-Object block -eq 'unseen').Count -eq 0
}
catch {
    $checks["stopped early: $_ $($_.ScriptStackTrace)"] = $false
    Save-Screen 'stopped.png'
}
finally {
    $ErrorActionPreference = 'Continue'
    Copy-Item "$dataFolder\program.log" $OutFolder -ErrorAction SilentlyContinue
    Close-Browser ulaa
    Close-Browser newcomer
    $left = Remove-Program
    Remove-Item 'HKCU:\SOFTWARE\Clients\StartMenuInternet\Newcomer' -Recurse -ErrorAction SilentlyContinue
    $checks["nothing stays behind $left"] = -not $left
    if ($server) { Stop-Process -Id $server.Id -ErrorAction SilentlyContinue }
    if ($pages) { Stop-Process -Id $pages.Id -ErrorAction SilentlyContinue }
    Write-Verdict
}
