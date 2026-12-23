using System.Runtime.InteropServices;
using DayDesk.Agent.Core;
using Microsoft.Win32;

namespace DayDesk.Agent.Helper;

/// <summary>The screens that this person sees, the main one first.</summary>
internal static partial class Screens
{
    /// <summary>In the order of their numbers: the first is screen 1.</summary>
    public static IEnumerable<Screen> InOrder() =>
        Screen.AllScreens.OrderByDescending(s => s.Primary).ThenBy(s => s.DeviceName, StringComparer.Ordinal).Take(16);

    /// <summary>The number of the screen with the window in front.</summary>
    public static int InFront()
    {
        var name = Screen.FromHandle(Front.GetForegroundWindow()).DeviceName;
        return Math.Max(0, InOrder().ToList().FindIndex(s => s.DeviceName == name)) + 1;
    }

    public static Rectangle? PlaceOf(int screen) => InOrder().ElementAtOrDefault(screen - 1)?.Bounds;

    public static IReadOnlyList<Display> Now() =>
    [
        .. InOrder()
            .Select(s => new Display(Inches(s.DeviceName), s.Bounds.Width, s.Bounds.Height)),
    ];

    /// <summary>A screen says how large it is in its own data sheet (EDID): two bytes, in whole centimetres.</summary>
    internal static int? InchesOf(byte[]? dataSheet) =>
        dataSheet is { Length: > 22 } && dataSheet[21] > 0 && dataSheet[22] > 0
            ? (int)Math.Round(Math.Sqrt((dataSheet[21] * dataSheet[21]) + (dataSheet[22] * dataSheet[22])) / 2.54)
            : null;

    private static int? Inches(string screen)
    {
        const int withInterfaceName = 1;
        var found = new DisplayDevice { Size = Marshal.SizeOf<DisplayDevice>() };
        if (!EnumDisplayDevices(screen, 0, ref found, withInterfaceName))
        {
            return null;
        }

        // \\?\DISPLAY#DEL4098#5&1a2b3c&0&UID256#{...} stands for DISPLAY\DEL4098\5&1a2b3c&0&UID256.
        var parts = found.Id.Split('#');
        if (parts.Length < 3)
        {
            return null;
        }

        using var key = Registry.LocalMachine.OpenSubKey($@"SYSTEM\CurrentControlSet\Enum\DISPLAY\{parts[1]}\{parts[2]}\Device Parameters");
        return InchesOf(key?.GetValue("EDID") as byte[]);
    }

    [DllImport("user32.dll", EntryPoint = "EnumDisplayDevicesW", CharSet = CharSet.Unicode)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool EnumDisplayDevices(string device, int number, ref DisplayDevice found, int flags);

    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    private struct DisplayDevice
    {
        public int Size;

        [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 32)]
        public string Name;

        [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 128)]
        public string Description;

        public int State;

        [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 128)]
        public string Id;

        [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 128)]
        public string Key;
    }
}
