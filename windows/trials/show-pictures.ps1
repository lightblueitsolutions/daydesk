# Writes the pictures of the trials into the log, for whoever can read it but not download the files. All of it is made up.
Add-Type -AssemblyName System.Drawing
Get-ChildItem "$env:RUNNER_TEMP\trial" -Recurse -Filter *.png | ForEach-Object {
    $picture = [Drawing.Image]::FromFile($_.FullName)
    $bytes = New-Object IO.MemoryStream
    $picture.Save($bytes, [Drawing.Imaging.ImageFormat]::Jpeg)
    $text = [Convert]::ToBase64String($bytes.ToArray())
    "PIC $($_.Name) start"
    for ($at = 0; $at -lt $text.Length; $at += 4000) { "PIC " + $text.Substring($at, [Math]::Min(4000, $text.Length - $at)) }
    "PIC end"
}
