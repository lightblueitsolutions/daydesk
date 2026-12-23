# Runs trials one after another on GitHub's throwaway machine, and stops at the first that doesn't pass.
param([Parameter(Mandatory)] [string[]] $Trials)
foreach ($trial in $Trials) {
    $folder = "$env:RUNNER_TEMP\trial\$trial"
    & "$PSScriptRoot\$trial-trial.ps1" -Setup "$env:RUNNER_TEMP\setup\DayDeskDeviceManager.exe" -StandIn "$env:RUNNER_TEMP\stand-in\StandInServer.exe" -OutFolder $folder
    $result = Get-Content "$folder\result.json" -Raw
    Write-Output "$trial $result"
    if (($result | ConvertFrom-Json).verdict -ne 'PASS') { exit 1 }
}
