using System.Diagnostics;
using System.Text;

namespace DayDesk.Agent.Tests;

/// <summary>A DVD drive that Windows makes for the file of a DVD, and takes away again. It needs administrator's rights.</summary>
internal sealed class PretendDvd : IDisposable
{
    /// <summary>The part of Windows' list of devices that it is in.</summary>
    public const string Branch = "SCSI";

    private readonly string _file = Path.Combine(Directory.CreateTempSubdirectory("daydesk-test-").FullName, "pretend.iso");

    public PretendDvd()
    {
        File.WriteAllBytes(_file, Empty());
        Run("Mount-DiskImage");
    }

    public void Dispose() => Run("Dismount-DiskImage");

    private void Run(string command)
    {
        using var shell = Process.Start(new ProcessStartInfo("powershell.exe", ["-NoProfile", "-Command", $"{command} '{_file}' -ErrorAction Stop | Out-Null; Start-Sleep 2"]) { UseShellExecute = false, RedirectStandardError = true })!;
        var said = shell.StandardError.ReadToEnd();
        shell.WaitForExit();
        Xunit.Assert.True(shell.ExitCode == 0, said);
    }

    /// <summary>A DVD with a name and nothing on it (ISO 9660).</summary>
    private static byte[] Empty()
    {
        const int sector = 2048;
        const int sectors = 400;
        const int about = 16 * sector;
        const int end = 17 * sector;
        var dvd = new byte[sectors * sector];
        void Put(int at, string text) => Encoding.ASCII.GetBytes(text).CopyTo(dvd, at);
        (dvd[about], dvd[about + 6]) = (1, 1);
        Put(about + 1, "CD001");
        Put(about + 40, "DAYDESK".PadRight(32));
        BitConverter.GetBytes(sectors).CopyTo(dvd, about + 80);
        (dvd[about + 86], dvd[about + 87]) = (sectors >> 8, sectors & 0xFF);
        (dvd[about + 120], dvd[about + 123], dvd[about + 124], dvd[about + 127]) = (1, 1, 1, 1);
        (dvd[about + 129], dvd[about + 130]) = (sector >> 8, sector >> 8);
        (dvd[end], dvd[end + 6]) = (255, 1);
        Put(end + 1, "CD001");
        return dvd;
    }
}
