using System.Diagnostics;
using System.Globalization;
using System.Runtime.InteropServices;
using System.ServiceProcess;
using DayDesk.Agent.Core;
using Microsoft.Win32;

namespace DayDesk.Agent;

/// <summary>Installs and removes the program. The same file is the installer and the program.</summary>
internal static partial class Installer
{
    private static string InstalledProgram => Path.Combine(Folders.Program, "DayDeskDeviceManager.exe");

    /// <summary>The company's code travels in the installer's file name: DayDeskSetup-CODE.exe.</summary>
    public static string? CodeFromFileName(string? path)
    {
        const string start = "DayDeskSetup-";
        var name = Path.GetFileNameWithoutExtension(path) ?? string.Empty;
        if (!name.StartsWith(start, StringComparison.OrdinalIgnoreCase))
        {
            return null;
        }

        // Browsers add " (1)" to a second download.
        var code = name[start.Length..].Split(' ')[0];
        return code.Length > 0 ? code : null;
    }

    public static void Install(string? code, string? server)
    {
        var alreadyThere = ServiceExists();
        if (!alreadyThere && code is null)
        {
            throw new InvalidOperationException("This installer has no company code. Download it again from DayDesk.");
        }

        if (alreadyThere)
        {
            StopService(StopReason.Update);
        }
        else
        {
            // Any person can make a folder here before the first install, so never trust one found.
            DeleteFolder(Folders.Data);
            FileStore.CreatePrivateFolder(Folders.Data);
        }

        Directory.CreateDirectory(Folders.Program);
        File.Copy(Environment.ProcessPath!, InstalledProgram, overwrite: true);

        var store = FileStore.Open(Folders.Data);
        store.Server = server ?? store.Server ?? Folders.DefaultServer;
        if (store.DeviceKey is null)
        {
            store.EnrolmentCode = code ?? store.EnrolmentCode;
        }

        store.Save();
        AddToInstalledProgramsList();

        if (!alreadyThere)
        {
            Sc("create", ServiceIdentity.ServiceName, "binPath=", $"\"{InstalledProgram}\" service", "start=", "auto", "DisplayName=", ServiceIdentity.DisplayName);
        }

        Sc("description", ServiceIdentity.ServiceName, ServiceIdentity.Description);
        Sc("failure", ServiceIdentity.ServiceName, "reset=", "86400", "actions=", "restart/5000/restart/5000/restart/5000");
        Sc("failureflag", ServiceIdentity.ServiceName, "1");
        Sc("start", ServiceIdentity.ServiceName);
    }

    /// <summary>Removes everything. From M7 an approver's code is needed before this runs.</summary>
    public static void Uninstall()
    {
        if (ServiceExists())
        {
            StopService(StopReason.ApprovedRemoval);
            Sc("delete", ServiceIdentity.ServiceName);
        }

        using (var machine = RegistryKey.OpenBaseKey(RegistryHive.LocalMachine, RegistryView.Registry64))
        {
            machine.DeleteSubKeyTree(InstalledProgramEntry.KeyPath, throwOnMissingSubKey: false);
        }

        DeleteFolder(Folders.Data);
        if (!string.Equals(Environment.ProcessPath, InstalledProgram, StringComparison.OrdinalIgnoreCase))
        {
            DeleteFolder(Folders.Program);
            return;
        }

        // A running program can't delete its own file, so a copy finishes the job.
        var helperFolder = Path.Combine(Path.GetTempPath(), "DayDesk-uninstall-" + Guid.NewGuid().ToString("N"));
        FileStore.CreatePrivateFolder(helperFolder);
        var helper = Path.Combine(helperFolder, "DayDeskUninstall.exe");
        File.Copy(InstalledProgram, helper);
        Process.Start(new ProcessStartInfo(helper)
        {
            ArgumentList = { "uninstall-finish", Environment.ProcessId.ToString(CultureInfo.InvariantCulture), "--quiet" },
            UseShellExecute = false,
            WorkingDirectory = Path.GetTempPath(),
        });
    }

    public static void FinishUninstall(int firstProcess)
    {
        try
        {
            using var first = Process.GetProcessById(firstProcess);
            first.WaitForExit(TimeSpan.FromMinutes(5));
        }
        catch (ArgumentException)
        {
            // Already closed.
        }

        DeleteFolder(Folders.Program);

        // This copy removes itself at the next Windows start.
        const int atNextStart = 4;
        MoveFileEx(Environment.ProcessPath!, null, atNextStart);
        MoveFileEx(Path.GetDirectoryName(Environment.ProcessPath)!, null, atNextStart);
    }

    private static void AddToInstalledProgramsList()
    {
        using var machine = RegistryKey.OpenBaseKey(RegistryHive.LocalMachine, RegistryView.Registry64);
        using var entry = machine.CreateSubKey(InstalledProgramEntry.KeyPath);
        var version = typeof(Installer).Assembly.GetName().Version?.ToString(3) ?? "0.0.0";
        foreach (var (name, value) in InstalledProgramEntry.Build(version, Folders.Program))
        {
            entry.SetValue(name, value);
        }

        entry.SetValue("EstimatedSize", (int)(new FileInfo(InstalledProgram).Length / 1024));
    }

    private static bool ServiceExists() =>
        Array.Exists(ServiceController.GetServices(), s => s.ServiceName == ServiceIdentity.ServiceName);

    private static void StopService(StopReason reason)
    {
        using var service = new ServiceController(ServiceIdentity.ServiceName);
        if (service.Status == ServiceControllerStatus.Stopped)
        {
            return;
        }

        StopNote.Leave(reason);
        service.Stop();
        service.WaitForStatus(ServiceControllerStatus.Stopped, TimeSpan.FromSeconds(30));
    }

    private static void DeleteFolder(string folder)
    {
        // Windows can hold a just-closed program's file for a moment.
        for (var attempt = 1; Directory.Exists(folder); attempt++)
        {
            try
            {
                Directory.Delete(folder, recursive: true);
            }
            catch (Exception problem) when (attempt < 20 && problem is IOException or UnauthorizedAccessException)
            {
                Thread.Sleep(500);
            }
        }
    }

    private static void Sc(params string[] arguments)
    {
        var start = new ProcessStartInfo(Path.Combine(Environment.SystemDirectory, "sc.exe"), arguments)
        {
            UseShellExecute = false,
            CreateNoWindow = true,
        };
        using var process = Process.Start(start)!;
        process.WaitForExit();
        if (process.ExitCode != 0)
        {
            throw new InvalidOperationException($"Windows refused the service step \"{arguments[0]}\" (code {process.ExitCode}).");
        }
    }

    [LibraryImport("kernel32.dll", EntryPoint = "MoveFileExW", StringMarshalling = StringMarshalling.Utf16, SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static partial bool MoveFileEx(string from, string? to, int flags);
}
