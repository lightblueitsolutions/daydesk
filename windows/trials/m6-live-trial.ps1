# M6 trial: watching a real desktop live, in real browsers. For a throwaway machine only.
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
$files = Join-Path $OutFolder 'files'
$site = 'http://localhost:5080'
$company = 'Trial Company Private Limited'
$title = 'This computer is monitored'
$sharp = @{ everyMinutes = 15; blur = $false }
$size = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds

function Get-Said([string] $Name) { @(Get-Content $log -Encoding UTF8 | ConvertFrom-Json | Where-Object { $_.path -eq '/viewer/said' -and $_.body.name -eq $Name } | ForEach-Object { $_.body }) }
function Send-Viewer([string] $What) { Invoke-RestMethod "$site/viewer/$What" -Method Post -Body '' | Out-Null }
function Start-Viewer([string] $Name, [string] $Browser, [string] $Page = "$site/viewer?name=$Name") {
    $folder = "$env:TEMP\live-$Name"
    if ($Browser -like '*firefox*') {
        New-Item -ItemType Directory -Force $folder | Out-Null
        Set-Content "$folder\user.js" 'user_pref("browser.aboutwelcome.enabled", false); user_pref("datareporting.policy.dataSubmissionEnabled", false); user_pref("browser.shell.checkDefaultBrowser", false);'
        # Firefox takes its own address from the network over which the page came: IPv4 or IPv6. "localhost" is both, and these
        # machines have no internet over IPv6, so with that name it now and then had no address and no picture. It notes why.
        $page = $page -replace '//localhost:', '//127.0.0.1:'
        New-Item -ItemType Directory -Force "$folder-notes" | Out-Null
        ($env:MOZ_LOG, $env:MOZ_LOG_FILE) = 'timestamp,mtransport:5,nicer:5,signaling:4,nsNotifyAddr:5', "$folder-notes\firefox"
        $opened = Start-Process $Browser -PassThru -ArgumentList '-no-remote', '-profile', "`"$folder`"", '-new-window', "`"$page`""
        ($env:MOZ_LOG, $env:MOZ_LOG_FILE) = $null, $null
        return $opened
    }
    return Start-Process $Browser -PassThru -ArgumentList '--no-first-run', '--no-default-browser-check', "--user-data-dir=`"$folder`"", "--app=`"$page`""
}
function Stop-Viewer($Viewer) { if ($Viewer -and -not $Viewer.HasExited) { $Viewer.CloseMainWindow() | Out-Null; if (-not $Viewer.WaitForExit(8000)) { Stop-Process -Id $Viewer.Id -Force -ErrorAction SilentlyContinue } } }

try {
    if (Get-Service $service -ErrorAction SilentlyContinue) { throw 'DayDesk is already on this machine.' }
    $browsers = [ordered]@{
        chrome = "$env:ProgramFiles\Google\Chrome\Application\chrome.exe"
        edge = "${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe"
        firefox = "$env:ProgramFiles\Mozilla Firefox\firefox.exe"
    }
    Set-Answer -Version 1 -Record $true -Screenshots $sharp
    Start-StandIn $StandIn $answers
    Start-Process $Setup -ArgumentList '--quiet', '--code', 'DEMO-ENROL-CODE', '--server', $site -Wait
    $rule = @(Get-NetFirewallRule -DisplayName 'DayDesk Device Manager' -ErrorAction SilentlyContinue)
    $facts.firewallRules = $rule.Count
    $checks['Windows lets nobody call the program from outside'] = $rule.Count -eq 1 -and "$($rule[0].Direction) $($rule[0].Action) $($rule[0].Enabled)" -eq 'Inbound Block True'
    Wait-For { Get-Window $title } 60 | Out-Null

    $first = Start-Viewer 'firefox' $browsers.firefox 'about:blank'

    # Nobody sees anything before the person has read the notice.
    $early = Start-Viewer 'early' $browsers.chrome
    $checks['before the notice is confirmed the viewer sees nothing'] = $null -ne (Wait-For { (Get-Said 'early').refused -eq 'notice' } 90)
    Stop-Viewer $early
    Press-Button (Get-OpenWindow $title) 'I have read this'
    Start-Sleep -Seconds 5

    foreach ($name in $browsers.Keys) {
        if ($name -eq 'firefox') {
            # Firefox fetches its H.264 part from the internet some time after its first start: 20 seconds once, over 3 minutes another time.
            # Until then the site shows it pictures. Nothing else about it is different from what people have.
            $part = "$env:TEMP\live-firefox\gmp-gmpopenh264\*\gmpopenh264.dll"
            $facts['firefox.partAfter'] = Wait-For { Test-Path $part } 400
            $checks['Firefox has fetched its H.264 part'] = $null -ne $facts['firefox.partAfter']
            Stop-Viewer $first
        }
        $viewer = Start-Viewer $name $browsers[$name]
        Wait-For { @(Get-Said $name).Count -gt 0 } 200 | Out-Null
        # A viewer asks twice: at the beginning and when the password is renewed.
        $asked = @(Get-Content $log -Encoding UTF8 | ConvertFrom-Json | Where-Object { $_.path -eq '/viewer/offer' })
        $checkIns = @(Get-Messages 'check-in' | Where-Object { $asked.Count -ge 2 -and $_.at -ge $asked[-2].at }).Count
        $facts["$name.checkIns"] = $checkIns
        $saw = @(Get-Said $name)[0]
        $facts[$name] = $saw
        Save-Screen "live-$name.png"
        $checks["$name shows the whole screen as video"] = $saw.shows -and $saw.width -eq $size.Width -and $saw.height -eq $size.Height
        $checks["$name woke the computer, which answered at once"] = $saw.answeredAfter -gt 0 -and $saw.answeredAfter -lt 9000
        $checks["$name goes on after a new password"] = $saw.state -eq 'connected' -and $saw.decoded[3] - $saw.decoded[2] -ge 10
        $checks["the computer checks in every 5 seconds while $name watches"] = $checkIns -ge 3
        if ($name -eq 'chrome') {
            $helper = Get-Helper | Select-Object -First 1
            $before = (Get-Process -Id $helper.ProcessId).TotalProcessorTime.TotalSeconds
            Start-Sleep -Seconds 5
            $process = Get-Process -Id $helper.ProcessId
            $facts.processorsUsed = [math]::Round(($process.TotalProcessorTime.TotalSeconds - $before) / 5, 2)
            $facts.memoryMb = [math]::Round($process.WorkingSet64 / 1MB)
        }
        $facts["$name.pageCameTo"] = @(Get-Content $log -Encoding UTF8 | ConvertFrom-Json | Where-Object { $_.path -like '/viewer*' } | Select-Object -Last 1 | ForEach-Object { $_.cameTo })
        # A few from a good run too: only beside those does one see what was different.
        if ($name -eq 'firefox') {
            $most = if ($saw.shows) { 60 } else { 400 }
            $facts['firefox.notes'] = @(foreach ($file in Get-ChildItem "$env:TEMP\live-firefox-notes") {
                    "$($file.Name), $($file.Length)"
                    Get-Content $file.FullName | Where-Object { $_ -match '/nicer |ICE|addr|interface|default|gather|fail|nsNotifyAddr|error' -and $_ -notmatch 'RTCP RR Packet|registry/(DEBUG|INFO)' } | Select-Object -First $most | ForEach-Object { "$_".Substring(0, [Math]::Min(300, $_.Length)) }
                })
        }
        Send-Viewer 'end'
        $facts["$name.stopsAfter"] = Wait-For { @(Get-Said $name | Where-Object { $_.stopped }).Count -gt 0 } 20
        $checks["$name sees nothing more once it has ended"] = $null -ne $facts["$name.stopsAfter"]
        Stop-Viewer $viewer
    }

    # Fresh screenshots, for a network that lets no video through.
    Send-Viewer 'pictures'
    $fresh = Join-Path $files 'live-1.webp'
    $checks['a fresh screenshot comes at once'] = $null -ne (Wait-For { Test-Path $fresh } 15)
    $from = @(Get-Messages 'live-pictures').Count
    Start-Sleep -Seconds 15
    $rounds = @(Get-Messages 'live-pictures')
    $facts.picturesIn15Seconds = $rounds.Count - $from
    $checks['and then every 2 to 3 seconds'] = $facts.picturesIn15Seconds -ge 5 -and $facts.picturesIn15Seconds -le 8
    $checks['the site hears which ones have arrived'] = @($rounds[-1].body.sent).Count -eq 1 -and $rounds[-1].body.sent[0].screen -eq 1
    Send-Viewer 'end'
    Start-Sleep -Seconds 8
    $from = @(Get-Messages 'live-pictures').Count
    Start-Sleep -Seconds 6
    $checks['and none once it has ended'] = @(Get-Messages 'live-pictures').Count -eq $from
    $checks['nothing of it stays on the PC'] = -not (Get-ChildItem "$dataFolder\waiting-pictures" -File -Recurse -ErrorAction SilentlyContinue)
}
catch {
    $checks["stopped early: $_ $($_.ScriptStackTrace)"] = $false
}
finally {
    $ErrorActionPreference = 'Continue'
    Copy-Item "$dataFolder\program.log" $OutFolder -ErrorAction SilentlyContinue
    Get-Content "$OutFolder\program.log" -ErrorAction SilentlyContinue | Select-Object -Last 30
    $left = Remove-Program
    $checks["nothing stays behind $left"] = -not $left
    if ($server) { Stop-Process -Id $server.Id -ErrorAction SilentlyContinue }
    Write-Verdict
}
