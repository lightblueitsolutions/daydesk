# M5 trial: screenshots and recordings of a real desktop. For a throwaway machine only.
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
$company = 'Trial Company Private Limited'
$title = 'This PC is monitored'
$chrome = "$env:ProgramFiles\Google\Chrome\Application\chrome.exe"
$sharp = @{ everyMinutes = 15; blur = $false }
$blurred = @{ everyMinutes = 15; blur = $true }

function New-Shot([string] $Id) { @{ name = 'capture_now'; id = $Id; screen = 1 } }
function New-Clip([string] $Id, [int] $Seconds, [bool] $Stop = $false) { @{ name = 'record'; id = $Id; screen = 1; seconds = $Seconds; stop = $Stop } }
function Get-Asked([string] $Address, [string] $Id) { @(Get-Messages $Address | ForEach-Object { $_.body } | Where-Object { $_.id -eq $Id }) }
function Wait-Saved([string] $Id, [int] $Seconds) { $null -ne (Wait-For { @(Get-Asked 'media-done' $Id).Count -gt 0 } $Seconds) }
# An update starts the program again, and then it asks at once.
function Update-Now { Start-Process $Setup -ArgumentList '--quiet', '--server', 'http://localhost:5080' -Wait }
# Chrome opens the file as the site's viewers do, says what it is, and makes a picture for whoever checks this trial.
function Show-File([string] $Name, [string] $Picture) {
    $page = Join-Path $OutFolder "$Picture.html"
    if ($Name -like '*.mp4') {
        $facts["$Picture.bytes"] = (Get-Item (Join-Path $files $Name)).Length
        Set-Content $page "<body style='margin:0'><video id=v muted src='files/$Name'></video><p id=p></p><script>v.onloadedmetadata=()=>{v.currentTime=v.duration-1};v.onseeked=()=>{p.textContent='film '+v.videoWidth+'x'+v.videoHeight+' '+v.duration.toFixed(1)+' s';document.title=p.textContent};v.onerror=()=>{p.textContent='film error '+v.error.message}</script>"
    }
    else {
        Set-Content $page "<body style='margin:0'><img id=v src='files/$Name'><p id=p></p><script>onload=()=>{p.textContent='picture '+v.naturalWidth+'x'+v.naturalHeight}</script>"
    }
    $address = 'file:///' + $page.Replace('\', '/')
    $common = '--headless=new', '--no-first-run', '--allow-file-access-from-files', "--user-data-dir=`"$env:TEMP\viewer`"", '--virtual-time-budget=8000', '--window-size=1100,900'
    Start-Process $chrome -ArgumentList ($common + "--screenshot=`"$(Join-Path $OutFolder "$Picture.png")`"" + "`"$address`"") -Wait -WindowStyle Hidden
    $dom = Join-Path $OutFolder "$Picture.txt"
    Start-Process $chrome -ArgumentList ($common + '--dump-dom' + "`"$address`"") -Wait -WindowStyle Hidden -RedirectStandardOutput $dom
    $said = [regex]::Match((Get-Content $dom -Raw), '<p id="p">([^<]*)</p>').Groups[1].Value
    $facts[$Picture] = $said
    return $said
}

try {
    if (Get-Service $service -ErrorAction SilentlyContinue) { throw 'DayDesk is already on this machine.' }
    $one, $two, $three, $four, $five, $six, $seven = 1..7 | ForEach-Object { "00000000-0000-4000-8000-00000000000$_" }
    Set-Answer -Version 1 -Record $true -Screenshots $sharp -Commands @((New-Shot $one), (New-Clip $two 8))
    Start-StandIn $StandIn $answers
    $text = Join-Path $OutFolder 'letter.txt'
    Set-Content $text ((1..40 | ForEach-Object { "Line $_ of a made-up letter about shipping bill 77120" }) -join "`r`n")
    Start-Process notepad.exe -ArgumentList "`"$text`""
    Start-Process $Setup -ArgumentList '--quiet', '--code', 'DEMO-ENROL-CODE', '--server', 'http://localhost:5080' -Wait
    Wait-For { Get-Window $title } 60 | Out-Null
    Start-Sleep -Seconds 10
    $checks['before the notice is confirmed there is no picture'] = -not (Get-ChildItem $files) -and -not (Get-ChildItem "$dataFolder\waiting-pictures" -ErrorAction SilentlyContinue)
    Press-Button (Get-Window $title) 'I have read this'

    $facts.firstPictureAfter = Wait-For { @(Get-Messages 'upload-link' | Where-Object { $_.body.reason -eq 'schedule' }).Count -gt 0 } 60
    $checks['the first picture comes by itself'] = $null -ne $facts.firstPictureAfter
    $checks['a picture that was asked for comes'] = Wait-Saved $one 60
    $shot = @(Get-Asked 'upload-link' $one)[0]
    $checks['it says which screen, when and why'] = $shot.reason -eq 'on_demand' -and $shot.screen -eq 1 -and -not $shot.blurred -and
        [math]::Abs(([datetimeoffset]::UtcNow - [datetimeoffset]$shot.at).TotalSeconds) -lt 90
    $facts.pictureBytes = $shot.bytes
    $checks['it is small enough'] = $shot.bytes -gt 5000 -and $shot.bytes -le 250000 -and $shot.smallBytes -le 100000
    $size = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
    $checks['it can be opened and is the whole screen'] = (Show-File "$one.webp" 'sharp') -eq "picture $($size.Width)x$($size.Height)"
    $checks['its small copy is 320 wide'] = (Show-File "$one-small.webp" 'small') -like 'picture 320x*'

    $checks['a clip that was asked for comes'] = Wait-Saved $two 60
    $clip = @(Get-Asked 'clip-link' $two)[0]
    $facts.clipSeconds = $clip.seconds
    $checks['it is as long as was asked'] = $clip.seconds -ge 7 -and $clip.seconds -le 9
    $film = Show-File "$two.mp4" 'film'
    $checks['Chrome plays it, whole and with the right length'] = $film -match "^film $($size.Width)x$($size.Height) (7\.[5-9]|8\.[0-5]) s$"

    # Someone presses Stop.
    Set-Answer -Version 1 -Record $true -Screenshots $sharp -Commands @((New-Clip $three 300))
    Update-Now
    Start-Sleep -Seconds 12
    Set-Answer -Version 1 -Record $true -Screenshots $sharp -Commands @((New-Clip $three 300 $true))
    $checks['a stopped clip comes too'] = Wait-Saved $three 90
    $facts.stoppedSeconds = @(Get-Asked 'clip-link' $three)[0].seconds
    $checks['and is shorter'] = $facts.stoppedSeconds -ge 5 -and $facts.stoppedSeconds -le 80

    # Blurred: also what is asked for.
    Set-Answer -Version 2 -Record $true -Screenshots $blurred -Commands @((New-Shot $four), (New-Clip $five 5))
    Update-Now
    $checks['with blur on, both come'] = (Wait-Saved $four 60) -and (Wait-Saved $five 60)
    $checks['and say so'] = @(Get-Asked 'upload-link' $four)[0].blurred -eq $true
    Show-File "$four.webp" 'blurred' | Out-Null
    Show-File "$five.mp4" 'blurred-film' | Out-Null
    $checks['nothing waits once it was sent'] = $null -ne (Wait-For { -not (Get-ChildItem "$dataFolder\waiting-pictures" -File -Recurse -ErrorAction SilentlyContinue) } 20)

    # Screenshots are off.
    Set-Answer -Version 3 -Record $true -Commands @((New-Shot $six), (New-Clip $seven 5))
    $before = @(Get-Messages 'upload-link').Count
    Update-Now
    Start-Sleep -Seconds 30
    $checks['with screenshots off there is none, and no clip'] = @(Get-Messages 'upload-link').Count -eq $before -and -not (Get-Asked 'clip-link' $seven)

    $sent = @(Get-Content $log -Encoding UTF8 | ConvertFrom-Json | Where-Object { $_.path -eq '/files' })
    $checks['the file store never sees the key of the PC'] = $sent.Count -ge 8 -and -not ($sent | Where-Object { $_.showedTheKey })
    $checks['files say what they are'] = -not ($sent | Where-Object { $_.type -ne $(if ($_.name -like '*.mp4') { 'video/mp4' } else { 'image/webp' }) })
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
