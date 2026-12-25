using System.Globalization;

namespace DayDesk.Agent.Core;

/// <summary>The one real name used everywhere Windows shows the program (DC-1).</summary>
public static class ServiceIdentity
{
    public const string ServiceName = "DayDeskDeviceManager";
    public const string DisplayName = "DayDesk Device Manager";
    public const string Description =
        "Monitors this company computer for DayDesk and sends activity to your employer's DayDesk account.";
}

/// <summary>The entry in the Windows installed-programs list.</summary>
public static class InstalledProgramEntry
{
    public const string KeyPath =
        @"SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\" + ServiceIdentity.ServiceName;

    public static IReadOnlyDictionary<string, object> Build(string version, string installFolder)
    {
        var program = Path.Combine(installFolder, "DayDeskDeviceManager.exe");
        return new Dictionary<string, object>
        {
            ["DisplayName"] = ServiceIdentity.DisplayName,
            ["DisplayVersion"] = version,
            ["Publisher"] = "DayDesk",
            ["DisplayIcon"] = program,
            ["InstallLocation"] = installFolder,
            ["InstallDate"] = DateTime.Now.ToString("yyyyMMdd", CultureInfo.InvariantCulture),
            ["UninstallString"] = $"\"{program}\" uninstall",
            ["NoModify"] = 1,
            ["NoRepair"] = 1,
        };
    }
}
