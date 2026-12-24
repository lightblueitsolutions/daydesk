param([switch] $Tries)
$ErrorActionPreference = 'Continue'
Get-CimInstance Win32_OperatingSystem | Select-Object Caption, BuildNumber, OSArchitecture | Format-List
"user $env:USERNAME, interactive $([Environment]::UserInteractive), session $((Get-Process -Id $PID).SessionId)"
query session
Get-Process explorer -ErrorAction SilentlyContinue | Select-Object Id, SessionId
foreach ($path in "$env:ProgramFiles\Google\Chrome\Application\chrome.exe", "${env:ProgramFiles(x86)}\Google\Chrome\Application\chrome.exe", "${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe", "$env:ProgramFiles\Mozilla Firefox\firefox.exe") { "$path $(Test-Path $path)" }
Get-Printer -ErrorAction SilentlyContinue | Select-Object Name, DriverName | Format-Table
Add-Type -AssemblyName System.Windows.Forms; "screen $([Windows.Forms.Screen]::PrimaryScreen.Bounds)"
"dotnet framework powershell $($PSVersionTable.PSVersion)"
Get-MpComputerStatus -ErrorAction SilentlyContinue | Select-Object AMServiceEnabled, AntivirusEnabled, RealTimeProtectionEnabled, IsTamperProtected | Format-List
if (-not $Tries) { exit 0 }
'--- Defender on'
Get-MpPreference | Select-Object DisableRealtimeMonitoring, ExclusionPath | Format-List
Set-MpPreference -DisableRealtimeMonitoring $false; Get-MpPreference | ForEach-Object { $_.ExclusionPath } | ForEach-Object { Remove-MpPreference -ExclusionPath $_ }
Start-Sleep 10
Get-MpComputerStatus | Select-Object AMServiceEnabled, AntivirusEnabled, RealTimeProtectionEnabled, BehaviorMonitorEnabled | Format-List
Get-MpPreference | Select-Object DisableRealtimeMonitoring, ExclusionPath | Format-List
'--- A second person, signed in through Remote Desktop to this same machine'
$word = [Guid]::NewGuid().ToString('N').Substring(0, 10) + 'aA1!'
net user second $word /add | Out-Null
net localgroup 'Remote Desktop Users' second /add | Out-Null
Set-ItemProperty 'HKLM:\SYSTEM\CurrentControlSet\Control\Terminal Server' fDenyTSConnections 0
Set-ItemProperty 'HKLM:\SYSTEM\CurrentControlSet\Control\Terminal Server\WinStations\RDP-Tcp' UserAuthentication 0
Get-Service TermService | Format-Table
Start-Service TermService
New-Item 'HKCU:\Software\Microsoft\Terminal Server Client' -Force | Out-Null
Set-ItemProperty 'HKCU:\Software\Microsoft\Terminal Server Client' AuthenticationLevelOverride 0 -Type DWord
cmdkey /generic:TERMSRV/127.0.0.2 /user:second /pass:$word | Out-Null
Start-Process mstsc.exe -ArgumentList '/v:127.0.0.2', '/w:1024', '/h:768'
foreach ($i in 1..12) { Start-Sleep 5; query session; if ((query session) -match 'second') { break } }
Start-Sleep 20
Get-CimInstance Win32_Process -Filter "Name='explorer.exe'" | Select-Object ProcessId, SessionId
Get-Process | Where-Object MainWindowTitle | Select-Object ProcessName, MainWindowTitle, SessionId | Format-Table
exit 0
