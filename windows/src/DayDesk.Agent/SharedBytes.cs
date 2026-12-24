using System.ComponentModel;
using System.Diagnostics;
using System.IO.MemoryMappedFiles;
using System.Runtime.InteropServices;

namespace DayDesk.Agent;

/// <summary>Gives another process of this program a piece of memory to read. Nothing is written to the disk.</summary>
internal static unsafe partial class SharedBytes
{
    private const uint Reading = 0x4;

    /// <summary>Answers where the other process finds it. It has to call Take.</summary>
    public static long Give(Process other, byte[] bytes)
    {
        using var memory = MemoryMappedFile.CreateNew(null, bytes.Length);
        using (var view = memory.CreateViewAccessor())
        {
            view.WriteArray(0, bytes, 0, bytes.Length);
        }

        return DuplicateHandle(-1, memory.SafeMemoryMappedFileHandle.DangerousGetHandle(), other.Handle, out var there, Reading, inherit: false, 0)
            ? there : throw new Win32Exception(Marshal.GetLastPInvokeError());
    }

    public static byte[] Take(long place, int length)
    {
        try
        {
            var view = MapViewOfFile((nint)place, Reading, 0, 0, (nuint)length);
            if (view is null)
            {
                throw new Win32Exception(Marshal.GetLastPInvokeError());
            }

            try
            {
                return new ReadOnlySpan<byte>(view, length).ToArray();
            }
            finally
            {
                UnmapViewOfFile(view);
            }
        }
        finally
        {
            CloseHandle((nint)place);
        }
    }

    [LibraryImport("kernel32.dll", SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static partial bool DuplicateHandle(nint from, nint what, nint to, out nint there, uint access, [MarshalAs(UnmanagedType.Bool)] bool inherit, uint options);

    [LibraryImport("kernel32.dll", SetLastError = true)]
    private static partial void* MapViewOfFile(nint memory, uint access, uint high, uint low, nuint length);

    [LibraryImport("kernel32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static partial bool UnmapViewOfFile(void* view);

    [LibraryImport("kernel32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static partial bool CloseHandle(nint handle);
}
