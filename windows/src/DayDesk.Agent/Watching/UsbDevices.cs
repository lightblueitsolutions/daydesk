using System.Runtime.InteropServices;
using DayDesk.Agent.Core;

namespace DayDesk.Agent.Watching;

/// <summary>
/// What else is plugged into this PC by USB: phones, printers, keyboards, cameras. It asks Windows' own list of
/// devices, and never the device. What is built in, and hubs, don't count. Storage has its own class.
/// </summary>
/// <param name="branch">The part of Windows' list to look at. The tests look at one that they can plug something into.</param>
internal sealed unsafe partial class UsbDevices(string branch = "USB")
{
    /// <summary>CM_REMOVAL_POLICY_EXPECT_NO_REMOVAL: it is built in.</summary>
    private const int BuiltIn = 1;
    private const int MostParts = 64;

    private Dictionary<string, string>? _there;
    private HashSet<string>? _lastLook;

    /// <summary>
    /// By a key that stays the same while the thing is plugged in, also over a restart of the PC. Windows needs a few
    /// seconds to know what a new device is, and a device can be away for a moment, so only what two looks after each
    /// other say counts. Null before that.
    /// </summary>
    public IReadOnlyDictionary<string, string>? Now()
    {
        var now = Ids().Where(IsWhole).Where(id => WhatIs(id) is not null).ToHashSet(StringComparer.OrdinalIgnoreCase);
        var before = _lastLook;
        _lastLook = now;
        if (before is null)
        {
            return null;
        }

        var there = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        foreach (var id in now.Where(id => before.Contains(id) || _there?.ContainsKey(id) == true))
        {
            // Asked once more when it stays: by now Windows knows the device.
            there[id] = _there?.GetValueOrDefault(id) ?? WhatIs(id) ?? "USB device";
        }

        foreach (var (id, name) in (_there ?? []).Where(t => !now.Contains(t.Key) && before.Contains(t.Key)))
        {
            there[id] = name;
        }

        return _there = there;
    }

    /// <summary>Such as "Galaxy A52 (phone)". Null for what isn't noted here: storage, a hub, or something built in.</summary>
    private static string? WhatIs(string id)
    {
        if (CM_Locate_DevNode(out var node, id, 0) != 0 || Number(node, RemovalPolicy) == BuiltIn
            || Text(node, Service)?.StartsWith("USBHUB", StringComparison.OrdinalIgnoreCase) == true)
        {
            return null;
        }

        var parts = new List<Part>();
        Collect(node, parts);
        return NameOf(parts, Text(node, ReportedName));
    }

    /// <summary>The device first, and then all that belongs to it.</summary>
    internal static string? NameOf(IReadOnlyList<Part> parts, string? reported)
    {
        bool Has(string kind) => parts.Any(p => string.Equals(p.Kind, kind, StringComparison.OrdinalIgnoreCase));
        if (Has("DiskDrive"))
        {
            return null;
        }

        var kind = Has("WPD") || Has("AndroidUsbDeviceClass") ? "phone or camera"
            : Has("Printer") || Has("PrintQueue") ? "printer"
            : Has("CDROM") ? "DVD drive"
            : Has("Camera") ? "camera"
            : Has("Image") ? "scanner or camera"
            : Has("MEDIA") || Has("AudioEndpoint") ? "sound"
            : Has("Bluetooth") ? "Bluetooth"
            : Has("Net") ? "network"
            : Has("SmartCardReader") ? "card reader"
            : Has("Keyboard") && Has("Mouse") ? "keyboard and mouse"
            : Has("Keyboard") ? "keyboard"
            : Has("Mouse") ? "mouse"
            : null;

        // Never the name that a person gave to a phone: Windows keeps that one in another place.
        var known = parts.FirstOrDefault(p => p.Kind is not null && (p.Kind.Equals("WPD", StringComparison.OrdinalIgnoreCase) || p.Kind.Equals("Printer", StringComparison.OrdinalIgnoreCase)))?.Name;
        var name = new[] { known, reported, parts.Count > 0 ? parts[0].Name : null }.Select(n => Words.Clean(n, 80)).FirstOrDefault(n => n is not null) ?? "USB device";
        return kind is null || name.Contains(kind, StringComparison.OrdinalIgnoreCase) ? name : $"{name} ({kind})";
    }

    /// <summary>One of the parts of a device that does several things has no entry of its own.</summary>
    private static bool IsWhole(string id) => !id.Contains("&MI_", StringComparison.OrdinalIgnoreCase) && !id.Contains(@"\ROOT_HUB", StringComparison.OrdinalIgnoreCase);

    private static void Collect(uint node, List<Part> parts)
    {
        if (parts.Count >= MostParts)
        {
            return;
        }

        parts.Add(new Part(Text(node, Class), Text(node, Description)));
        for (var isThere = CM_Get_Child(out var child, node, 0) == 0; isThere; isThere = CM_Get_Sibling(out child, child, 0) == 0)
        {
            Collect(child, parts);
        }
    }

    private List<string> Ids()
    {
        const uint ofBranch = 0x1;
        const uint present = 0x100;
        const int tooSmall = 0x1A;
        for (var time = 0; time < 5; time++)
        {
            if (CM_Get_Device_ID_List_Size(out var size, branch, ofBranch | present) != 0)
            {
                break;
            }

            var room = new char[size + 1];
            var answer = CM_Get_Device_ID_List(branch, room, size, ofBranch | present);
            if (answer == 0)
            {
                return [.. new string(room).Split('\0', StringSplitOptions.RemoveEmptyEntries)];
            }

            if (answer != tooSmall)
            {
                break;
            }
        }

        // An empty list would say that everything was pulled out.
        throw new InvalidOperationException("Windows did not list its USB devices.");
    }

    private static string? Text(uint node, PropertyKey what)
    {
        const uint isText = 0x12;
        var room = new char[512];
        var size = (uint)(room.Length * sizeof(char));
        fixed (char* place = room)
        {
            return CM_Get_DevNode_Property(node, in what, out var kind, place, ref size, 0) == 0 && kind == isText && new string(place).Trim() is { Length: > 0 } text ? text : null;
        }
    }

    private static int? Number(uint node, PropertyKey what)
    {
        const uint isNumber = 0x7;
        var value = 0;
        uint size = sizeof(int);
        return CM_Get_DevNode_Property(node, in what, out var kind, &value, ref size, 0) == 0 && kind == isNumber ? value : null;
    }

    /// <summary>A device or a part of it: Windows' word for its kind, and its name.</summary>
    internal sealed record Part(string? Kind, string? Name);

    [StructLayout(LayoutKind.Sequential)]
    private readonly record struct PropertyKey(Guid Group, uint Number);

    private static readonly Guid OfDevices = new("a45c254e-df1c-4efd-8020-67d146a850e0");
    private static readonly PropertyKey Description = new(OfDevices, 2);
    private static readonly PropertyKey Service = new(OfDevices, 6);
    private static readonly PropertyKey Class = new(OfDevices, 9);
    private static readonly PropertyKey RemovalPolicy = new(OfDevices, 33);
    private static readonly PropertyKey ReportedName = new(new Guid("540b947e-8b40-45bc-a8a2-6a0b894cbda2"), 4);

    [LibraryImport("cfgmgr32.dll", EntryPoint = "CM_Get_Device_ID_List_SizeW", StringMarshalling = StringMarshalling.Utf16)]
    private static partial int CM_Get_Device_ID_List_Size(out uint size, string filter, uint flags);

    [LibraryImport("cfgmgr32.dll", EntryPoint = "CM_Get_Device_ID_ListW", StringMarshalling = StringMarshalling.Utf16)]
    private static partial int CM_Get_Device_ID_List(string filter, [Out] char[] list, uint size, uint flags);

    [LibraryImport("cfgmgr32.dll", EntryPoint = "CM_Locate_DevNodeW", StringMarshalling = StringMarshalling.Utf16)]
    private static partial int CM_Locate_DevNode(out uint node, string id, uint flags);

    [LibraryImport("cfgmgr32.dll")]
    private static partial int CM_Get_Child(out uint child, uint node, uint flags);

    [LibraryImport("cfgmgr32.dll")]
    private static partial int CM_Get_Sibling(out uint sibling, uint node, uint flags);

    [LibraryImport("cfgmgr32.dll", EntryPoint = "CM_Get_DevNode_PropertyW")]
    private static partial int CM_Get_DevNode_Property(uint node, in PropertyKey what, out uint kind, void* value, ref uint size, uint flags);
}
