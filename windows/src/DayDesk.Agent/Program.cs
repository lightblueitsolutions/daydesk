using System.ComponentModel;
using System.Diagnostics;
using System.Globalization;
using System.Runtime.InteropServices;
using System.ServiceProcess;
using DayDesk.Agent.Core;
using DayDesk.Agent.Helper;

namespace DayDesk.Agent;

internal static partial class Program
{
    [STAThread]
    private static int Main(string[] args)
    {
        var quiet = args.Contains("--quiet");
        var action = args.Length > 0 && !args[0].StartsWith('-') ? args[0] : "install";
        try
        {
            if (action is "uninstall" && !quiet && Installer.NeedsApproval)
            {
                switch (UninstallWindow.Ask(() => !Installer.IsThere))
                {
                    case UninstallEnd.Removed:
                        Tell(RemovalWords.Removed);
                        return 0;
                    case UninstallEnd.Closed:
                        return 0;
                    case null:
                        Tell(RemovalWords.NotRunning);
                        return 1;
                }
            }

            if ((action is "uninstall" || (action is "install" && !Installer.IsInstalledCopy)) && !Environment.IsPrivilegedProcess)
            {
                return RunAsAdministrator(args);
            }

            Tell(Run(action, args));
            return 0;
        }
        catch (Exception problem)
        {
            Tell("DayDesk Device Manager could not finish. " + problem.Message);
            return 1;
        }

        void Tell(string? text)
        {
            if (text is not null && !quiet && action is not ("service" or "helper"))
            {
                const uint informationIcon = 0x40;
                MessageBox(0, text, ServiceIdentity.DisplayName, informationIcon);
            }
        }
    }

    /// <summary>Answers with what the person should read when it is done.</summary>
    private static string? Run(string action, string[] args)
    {
        switch (action)
        {
            case "service":
                ServiceBase.Run(new AgentService());
                return null;
            case "helper":
                HelperApp.Run(args[1]);
                return null;
            case "uninstall":
                Installer.UninstallWithoutApproval();
                return RemovalWords.Removed;
            case "uninstall-approved":
                Installer.FinishApproved();
                return null;
            case "uninstall-finish":
                Installer.FinishUninstall(int.Parse(args[1], CultureInfo.InvariantCulture));
                return null;
            case "update":
                Installer.Update(args[1]);
                return null;
            case "install" when Installer.IsInstalledCopy:
                return "DayDesk Device Manager is already installed. This computer is monitored for your employer.";
            case "install":
                Installer.Install(Option(args, "--code") ?? Installer.CodeFromFileName(Environment.ProcessPath), Option(args, "--server"));
                return "DayDesk Device Manager is installed. This computer is monitored for your employer. "
                    + "You can see the program in Windows Settings, under Apps.";
            default:
                throw new ArgumentException("Unknown action.");
        }
    }

    /// <summary>Installing and removing need an administrator. Windows asks for one, and starts the program again.</summary>
    private static int RunAsAdministrator(string[] args)
    {
        try
        {
            using var again = Process.Start(new ProcessStartInfo(Environment.ProcessPath!, args) { UseShellExecute = true, Verb = "runas" })!;
            again.WaitForExit();
            return again.ExitCode;
        }
        catch (Win32Exception problem)
        {
            throw new InvalidOperationException("It needs an administrator of this computer.", problem);
        }
    }

    private static string? Option(string[] args, string name)
    {
        var at = Array.IndexOf(args, name);
        return at >= 0 && at + 1 < args.Length ? args[at + 1] : null;
    }

    [LibraryImport("user32.dll", EntryPoint = "MessageBoxW", StringMarshalling = StringMarshalling.Utf16)]
    private static partial int MessageBox(nint owner, string text, string title, uint kind);
}
