using System.Runtime.InteropServices;

namespace DayDesk.Agent.Helper;

/// <summary>Apps from the Microsoft Store, and Windows' own that come from there.</summary>
internal static partial class StoreApp
{
    /// <summary>What the Start menu calls the app that this program belongs to. Null for a program that isn't from the Store.</summary>
    /// <param name="isSure">False when Windows gave no answer this time, for example because the program has just ended.</param>
    public static unsafe string? NameOf(int process, out bool isSure)
    {
        const int fromNoStore = 15703; // APPMODEL_ERROR_NO_APPLICATION
        const uint onlyItsName = 0x1000;
        const int longest = 200;
        const int asPeopleSeeIt = 0;
        var handle = process == 0 ? 0 : OpenProcess(onlyItsName, inherit: false, process);
        isSure = false;
        if (handle == 0)
        {
            return null;
        }

        var id = stackalloc char[longest];
        try
        {
            var length = longest;
            if (GetApplicationUserModelId(handle, ref length, id) is not 0 and var answer)
            {
                isSure = answer == fromNoStore;
                return null;
            }
        }
        finally
        {
            CloseHandle(handle);
        }

        if (SHParseDisplayName(@"shell:AppsFolder\" + new string(id), 0, out var place, 0, out _) != 0)
        {
            return null;
        }

        try
        {
            if (SHGetNameFromIDList(place, asPeopleSeeIt, out var name) != 0)
            {
                return null;
            }

            try
            {
                isSure = true;
                return Marshal.PtrToStringUni(name);
            }
            finally
            {
                Marshal.FreeCoTaskMem(name);
            }
        }
        finally
        {
            Marshal.FreeCoTaskMem(place);
        }
    }

    [LibraryImport("kernel32.dll")]
    private static partial nint OpenProcess(uint rights, [MarshalAs(UnmanagedType.Bool)] bool inherit, int process);

    [LibraryImport("kernel32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static partial bool CloseHandle(nint handle);

    [LibraryImport("kernel32.dll")]
    private static unsafe partial int GetApplicationUserModelId(nint process, ref int length, char* id);

    [LibraryImport("shell32.dll", StringMarshalling = StringMarshalling.Utf16)]
    private static partial int SHParseDisplayName(string name, nint context, out nint place, uint wanted, out uint found);

    [LibraryImport("shell32.dll")]
    private static partial int SHGetNameFromIDList(nint place, int how, out nint name);
}
