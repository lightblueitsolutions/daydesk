using System.Globalization;
using System.Runtime.InteropServices;
using System.ServiceProcess;
using DayDesk.Agent;
using DayDesk.Agent.Core;

var quiet = args.Contains("--quiet");
var action = args.Length > 0 && !args[0].StartsWith('-') ? args[0] : "install";

try
{
    switch (action)
    {
        case "service":
            ServiceBase.Run(new AgentService());
            break;
        case "uninstall":
            Installer.Uninstall();
            Tell("DayDesk Device Manager has been removed from this PC.");
            break;
        case "uninstall-finish":
            Installer.FinishUninstall(int.Parse(args[1], CultureInfo.InvariantCulture));
            break;
        case "install" when Installer.IsInstalledCopy:
            Tell("DayDesk Device Manager is already installed. This PC is monitored for your employer.");
            break;
        case "install":
            Installer.Install(Option("--code") ?? Installer.CodeFromFileName(Environment.ProcessPath), Option("--server"));
            Tell("DayDesk Device Manager is installed. This PC is monitored for your employer. "
                + "You can see the program in Windows Settings, under Apps.");
            break;
        default:
            throw new ArgumentException("Unknown action.");
    }

    return 0;
}
catch (Exception problem)
{
    Tell("DayDesk Device Manager could not finish. " + problem.Message);
    return 1;
}

string? Option(string name)
{
    var at = Array.IndexOf(args, name);
    return at >= 0 && at + 1 < args.Length ? args[at + 1] : null;
}

void Tell(string text)
{
    if (!quiet && action != "service")
    {
        const uint informationIcon = 0x40;
        NativeWindow.MessageBox(0, text, ServiceIdentity.DisplayName, informationIcon);
    }
}

internal static partial class NativeWindow
{
    [LibraryImport("user32.dll", EntryPoint = "MessageBoxW", StringMarshalling = StringMarshalling.Utf16)]
    internal static partial int MessageBox(nint owner, string text, string title, uint kind);
}
