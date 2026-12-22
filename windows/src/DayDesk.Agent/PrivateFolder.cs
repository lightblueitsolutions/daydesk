using System.ComponentModel;
using System.Runtime.InteropServices;
using System.Security.AccessControl;

namespace DayDesk.Agent;

/// <summary>
/// Makes a folder that only Windows and administrators can open. It fails if the folder is
/// already there: someone else may have made it, and would then control what is inside.
/// </summary>
internal static partial class PrivateFolder
{
    // Owner and full control: administrators and Windows itself. Nobody else, nothing inherited.
    private const string Rules = "O:BAG:BAD:P(A;OICI;FA;;;SY)(A;OICI;FA;;;BA)";

    public static unsafe void Create(string folder)
    {
        var descriptor = new RawSecurityDescriptor(Rules);
        var bytes = new byte[descriptor.BinaryLength];
        descriptor.GetBinaryForm(bytes, 0);
        fixed (byte* rules = bytes)
        {
            var attributes = new SecurityAttributes { Length = sizeof(SecurityAttributes), Descriptor = (nint)rules };
            if (!CreateDirectory(folder, &attributes))
            {
                var problem = new Win32Exception(Marshal.GetLastPInvokeError());
                throw new IOException($"A private folder could not be made at {folder}: {problem.Message}", problem);
            }
        }
    }

    [LibraryImport("kernel32.dll", EntryPoint = "CreateDirectoryW", StringMarshalling = StringMarshalling.Utf16, SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static unsafe partial bool CreateDirectory(string path, SecurityAttributes* attributes);

    [StructLayout(LayoutKind.Sequential)]
    private struct SecurityAttributes
    {
        public int Length;
        public nint Descriptor;
        public int InheritHandle;
    }
}
