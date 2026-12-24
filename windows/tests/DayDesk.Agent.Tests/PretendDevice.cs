using System.Runtime.InteropServices;

namespace DayDesk.Agent.Tests;

/// <summary>A device that a program plugs into Windows, and that is gone when it is closed. It needs administrator's rights.</summary>
internal sealed unsafe partial class PretendDevice : IDisposable
{
    private readonly nint _device;

    private PretendDevice(nint device) => _device = device;

    public static PretendDevice Plug(string name)
    {
        const uint removableAndQuiet = 0x1 | 0x2 | 0x4;
        using var isThere = new ManualResetEventSlim();
        var answer = 0;
        Created created = (_, result, _, _) =>
        {
            answer = result;
            isThere.Set();
        };
        fixed (char* id = "pretend", what = name)
        {
            var about = new About { Size = (uint)sizeof(About), Id = id, Can = removableAndQuiet, Description = what };
            Marshal.ThrowExceptionForHR(SwDeviceCreate("DayDeskTest", @"HTREE\ROOT\0", in about, 0, 0, Marshal.GetFunctionPointerForDelegate(created), 0, out var device));
            Assert(isThere.Wait(TimeSpan.FromSeconds(20)));
            GC.KeepAlive(created);
            Marshal.ThrowExceptionForHR(answer);
            return new PretendDevice(device);
        }
    }

    public void Dispose() => SwDeviceClose(_device);

    private static void Assert(bool isTrue) => Xunit.Assert.True(isTrue, "Windows did not make the device.");

    [UnmanagedFunctionPointer(CallingConvention.Winapi)]
    private delegate void Created(nint device, int result, nint context, nint id);

    /// <summary>SW_DEVICE_CREATE_INFO.</summary>
    [StructLayout(LayoutKind.Sequential)]
    private struct About
    {
        public uint Size;
        public char* Id;
        public char* HardwareIds;
        public char* CompatibleIds;
        public Guid* Container;
        public uint Can;
        public char* Description;
        public char* Location;
        public void* Security;
    }

    [LibraryImport("cfgmgr32.dll", StringMarshalling = StringMarshalling.Utf16)]
    private static partial int SwDeviceCreate(string branch, string parent, in About about, int properties, nint property, nint created, nint context, out nint device);

    [LibraryImport("cfgmgr32.dll")]
    private static partial void SwDeviceClose(nint device);
}
