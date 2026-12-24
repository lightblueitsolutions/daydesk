using System.ComponentModel;
using System.Diagnostics;
using System.IO.Pipes;
using System.Runtime.InteropServices;
using System.Security.AccessControl;
using System.Security.Principal;
using System.Threading.Channels;
using DayDesk.Agent.Core;
using Microsoft.Win32.SafeHandles;

namespace DayDesk.Agent;

/// <summary>
/// The part of the program that runs in one Windows account, because Windows shows windows and
/// screens only to someone who is signed in. It has that person's rights and no more. They talk
/// over a pipe that only this person and Windows itself can open.
/// </summary>
internal sealed partial class HelperProcess : IDisposable
{
    private static readonly TimeSpan TimeToConnect = TimeSpan.FromSeconds(60);
    private const long SignOutTakes = 5 * 60 * 1000;

    private readonly CancellationTokenSource _stop = new();
    private readonly NamedPipeServerStream _pipe;
    private readonly Process _process;
    private readonly Frames _frames;
    private readonly Channel<ServiceNews> _toTell = Channel.CreateUnbounded<ServiceNews>();
    private HelperOrders? _told;
    private int _said;
    private volatile bool _heard;
    private volatile bool _endedByUs;
    private long _signingOutAt;

    private HelperProcess(NamedPipeServerStream pipe, Process process)
    {
        _pipe = pipe;
        _process = process;
        _frames = new Frames(pipe);
    }

    public bool HasEnded => _process.HasExited;

    /// <summary>How it ended. Ask only when HasEnded.</summary>
    public HelperEnd End =>
        Interlocked.Read(ref _signingOutAt) is > 0 and var at && Environment.TickCount64 - at < SignOutTakes ? HelperEnd.SigningOut
        : _endedByUs || !_heard || IsCrash(_process.ExitCode) ? HelperEnd.Trouble
        : HelperEnd.ByPerson;

    /// <summary>Whether it said something since the last time this was asked.</summary>
    public bool WasHeard() => Interlocked.Exchange(ref _said, 0) == 1;

    /// <summary>Ends one that doesn't answer. Someone may have halted it, so this counts as ended by a person.</summary>
    public void EndSilent() => EndProcess();

    /// <summary>Ends one in which something hangs by no fault of the person.</summary>
    public void EndStuck() => EndProcess(byUs: true);

    /// <summary>Windows' own codes for a program that failed by itself start with C or E. Task Manager gives 1.</summary>
    internal static bool IsCrash(int code) => (uint)code >> 28 is 0xC or 0xE;

    /// <summary>Windows' own codes for a program that an antivirus, or a rule about programs, doesn't let start.</summary>
    internal static bool IsHeldBack(Exception problem) => problem is Win32Exception { NativeErrorCode: 225 or 226 or 1260 or 4551 };

    public static HelperProcess Start(int session, Action<HelperReport> report)
    {
        using var token = Sessions.TokenOf(session) ?? throw new InvalidOperationException("Nobody is signed in there.");
        using var identity = new WindowsIdentity(token.DangerousGetHandle());
        var name = "DayDesk-" + Guid.NewGuid().ToString("N");
        var pipe = MakePipe(name, identity.User!);
        try
        {
            var helper = new HelperProcess(pipe, StartInAccount(token, $"\"{Environment.ProcessPath}\" helper {name}"));
            _ = helper.ListenAsync(report);
            return helper;
        }
        catch
        {
            pipe.Dispose();
            throw;
        }
    }

    /// <summary>Tells it only what changed, and never waits for it: one slow helper must not hold up another.</summary>
    public void Tell(HelperOrders orders)
    {
        if (_told != orders)
        {
            _told = orders;
            _toTell.Writer.TryWrite(new ServiceNews(orders));
        }
    }

    /// <summary>Gives it the copy of a print job that it asked for. Null when there is none.</summary>
    public void Give(Guid job, byte[]? file)
    {
        const int mostWaiting = 200;
        if (_toTell.Reader.Count > mostWaiting)
        {
            // It asks and never listens.
            return;
        }

        var place = 0L;
        try
        {
            place = file is null ? 0 : SharedBytes.Give(_process, file);
        }
        catch (Exception problem) when (problem is Win32Exception or IOException or InvalidOperationException or OutOfMemoryException)
        {
            Log.Write($"A print job's copy could not be given: {problem.GetType().Name} {problem.HResult:X8}");
        }

        _toTell.Writer.TryWrite(new ServiceNews(Spool: new SpoolAnswer(job, place, place == 0 ? 0 : file!.Length)));
    }

    /// <summary>Closing the pipe is the sign for the helper to end. One that doesn't is ended.</summary>
    public void Dispose()
    {
        _stop.Cancel();
        _pipe.Dispose();
        try
        {
            if (!_process.WaitForExit(TimeSpan.FromSeconds(3)))
            {
                _process.Kill();
            }
        }
        catch (Exception problem) when (problem is InvalidOperationException or Win32Exception)
        {
            // It has just ended by itself.
        }

        _process.Dispose();
        _stop.Dispose();
    }

    private async Task ListenAsync(Action<HelperReport> report)
    {
        try
        {
            await _pipe.WaitForConnectionAsync(_stop.Token).WaitAsync(TimeToConnect, _stop.Token).ConfigureAwait(false);
            if (!GetNamedPipeClientProcessId(_pipe.SafePipeHandle, out var caller) || caller != _process.Id)
            {
                throw new InvalidDataException("Another program opened the helper's pipe.");
            }

            _heard = true;
            _ = TellAllAsync();
            while (await _frames.ReadAsync<HelperReport>(_stop.Token).ConfigureAwait(false) is { } message)
            {
                Interlocked.Exchange(ref _said, 1);
                if (message.SigningOut)
                {
                    Interlocked.Exchange(ref _signingOutAt, Environment.TickCount64);
                }

                try
                {
                    report(message);
                }
                catch (Exception problem) when (problem is IOException or UnauthorizedAccessException)
                {
                    // A full disk is no reason to end the helper. The next save tries again.
                    Log.Write($"What the helper said could not be saved: {problem.GetType().Name}");
                }
            }
        }
        catch (Exception problem)
        {
            if (!_stop.IsCancellationRequested)
            {
                Log.Write($"The helper's pipe failed: {problem.GetType().Name}");
            }
        }

        // A helper that can't be reached is no use. The supervisor starts another.
        if (!_stop.IsCancellationRequested)
        {
            await Task.Delay(TimeSpan.FromSeconds(3)).ConfigureAwait(false);
            EndProcess(byUs: true);
        }
    }

    private async Task TellAllAsync()
    {
        try
        {
            await foreach (var news in _toTell.Reader.ReadAllAsync(_stop.Token).ConfigureAwait(false))
            {
                await _frames.WriteAsync(news, _stop.Token).ConfigureAwait(false);
            }
        }
        catch (Exception problem) when (problem is IOException or OperationCanceledException or ObjectDisposedException)
        {
            // The pipe closed. Whoever listens on it deals with that.
        }
    }

    private void EndProcess(bool byUs = false)
    {
        try
        {
            if (!_process.HasExited)
            {
                _endedByUs = byUs;
                _process.Kill();
            }
        }
        catch (Exception problem) when (problem is InvalidOperationException or Win32Exception)
        {
            // It has ended already.
        }
    }

    private static NamedPipeServerStream MakePipe(string name, SecurityIdentifier person)
    {
        var rules = new PipeSecurity();
        rules.AddAccessRule(new PipeAccessRule(new SecurityIdentifier(WellKnownSidType.NetworkSid, null), PipeAccessRights.FullControl, AccessControlType.Deny));
        rules.AddAccessRule(new PipeAccessRule(new SecurityIdentifier(WellKnownSidType.LocalSystemSid, null), PipeAccessRights.FullControl, AccessControlType.Allow));
        rules.AddAccessRule(new PipeAccessRule(person, PipeAccessRights.ReadWrite, AccessControlType.Allow));
        return NamedPipeServerStreamAcl.Create(
            name, PipeDirection.InOut, maxNumberOfServerInstances: 1, PipeTransmissionMode.Byte,
            PipeOptions.Asynchronous | PipeOptions.FirstPipeInstance, inBufferSize: 0, outBufferSize: 0, rules);
    }

    private static unsafe Process StartInAccount(SafeAccessTokenHandle token, string commandLine)
    {
        const uint newConsoleFree = 0x08000000;
        const uint unicodeEnvironment = 0x00000400;
        var environment = AccountEnvironment.Of(token);
        fixed (char* desktop = "winsta0\\default")
        fixed (char* command = (commandLine + '\0').ToCharArray())
        fixed (char* variables = environment)
        {
            var start = new StartupInfo { Size = sizeof(StartupInfo), Desktop = desktop };
            if (!CreateProcessAsUser(
                token, Environment.ProcessPath!, command, 0, 0, inherit: false, newConsoleFree | unicodeEnvironment, variables,
                Folders.Program, ref start, out var made))
            {
                throw new Win32Exception(Marshal.GetLastPInvokeError());
            }

            // The process can't be mistaken for another while its handle is open.
            try
            {
                var process = Process.GetProcessById(made.ProcessId);
                _ = process.SafeHandle;
                return process;
            }
            finally
            {
                CloseHandle(made.Thread);
                CloseHandle(made.Process);
            }
        }
    }

    [LibraryImport("advapi32.dll", EntryPoint = "CreateProcessAsUserW", StringMarshalling = StringMarshalling.Utf16, SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static unsafe partial bool CreateProcessAsUser(
        SafeAccessTokenHandle token, string program, char* commandLine, nint processRules, nint threadRules,
        [MarshalAs(UnmanagedType.Bool)] bool inherit, uint flags, char* environment, string folder,
        ref StartupInfo start, out ProcessMade made);

    [LibraryImport("kernel32.dll", SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static partial bool GetNamedPipeClientProcessId(SafePipeHandle pipe, out int process);

    [LibraryImport("kernel32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static partial bool CloseHandle(nint handle);

    [StructLayout(LayoutKind.Sequential)]
    private unsafe struct StartupInfo
    {
        public int Size;
        public char* Reserved;
        public char* Desktop;
        public char* Title;
        public int X;
        public int Y;
        public int Width;
        public int Height;
        public int Columns;
        public int Rows;
        public int Fill;
        public int Flags;
        public short ShowWindow;
        public short ReservedLength;
        public nint ReservedBytes;
        public nint Input;
        public nint Output;
        public nint Error;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct ProcessMade
    {
        public nint Process;
        public nint Thread;
        public int ProcessId;
        public int ThreadId;
    }
}

/// <summary>The settings that Windows gives a program of this account, without those that load other code into it.</summary>
internal static partial class AccountEnvironment
{
    private static readonly string[] LoadsCode = ["DOTNET_", "COMPlus_", "CORECLR_", "COR_"];

    public static char[] Of(SafeAccessTokenHandle token)
    {
        if (!CreateEnvironmentBlock(out var block, token, inherit: false))
        {
            throw new Win32Exception(Marshal.GetLastPInvokeError());
        }

        try
        {
            var kept = new List<string>();
            for (var at = block; Marshal.PtrToStringUni(at) is { Length: > 0 } line; at += (line.Length + 1) * sizeof(char))
            {
                if (IsHarmless(line))
                {
                    kept.Add(line);
                }
            }

            return (string.Join('\0', kept) + "\0\0").ToCharArray();
        }
        finally
        {
            DestroyEnvironmentBlock(block);
        }
    }

    internal static bool IsHarmless(string line) =>
        !Array.Exists(LoadsCode, start => line.StartsWith(start, StringComparison.OrdinalIgnoreCase));

    [LibraryImport("userenv.dll", SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static partial bool CreateEnvironmentBlock(
        out nint block, SafeAccessTokenHandle token, [MarshalAs(UnmanagedType.Bool)] bool inherit);

    [LibraryImport("userenv.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static partial bool DestroyEnvironmentBlock(nint block);
}
