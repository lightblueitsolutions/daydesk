using System.Runtime.InteropServices;
using System.Security.Principal;
using DayDesk.Agent.Core;
using Microsoft.Win32.SafeHandles;

namespace DayDesk.Agent;

/// <summary>Who is signed in to Windows now, asked from Windows each time instead of remembered.</summary>
internal static partial class Sessions
{
    private const int StateActive = 0;
    private const int StateDisconnected = 4;
    private const int AskInfoEx = 25;

    public static IReadOnlyList<SignedIn> Now()
    {
        var console = (int)WTSGetActiveConsoleSessionId();
        var found = new List<(SignedIn Person, bool Active)>();
        if (!WTSEnumerateSessions(0, 0, 1, out var list, out var count))
        {
            return [];
        }

        try
        {
            for (var i = 0; i < count; i++)
            {
                var row = Marshal.PtrToStructure<SessionRow>(list + (i * Marshal.SizeOf<SessionRow>()));

                // Session 0 is Windows' own.
                if (row.Id == 0 || row.State is not (StateActive or StateDisconnected))
                {
                    continue;
                }

                using var token = TokenOf(row.Id);
                if (token is not null && AccountOf(token) is { } account)
                {
                    found.Add((new SignedIn(row.Id, account, InFront: false, IsLocked(row.Id)), row.State == StateActive));
                }
            }
        }
        finally
        {
            WTSFreeMemory(list);
        }

        // One account is in use at a time: the one at the PC itself, or else the one from afar.
        var front = found.Where(f => f.Active).OrderByDescending(f => f.Person.Session == console).FirstOrDefault().Person?.Session;
        return [.. found.Select(f => f.Person with { InFront = f.Person.Session == front })];
    }

    /// <summary>Whether anyone is signed in from afar, or behind the one at the PC. Also when Windows can't say.</summary>
    public static bool IsAnyoneElsewhere()
    {
        var console = (int)WTSGetActiveConsoleSessionId();
        if (!WTSEnumerateSessions(0, 0, 1, out var list, out var count))
        {
            return true;
        }

        try
        {
            return Enumerable.Range(0, count).Select(i => Marshal.PtrToStructure<SessionRow>(list + (i * Marshal.SizeOf<SessionRow>())))
                .Any(row => row.Id != 0 && row.Id != console && row.State is (StateActive or StateDisconnected));
        }
        finally
        {
            WTSFreeMemory(list);
        }
    }

    /// <summary>The Windows sign-in of that session, without administrator rights. Null when nobody is signed in there.</summary>
    public static SafeAccessTokenHandle? TokenOf(int session)
    {
        if (WTSQueryUserToken(session, out var token))
        {
            return token;
        }

        token.Dispose();
        return null;
    }

    private static WindowsAccount? AccountOf(SafeAccessTokenHandle token)
    {
        try
        {
            using var identity = new WindowsIdentity(token.DangerousGetHandle());
            return identity.User is { } number ? WindowsAccount.Of(identity.Name, number.Value) : null;
        }
        catch (IdentityNotMappedException)
        {
            // An account that was deleted while still signed in has no name. The others go on.
            return null;
        }
    }

    internal static bool IsLocked(int session)
    {
        if (!WTSQuerySessionInformation(0, session, AskInfoEx, out var info, out var size))
        {
            // Without an answer the careful guess is that nobody is there.
            return true;
        }

        try
        {
            // WTSINFOEXW: the level, four empty bytes, the session, its state, then 0 for locked and 1 for unlocked.
            const int flags = 16;
            const int unlocked = 1;
            return size < flags + sizeof(int) || Marshal.ReadInt32(info, flags) != unlocked;
        }
        finally
        {
            WTSFreeMemory(info);
        }
    }

    [LibraryImport("kernel32.dll")]
    private static partial uint WTSGetActiveConsoleSessionId();

    [LibraryImport("wtsapi32.dll", EntryPoint = "WTSEnumerateSessionsW", SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static partial bool WTSEnumerateSessions(nint server, int reserved, int version, out nint list, out int count);

    [LibraryImport("wtsapi32.dll", SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static partial bool WTSQueryUserToken(int session, out SafeAccessTokenHandle token);

    [LibraryImport("wtsapi32.dll", EntryPoint = "WTSQuerySessionInformationW", SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static partial bool WTSQuerySessionInformation(nint server, int session, int kind, out nint info, out int size);

    [LibraryImport("wtsapi32.dll")]
    private static partial void WTSFreeMemory(nint memory);

    [StructLayout(LayoutKind.Sequential)]
    private struct SessionRow
    {
        public int Id;
        public nint Name;
        public int State;
    }
}
