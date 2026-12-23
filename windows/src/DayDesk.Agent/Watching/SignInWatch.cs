using System.ComponentModel;
using System.Diagnostics.Eventing.Reader;
using System.Globalization;
using System.Runtime.InteropServices;
using DayDesk.Agent.Core;

namespace DayDesk.Agent.Watching;

/// <summary>
/// Hears from Windows' own security log when someone fails to sign in at this PC. Windows writes that only when it is
/// told to, so this switches it on, and off again when it was off before.
/// </summary>
internal sealed class SignInWatch(Action<SignInFailure> failed) : IDisposable
{
    private static readonly TimeSpan SwitchedOnAgainAfter = TimeSpan.FromHours(1);

    private EventLogWatcher? _watcher;
    private long _switchedOnAt;

    /// <summary>What went wrong the last time, for the program's own log.</summary>
    public string? Problem { get; private set; }

    /// <summary>Call it often. A company's own rules may have switched the log off again.</summary>
    public void Follow(bool isOn)
    {
        try
        {
            if (!isOn)
            {
                Stop();
                AuditPolicy.PutBack();
                return;
            }

            if (_watcher is null || Environment.TickCount64 - _switchedOnAt > SwitchedOnAgainAfter.TotalMilliseconds)
            {
                AuditPolicy.NoteFailures();
                _switchedOnAt = Environment.TickCount64;
            }

            if (_watcher is null)
            {
                Start();
            }

            Problem = null;
        }
        catch (Exception problem) when (problem is EventLogException or Win32Exception or UnauthorizedAccessException or IOException or InvalidOperationException)
        {
            Stop();
            Problem = $"{problem.GetType().Name} {problem.HResult:X8}";
        }
    }

    public void Dispose() => Stop();

    /// <summary>The parts of the event are in this order in every Windows since Vista.</summary>
    internal static SignInFailure? Read(IReadOnlyList<object?> parts)
    {
        const int name = 5;
        const int status = 7;
        const int subStatus = 9;
        const int type = 10;
        const int program = 18;
        return parts.Count <= program ? null
            : new SignInFailure((int)Number(parts[type]), parts[name] as string, Number(parts[status]), Number(parts[subStatus]), parts[program] as string);

        static uint Number(object? value) => unchecked((uint)Convert.ToInt64(value ?? 0, CultureInfo.InvariantCulture));
    }

    private void Start()
    {
        var watcher = new EventLogWatcher(new EventLogQuery("Security", PathType.LogName, "*[System[(EventID=4625)]]"));
        watcher.EventRecordWritten += (_, news) =>
        {
            try
            {
                using var one = news.EventRecord;
                if (one is not null && Read([.. one.Properties.Select(p => p.Value)]) is { } failure && failure.IsByPerson(Environment.SystemDirectory))
                {
                    failed(failure);
                }
            }
            catch (Exception)
            {
                // One event that can't be read must not end the watching.
            }
        };
        try
        {
            watcher.Enabled = true;
        }
        catch
        {
            watcher.Dispose();
            throw;
        }

        _watcher = watcher;
    }

    private void Stop()
    {
        _watcher?.Dispose();
        _watcher = null;
    }
}

/// <summary>Windows' own switch for writing down who failed to sign in. Only administrators and Windows itself may change it.</summary>
internal static unsafe partial class AuditPolicy
{
    private const uint Success = 1;
    private const uint Failure = 2;
    private const uint Nothing = 4;
    private static readonly Guid SigningIn = new("0cce9215-69ae-11d9-bed3-505054503030");

    /// <summary>Holds what was set before DayDesk changed it.</summary>
    private static string Before => Path.Combine(Folders.Data, "sign-ins-before.txt");

    public static void NoteFailures()
    {
        var now = Now();
        if ((now & Failure) != 0)
        {
            return;
        }

        if (!File.Exists(Before))
        {
            File.WriteAllText(Before, now.ToString(CultureInfo.InvariantCulture));
        }

        Set(now | Failure);
    }

    /// <summary>Leaves Windows as it was found.</summary>
    public static void PutBack()
    {
        if (File.Exists(Before))
        {
            if (uint.TryParse(File.ReadAllText(Before), CultureInfo.InvariantCulture, out var was))
            {
                Set(was);
            }

            File.Delete(Before);
        }
    }

    internal static uint Now()
    {
        TakeRight();
        var which = SigningIn;
        if (!AuditQuerySystemPolicy(&which, 1, out var answer))
        {
            throw new Win32Exception();
        }

        var now = answer->Noted;
        AuditFree(answer);
        return now;
    }

    internal static void Set(uint noted)
    {
        TakeRight();
        // Windows adds what it is told to what it had, so the old setting goes first.
        Write(Nothing);
        if ((noted & (Success | Failure)) is var wanted and not 0)
        {
            Write(wanted);
        }
    }

    private static void Write(uint noted)
    {
        var policy = new Policy { What = SigningIn, Noted = noted };
        if (!AuditSetSystemPolicy(&policy, 1))
        {
            throw new Win32Exception();
        }
    }

    /// <summary>Even Windows' own account has to say that it wants to use this right.</summary>
    private static void TakeRight()
    {
        const uint changeAndAsk = 0x28;
        const uint on = 2;
        if (!OpenProcessToken(-1, changeAndAsk, out var token))
        {
            throw new Win32Exception();
        }

        try
        {
            var right = new Right { Count = 1, How = on };
            if (!LookupPrivilegeValue(null, "SeSecurityPrivilege", out right.Which) || !AdjustTokenPrivileges(token, false, &right, 0, 0, 0))
            {
                throw new Win32Exception();
            }
        }
        finally
        {
            CloseHandle(token);
        }
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct Policy
    {
        public Guid What;
        public uint Noted;
        public Guid Group;
    }

    [StructLayout(LayoutKind.Sequential, Pack = 4)]
    private struct Right
    {
        public uint Count;
        public long Which;
        public uint How;
    }

    [LibraryImport("advapi32.dll", SetLastError = true)]
    [return: MarshalAs(UnmanagedType.U1)]
    private static partial bool AuditQuerySystemPolicy(Guid* which, uint count, out Policy* answer);

    [LibraryImport("advapi32.dll", SetLastError = true)]
    [return: MarshalAs(UnmanagedType.U1)]
    private static partial bool AuditSetSystemPolicy(Policy* policy, uint count);

    [LibraryImport("advapi32.dll")]
    private static partial void AuditFree(void* memory);

    [LibraryImport("advapi32.dll", SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static partial bool OpenProcessToken(nint process, uint access, out nint token);

    [LibraryImport("advapi32.dll", EntryPoint = "LookupPrivilegeValueW", StringMarshalling = StringMarshalling.Utf16, SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static partial bool LookupPrivilegeValue(string? pc, string name, out long which);

    [LibraryImport("advapi32.dll", SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static partial bool AdjustTokenPrivileges(nint token, [MarshalAs(UnmanagedType.Bool)] bool none, Right* right, int size, nint before, nint length);

    [LibraryImport("kernel32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static partial bool CloseHandle(nint handle);
}
