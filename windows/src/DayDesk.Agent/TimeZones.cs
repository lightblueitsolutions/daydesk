using System.Runtime.InteropServices;

namespace DayDesk.Agent;

/// <summary>Finds Windows' own time zone for a name such as Asia/Kolkata, by the table that travels with Windows.</summary>
internal static partial class TimeZones
{
    public static TimeZoneInfo? Of(string name)
    {
        try
        {
            const int longest = 128;
            var found = new char[longest];
            var length = NameInWindows(name, name.Length, found, longest, out var problem);
            return problem <= 0 && length is > 0 and < longest ? TimeZoneInfo.FindSystemTimeZoneById(new string(found, 0, length)) : null;
        }
        catch (Exception problem) when (problem is DllNotFoundException or EntryPointNotFoundException or TimeZoneNotFoundException or InvalidTimeZoneException)
        {
            return null;
        }
    }

    [LibraryImport("icu.dll", EntryPoint = "ucal_getWindowsTimeZoneID", StringMarshalling = StringMarshalling.Utf16)]
    private static partial int NameInWindows(string name, int length, [Out] char[] found, int longest, out int problem);
}
