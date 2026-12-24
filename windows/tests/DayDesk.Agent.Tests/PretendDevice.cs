using System.ComponentModel;
using System.Runtime.InteropServices;

namespace DayDesk.Agent.Tests;

/// <summary>
/// A device that Windows lists as there although nothing is plugged in, and that is gone when it is closed. It has no
/// driver, so nothing runs for it. It needs administrator's rights.
/// </summary>
internal sealed unsafe partial class PretendDevice : IDisposable
{
    /// <summary>The part of Windows' list that it is in.</summary>
    public const string Branch = "ROOT";

    private const uint Register = 0x19;
    private const uint Remove = 0x5;

    private readonly nint _set;
    private Device _device;

    private PretendDevice(nint set, Device device) => (_set, _device) = (set, device);

    public static PretendDevice Plug(string name)
    {
        const uint makeNumber = 0x1;
        const uint hardwareId = 0x1;
        const uint removalOverride = 0x21;
        const int isPulledOut = 3;
        const nint none = -1;
        var set = SetupDiCreateDeviceInfoList(0, 0);
        Check(set != none);
        var device = new Device { Size = (uint)sizeof(Device) };
        var kind = Guid.Empty;
        Check(SetupDiCreateDeviceInfo(set, "DAYDESKTEST", in kind, name, 0, makeNumber, ref device));

        // As for something that a person pulls out. Windows thinks that a device of this branch is built in.
        fixed (char* id = "DayDeskPretend\0")
        {
            Check(SetupDiSetDeviceRegistryProperty(set, ref device, hardwareId, id, sizeof(char) * 16));
        }

        Check(SetupDiCallClassInstaller(Register, set, ref device));
        var policy = isPulledOut;
        Check(SetupDiSetDeviceRegistryProperty(set, ref device, removalOverride, &policy, sizeof(int)));
        return new PretendDevice(set, device);
    }

    public void Dispose()
    {
        var isGone = SetupDiCallClassInstaller(Remove, _set, ref _device);
        var problem = Marshal.GetLastPInvokeError();
        SetupDiDestroyDeviceInfoList(_set);
        if (!isGone)
        {
            throw new Win32Exception(problem);
        }
    }

    private static void Check(bool worked)
    {
        if (!worked)
        {
            throw new Win32Exception(Marshal.GetLastPInvokeError());
        }
    }

    /// <summary>SP_DEVINFO_DATA.</summary>
    [StructLayout(LayoutKind.Sequential)]
    private struct Device
    {
        public uint Size;
        public Guid Kind;
        public uint Node;
        public nint Reserved;
    }

    [LibraryImport("setupapi.dll", SetLastError = true)]
    private static partial nint SetupDiCreateDeviceInfoList(nint kind, nint window);

    [LibraryImport("setupapi.dll", EntryPoint = "SetupDiCreateDeviceInfoW", StringMarshalling = StringMarshalling.Utf16, SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static partial bool SetupDiCreateDeviceInfo(nint set, string name, in Guid kind, string description, nint window, uint how, ref Device device);

    [LibraryImport("setupapi.dll", EntryPoint = "SetupDiSetDeviceRegistryPropertyW", SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static partial bool SetupDiSetDeviceRegistryProperty(nint set, ref Device device, uint what, void* value, uint size);

    [LibraryImport("setupapi.dll", SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static partial bool SetupDiCallClassInstaller(uint what, nint set, ref Device device);

    [LibraryImport("setupapi.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static partial bool SetupDiDestroyDeviceInfoList(nint set);
}
