# M13 trial: text on pictures and clips, and print jobs with the images of their pages. For a throwaway machine only.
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
$title = 'This computer is monitored'
$often = @{ everyMinutes = 15; blur = $false }
$printer = 'Trial printer'
$account = [Security.Principal.WindowsIdentity]::GetCurrent()
$fingerprint = -join ([Security.Cryptography.SHA256]::Create().ComputeHash([Text.Encoding]::UTF8.GetBytes($account.User.Value)) | ForEach-Object { $_.ToString('x2') })

function New-Shot([string] $Id) { @{ name = 'capture_now'; id = $Id; screen = 1 } }
function New-Clip([string] $Id, [int] $Seconds) { @{ name = 'record'; id = $Id; screen = 1; seconds = $Seconds; stop = $false } }
function Get-Done([string] $Id) { @(Get-Messages 'media-done' | ForEach-Object { $_.body } | Where-Object { $_.id -eq $Id }) }
function Get-Print([string] $Document) { @(Get-Uploads 'prints' | Where-Object { $_.document -eq $Document }) }
function Update-Now { Start-Process $Setup -ArgumentList '--quiet', '--server', 'http://localhost:5080' -Wait }
# As an app does it: each page has its number in large letters.
function Out-Printed([string] $Document, [int] $Pages, [int] $Copies = 1, [string] $File = '') {
    $script:page = 0
    $job = New-Object Drawing.Printing.PrintDocument
    $job.PrintController = New-Object Drawing.Printing.StandardPrintController
    $job.PrinterSettings.PrinterName = $printer
    $job.PrinterSettings.Copies = $Copies
    if ($File) { $job.PrinterSettings.PrintToFile = $true; $job.PrinterSettings.PrintFileName = $File }
    $job.DocumentName = $Document
    $job.add_PrintPage({
            param($from, $e)
            $script:page++
            $e.Graphics.DrawString("Page $script:page of $Document", (New-Object Drawing.Font 'Arial', 28), [Drawing.Brushes]::Black, 100, 150)
            $e.HasMorePages = $script:page -lt $Pages
        }.GetNewClosure())
    $job.Print()
    $job.Dispose()
}

try {
    if (Get-Service $service -ErrorAction SilentlyContinue) { throw 'DayDesk is already on this machine.' }
    $one, $two = 1..2 | ForEach-Object { "00000000-0000-4000-8000-00000000000$_" }
    # A printer whose driver comes with Windows. What it prints goes to a file.
    if (-not (Get-PrinterPort -Name "$OutFolder\printed.prn" -ErrorAction SilentlyContinue)) { Add-PrinterPort -Name "$OutFolder\printed.prn" }
    if (-not (Get-Printer -Name $printer -ErrorAction SilentlyContinue)) { Add-Printer -Name $printer -DriverName 'Microsoft Print To PDF' -PortName "$OutFolder\printed.prn" }

    Set-Answer -Version 1 -Record $true -Screenshots $often -Commands @((New-Shot $one), (New-Clip $two 12))
    Start-StandIn $StandIn $answers
    $text = Join-Path $OutFolder 'letter.txt'
    Set-Content $text ((1..40 | ForEach-Object { "Line $_ of a made-up letter about shipping bill SB-77120" }) -join "`r`n")
    Start-Process notepad.exe -ArgumentList "`"$text`""
    Start-Process $Setup -ArgumentList '--quiet', '--code', 'DEMO-ENROL-CODE', '--server', 'http://localhost:5080' -Wait
    Wait-For { Get-Window $title } 60 | Out-Null
    Out-Printed 'Before the notice' 1
    Start-Sleep -Seconds 5
    Press-Button (Get-OpenWindow $title) 'I have read this'

    # The text on a picture and on a clip.
    $checks['a picture comes with its text'] = $null -ne (Wait-For { @(Get-Done $one).Count } 90)
    $read = [string] @(Get-Done $one)[0].text
    $facts.text = $read.Substring(0, [Math]::Min(400, $read.Length))
    $words = 'made-up letter about shipping bill SB-77120'.Split(' ')
    $facts.readWords = @($words | Where-Object { $read.Contains($_) }).Count
    $checks['nine words in ten are read'] = $facts.readWords -ge [Math]::Floor($words.Count * 0.9)
    $checks['a clip comes with its text'] = $null -ne (Wait-For { @(Get-Done $two).Count } 90)
    $checks['and it can be searched'] = ([string] @(Get-Done $two)[0].text).Contains('shipping')
    # Exactly, as the program does it: Group-Object takes a small and a capital letter for the same.
    $lines = [string[]] ([string] @(Get-Done $two)[0].text).Split("`n")
    $checks['each line once'] = [Collections.Generic.HashSet[string]]::new($lines).Count -eq $lines.Count

    # Print jobs, with Notepad in front.
    # Windows 11 has two programs of that name, and only one of them has the window.
    $notepad = Get-Process notepad | Where-Object { $_.MainWindowHandle -ne 0 } | Select-Object -First 1
    $facts.inFront = Wait-For { (New-Object -ComObject WScript.Shell).AppActivate($notepad.Id) } 20
    Start-Sleep -Seconds 2
    Out-Printed 'Shipping bill SB-77120' 3
    $facts.printAfter = Wait-For { @(Get-Print 'Shipping bill SB-77120').Count } 90
    $print = @(Get-Print 'Shipping bill SB-77120')[0]
    $facts.print = $print
    $checks['a print job is told'] = $null -ne $facts.printAfter
    $checks['with its printer, pages, copies and app'] = $print.printer -eq $printer -and $print.pages -eq 3 -and $print.copies -eq 1 -and $print.app -eq 'Notepad'
    $checks['and who printed it, and when'] = $print.account -eq $fingerprint -and [math]::Abs(([datetimeoffset]::UtcNow - [datetimeoffset]$print.at).TotalSeconds) -lt 120
    $checks['its pages can be shown'] = $print.pageImages -eq $true
    $asked = { @(Get-Messages 'page-link' | ForEach-Object { $_.body } | Where-Object { $_.print -eq $print.id }) }
    $checks['an image of each page comes'] = $null -ne (Wait-For { @(& $asked | Where-Object { @(Get-Done $_.id).Count }).Count -eq 3 } 90)
    $checks['numbered from 1'] = (@(& $asked | ForEach-Object { $_.page } | Sort-Object -Unique) -join ' ') -eq '1 2 3'
    $first = @(& $asked | Where-Object page -eq 2)[0]
    $facts.pageBytes = $first.bytes
    # A page of 60 letters in Arial is dark somewhere. An empty one is a few hundred bytes.
    $checks['with something on it'] = $first.bytes -gt 2000
    $view = Start-Process "$env:ProgramFiles\Google\Chrome\Application\chrome.exe" -PassThru -ArgumentList '--no-first-run', '--no-default-browser-check', "--user-data-dir=`"$env:TEMP\viewer`"", "--app=`"file:///$((Join-Path $files "$($first.id).webp").Replace('\', '/'))`""
    Start-Sleep -Seconds 6
    Save-Screen 'printed-page.png'
    $view.CloseMainWindow() | Out-Null

    Out-Printed 'Two copies' 1 2
    Out-Printed 'Right after it' 1
    $checks['two jobs close together are both told'] = $null -ne (Wait-For { @(Get-Print 'Two copies').Count -and @(Get-Print 'Right after it').Count } 90)
    $facts.copies = @(Get-Print 'Two copies')[0].copies
    $checks['each job is told once'] = -not (@(Get-Uploads 'prints' | Group-Object document | Where-Object Count -gt 1))
    $checks['nothing was noted before the notice was confirmed'] = @(Get-Print 'Before the notice').Count -eq 0

    # DayDesk may not spoil what a person prints: until 0.1.11 most of these files were empty.
    $printed = 1..6 | ForEach-Object { Join-Path $OutFolder "whole $_.pdf" }
    foreach ($file in $printed) { Out-Printed (Split-Path -Leaf $file) 1 1 $file; Start-Sleep -Milliseconds 1500 }
    $sizes = { @($printed | ForEach-Object { if (Test-Path $_) { (Get-Item $_).Length } else { -1 } }) }
    $checks['what is printed comes out whole'] = $null -ne (Wait-For { @(& $sizes | Where-Object { $_ -lt 500 }).Count -eq 0 } 60)
    $facts.printed = (& $sizes) -join ' '
    $checks['and each is told with its page'] = $null -ne (Wait-For { @($printed | Where-Object { @(Get-Print (Split-Path -Leaf $_) | Where-Object { $_.pageImages }).Count -eq 1 }).Count -eq 6 } 90)

    if ([Environment]::OSVersion.Version.Build -ge 22000 -and (Get-AppxPackage Microsoft.WindowsNotepad)) {
        # Windows 11's Notepad calls a note by its first words. They are typed text, which is never kept.
        (New-Object -ComObject WScript.Network).SetDefaultPrinter($printer)
        $shell = New-Object -ComObject WScript.Shell
        $before = @(Get-Uploads 'prints').Count
        $facts.noteInFront = Wait-For { $shell.AppActivate($notepad.Id) } 20
        Start-Sleep -Seconds 1
        # On a slow machine the new note takes longer, and what is typed meanwhile lands in the letter. Once the keys were lost
        # while Notepad was still coming to the front, so they are pressed again.
        $facts.newNoteAfter = Wait-For {
            $shell.AppActivate($notepad.Id) | Out-Null
            $shell.SendKeys('^n')
            $null -ne (Wait-For { (Get-Process -Id $notepad.Id).MainWindowTitle -notmatch 'letter' } 15)
        } 45
        if ($null -eq $facts.newNoteAfter) { throw 'Notepad gave no new note.' }
        Start-Sleep -Seconds 1
        $shell.SendKeys('Dear buyer of rice')
        Start-Sleep -Seconds 2
        $facts.titleOfNote = [string] (Get-Process -Id $notepad.Id).MainWindowTitle
        $shell.SendKeys('^p')
        Start-Sleep -Seconds 8
        Save-Screen 'print-a-note.png'
        $shell.SendKeys('{ENTER}')
        $names = @()
        $facts.notePrinted = Wait-For {
            $script:names += @(Get-PrintJob -PrinterName $printer | ForEach-Object { $_.DocumentName })
            @(Get-Uploads 'prints').Count -gt $before
        } 90
        $facts.nameOfTheNote = @($script:names | Select-Object -Unique) -join ' | '
        Save-Screen 'printed-a-note.png'
        $facts.toldOfTheNote = @(Get-Uploads 'prints' | Select-Object -Skip $before)
        $checks['a printed note is told'] = $null -ne $facts.notePrinted
        $checks['without its first words'] = -not (@(Get-Uploads 'prints') | Where-Object { "$($_.document)" -match 'Dear buyer' }) -and @($facts.toldOfTheNote)[0].document -eq '*Untitled - Notepad'
    }

    # With recording off nothing is noted.
    Set-Answer -Version 2 -Record $false
    Update-Now
    Start-Sleep -Seconds 5
    Out-Printed 'While recording is off' 1
    # What was noted goes with the check-in of the next minute.
    Start-Sleep -Seconds 75
    $checks['with recording off no job is noted'] = @(Get-Print 'While recording is off').Count -eq 0
    $checks['every job was printed'] = @(Get-PrintJob -PrinterName $printer).Count -eq 0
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
    Remove-Printer -Name $printer -ErrorAction SilentlyContinue
    if ($server) { Stop-Process -Id $server.Id -ErrorAction SilentlyContinue }
    Write-Verdict
}
