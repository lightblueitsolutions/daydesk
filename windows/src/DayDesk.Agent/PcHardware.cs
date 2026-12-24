using System.Management;
using DayDesk.Agent.Core;
using Microsoft.Win32;

namespace DayDesk.Agent;

/// <summary>Asks Windows what the PC is made of. The screens come from the helper, which can see them.</summary>
internal static class PcHardware
{
    private const int FirstWindows11 = 22000;

    public static HardwareFacts Read()
    {
        var pc = Ask(@"root\cimv2", "SELECT Manufacturer, Model, TotalPhysicalMemory FROM Win32_ComputerSystem").FirstOrDefault();
        var processor = Ask(@"root\cimv2", "SELECT Name FROM Win32_Processor").FirstOrDefault();
        var graphics = Ask(@"root\cimv2", "SELECT Name FROM Win32_VideoController").Select(g => Text(g, "Name")).OfType<string>();
        var disks = Ask(@"root\Microsoft\Windows\Storage", "SELECT Size, MediaType, BusType FROM MSFT_PhysicalDisk")
            .Where(d => !IsPlugged(Number(d, "BusType")))
            .Select(d => new Disk((int)(Number(d, "Size") / 1_000_000_000), KindOf(Number(d, "MediaType"), Number(d, "BusType"))))
            .OrderByDescending(d => d.Gb).ThenBy(d => d.Kind, StringComparer.Ordinal).ToList();

        var cases = Ask(@"root\cimv2", "SELECT ChassisTypes FROM Win32_SystemEnclosure")
            .SelectMany(c => c["ChassisTypes"] is ushort[] kinds ? kinds : []).Select(k => (int)k);

        return new HardwareFacts(
            WindowsName(),
            Text(pc, "Manufacturer"),
            Text(pc, "Model"),
            Text(processor, "Name"),
            Number(pc, "TotalPhysicalMemory") is > 0 and var bytes ? WholeGigabytes(bytes) : null,
            disks.Count > 0 ? disks : null,
            string.Join(", ", graphics.Distinct().Order(StringComparer.Ordinal)) is { Length: > 0 } names ? names : null,
            Form: PcForm.Of(cases, Text(pc, "Manufacturer"), Text(pc, "Model")),
            Identity: Identity(),
            Uuid: PcIdentity.Readable(Uuid()));
    }

    /// <summary>By which the site knows this PC again. The numbers themselves aren't kept.</summary>
    public static PcIdentity? Identity()
    {
        var pc = Ask(@"root\cimv2", "SELECT Manufacturer FROM Win32_ComputerSystem").FirstOrDefault();
        var board = Ask(@"root\cimv2", "SELECT Manufacturer, SerialNumber FROM Win32_BaseBoard").FirstOrDefault();
        var firmware = Ask(@"root\cimv2", "SELECT SerialNumber FROM Win32_BIOS").FirstOrDefault();
        var cards = Ask(@"root\StandardCimv2", "SELECT PermanentAddress, PnPDeviceID, InterfaceType, HardwareInterface, Virtual FROM MSFT_NetAdapter")
            .Select(c => new NetworkCard(
                Text(c, "PermanentAddress"), Text(c, "PnPDeviceID"), (int)Number(c, "InterfaceType"), c["HardwareInterface"] is true && c["Virtual"] is not true));
        return PcIdentity.Of(Uuid(), Text(board, "Manufacturer"), Text(board, "SerialNumber"), Text(pc, "Manufacturer"), Text(firmware, "SerialNumber"), cards);
    }

    private static string? Uuid() => Text(Ask(@"root\cimv2", "SELECT UUID FROM Win32_ComputerSystemProduct").FirstOrDefault(), "UUID");

    /// <summary>Such as "Windows 11 Pro 23H2". Windows 11 still calls itself Windows 10 in this place.</summary>
    internal static string WindowsName(string? product, string? version, int build)
    {
        var name = string.IsNullOrWhiteSpace(product) ? "Windows" : product.Trim();
        if (build >= FirstWindows11)
        {
            name = name.Replace("Windows 10", "Windows 11", StringComparison.Ordinal);
        }

        return string.IsNullOrWhiteSpace(version) ? name : $"{name} {version.Trim()}";
    }

    /// <summary>Windows keeps a little memory for itself, so 15.9 GB is what a PC with 16 GB says.</summary>
    internal static int WholeGigabytes(long bytes) => (int)Math.Ceiling(bytes / 1024.0 / 1024 / 1024) * 1024;

    internal static string? KindOf(long media, long bus) => (media, bus) switch
    {
        (_, 17) => "NVMe SSD",
        (4, _) => "SSD",
        (3, _) => "HDD",
        _ => null,
    };

    /// <summary>A USB stick or a memory card isn't part of the PC.</summary>
    private static bool IsPlugged(long bus) => bus is 7 or 12 or 13;

    private static string WindowsName()
    {
        using var key = Registry.LocalMachine.OpenSubKey(@"SOFTWARE\Microsoft\Windows NT\CurrentVersion");
        return WindowsName(
            key?.GetValue("ProductName") as string,
            (key?.GetValue("DisplayVersion") ?? key?.GetValue("ReleaseId")) as string,
            Environment.OSVersion.Version.Build);
    }

    private static List<ManagementBaseObject> Ask(string place, string question)
    {
        try
        {
            using var search = new ManagementObjectSearcher(place, question);
            using var rows = search.Get();
            return [.. rows.Cast<ManagementBaseObject>()];
        }
        catch (Exception problem) when (problem is ManagementException or System.Runtime.InteropServices.COMException
            or UnauthorizedAccessException)
        {
            // One part that Windows can't tell must not hide the others.
            Log.Write($"Windows did not tell: {place}");
            return [];
        }
    }

    private static string? Text(ManagementBaseObject? row, string name) =>
        row?[name]?.ToString()?.Trim() is { Length: > 0 } text ? text : null;

    private static long Number(ManagementBaseObject? row, string name) =>
        row?[name] is { } value ? Convert.ToInt64(value, System.Globalization.CultureInfo.InvariantCulture) : 0;
}
