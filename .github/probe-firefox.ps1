# Opens Firefox many times and writes down whether its offer has an address. Taken out again before the merge.
param([int] $Busy = 0)
$ErrorActionPreference = 'Continue'
. "$PSScriptRoot\..\windows\trials\shared.ps1"
$firefox = "$env:ProgramFiles\Mozilla Firefox\firefox.exe"
"Firefox $((Get-Item $firefox).VersionInfo.ProductVersion)"
Get-NetIPAddress | ForEach-Object { "$($_.IPAddress) $($_.InterfaceAlias) $($_.AddressState)" }
$work = "$env:RUNNER_TEMP\ff"; New-Item -ItemType Directory -Force $work | Out-Null
$page = @'
<!doctype html><title>probe</title><script>
const began = Date.now(), wait = (t) => new Promise((d) => setTimeout(d, t)), at = () => ((Date.now() - began) / 1000).toFixed(2);
const story = [];
const takesH264 = async () => { const t = new RTCPeerConnection(); t.addTransceiver('video', { direction: 'recvonly' }); const h = (await t.createOffer()).sdp.includes('H264/'); t.close(); return h; };
const one = async (name) => {
  const c = new RTCPeerConnection({ iceServers: [] }); c.addTransceiver('video', { direction: 'recvonly' });
  c.oniceconnectionstatechange = () => story.push(at() + ' ' + name + ' ice ' + c.iceConnectionState);
  c.onicegatheringstatechange = () => story.push(at() + ' ' + name + ' gathering ' + c.iceGatheringState);
  const offer = await c.createOffer();
  const found = new Promise((d) => { setTimeout(d, 2500); c.addEventListener('icecandidate', (e) => { story.push(at() + ' ' + name + ' way ' + (e.candidate ? e.candidate.candidate : 'end')); e.candidate === null && d(); }); });
  await c.setLocalDescription(offer); await found; await wait(300);
  const ways = c.localDescription.sdp.split('\r\n').filter((l) => l.startsWith('a=candidate:')).length;
  story.push(at() + ' ' + name + ' offer with ' + ways); return ways;
};
(async () => {
  for (const end = Date.now() + 60000; Date.now() < end && !(await takesH264()); await wait(100));
  story.push(at() + ' ready');
  const first = await one('A'); let next = null;
  if (!first) { next = [await one('B')]; await wait(1000); next.push(await one('C')); await wait(3000); next.push(await one('D')); }
  await fetch('/said', { method: 'POST', body: JSON.stringify({ first, next, story }) });
})().catch((e) => fetch('/said', { method: 'POST', body: JSON.stringify({ first: -1, story: [...story, String(e)] }) }));
</script>
'@
$listener = New-Object Net.HttpListener; $listener.Prefixes.Add('http://localhost:5080/'); $listener.Start()
function Read-Next([double] $Seconds) {
    $until = (Get-Date).AddSeconds($Seconds)
    while ((Get-Date) -lt $until) {
        if (-not $script:coming) { $script:coming = $listener.BeginGetContext($null, $null) }
        if (-not $coming.AsyncWaitHandle.WaitOne(500)) { continue }
        $c = $listener.EndGetContext($coming); $script:coming = $null
        $said = if ($c.Request.HttpMethod -eq 'POST') { (New-Object IO.StreamReader($c.Request.InputStream)).ReadToEnd() }
        $bytes = [Text.Encoding]::UTF8.GetBytes($(if ($c.Request.Url.AbsolutePath -eq '/viewer') { $page } else { '{}' }))
        $c.Response.ContentType = 'text/html; charset=utf-8'
        $c.Response.OutputStream.Write($bytes, 0, $bytes.Length); $c.Response.Close()
        if ($said) { return $said }
    }
}
function Close-Firefox { Get-Process firefox -ErrorAction SilentlyContinue | ForEach-Object { $_.CloseMainWindow() | Out-Null }; Start-Sleep 2; Get-Process firefox -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue; Start-Sleep 1 }
$base = "$work\base"; New-Item -ItemType Directory -Force $base | Out-Null
Set-Content "$base\user.js" 'user_pref("browser.aboutwelcome.enabled", false); user_pref("datareporting.policy.dataSubmissionEnabled", false); user_pref("browser.shell.checkDefaultBrowser", false);'
$busyOnes = @(); if ($Busy) { $busyOnes = 1..$Busy | ForEach-Object { Start-Process powershell -PassThru -WindowStyle Hidden -ArgumentList '-Command', 'while ($true) { 1 + 1 | Out-Null }' } }
$began = Get-Date; $bad = 0; $all = 0; $shown = 0
while (((Get-Date) - $began).TotalMinutes -lt 28) {
    $all++
    # As in the trial: a new person's first Firefox, closed once it has its H.264 part, and opened again with the page.
    $folder = "$work\p$all"; Copy-Item $base $folder -Recurse
    Start-Process $firefox -ArgumentList '-no-remote', '-profile', "`"$folder`"", '-new-window', 'about:blank'
    $part = Wait-For { Test-Path "$folder\gmp-gmpopenh264\*\gmpopenh264.dll" } 240
    Close-Firefox
    foreach ($again in 1..4) {
        $logs = "$work\log-$all-$again"; New-Item -ItemType Directory -Force $logs | Out-Null
        $env:MOZ_LOG = 'timestamp,mtransport:5,signaling:4,webrtc:0,nsNotifyAddr:5,nsHostResolver:0'; $env:MOZ_LOG_FILE = "$logs\ff"
        Start-Process $firefox -ArgumentList '-no-remote', '-profile', "`"$folder`"", '-new-window', 'http://localhost:5080/viewer'
        $said = Read-Next 90
        $env:MOZ_LOG = ''; $env:MOZ_LOG_FILE = ''
        Close-Firefox
        $seen = if ($said) { ($said | ConvertFrom-Json).first } else { 'nothing' }
        "RUN $all.$again part $part first $seen"
        if ($seen -ne 1 -and "$seen" -notmatch '^[1-9]') { $bad++; "BAD $said" } elseif ($all -eq 1) { "GOOD $said" }
        if (("$seen" -notmatch '^[1-9]' -and $shown -lt 4) -or ($all -eq 1 -and $again -eq 1)) {
            $shown++
            Get-ChildItem $logs | Sort-Object Length -Descending | ForEach-Object {
                "LOG $($_.Name) $($_.Length)"
                Get-Content $_.FullName | Where-Object { $_ -match 'ICE|addr|interface|default|mdns|gather|fail|nsNotifyAddr|error' } | Select-Object -First 220 | ForEach-Object { "  L " + $_.Substring(0, [Math]::Min(330, $_.Length)) }
            }
        }
        Remove-Item $logs -Recurse -Force -ErrorAction SilentlyContinue
    }
    Remove-Item $folder -Recurse -Force -ErrorAction SilentlyContinue
}
$busyOnes | Stop-Process -Force -ErrorAction SilentlyContinue
"TOTAL $all people, $bad without an address"
