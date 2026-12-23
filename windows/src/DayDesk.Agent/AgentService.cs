using System.ServiceProcess;
using DayDesk.Agent.Core;
using Microsoft.Win32;

namespace DayDesk.Agent;

/// <summary>The Windows service. Windows restarts it if it ends without a proper reason.</summary>
internal sealed class AgentService : ServiceBase
{
    private readonly CancellationTokenSource _stop = new();
    private readonly Pacer _heartbeat = new(TimeProvider.System);
    private AgentLoop? _loop;
    private HttpServerConnection? _server;
    private Supervisor? _supervisor;
    private Recorder? _recorder;
    private Task _work = Task.CompletedTask;

    public AgentService()
    {
        ServiceName = ServiceIdentity.ServiceName;
        CanShutdown = true;
        CanHandleSessionChangeEvent = true;
    }

    protected override void OnStart(string[] args)
    {
        StopNote.Clear();
        Installer.DeleteOldPrograms(Folders.Program);
        var store = FileStore.Open(Folders.Data);
        var version = typeof(AgentService).Assembly.GetName().Version?.ToString(3) ?? "0.0.0";
        var facts = new PcFacts(Environment.MachineName, Environment.OSVersion.Version.ToString(), version, BootId());
        _server = new HttpServerConnection(new Uri(store.Server ?? Folders.DefaultServer));
        var outbox = new Outbox(Folders.Waiting, store.OutboxKey);
        _loop = new AgentLoop(_server, store, TimeProvider.System, facts, store.EnrolmentCode ?? string.Empty, outbox);
        try
        {
            _loop.Started();
        }
        catch (IOException)
        {
            // A full disk must not stop the program. The next save tries again.
        }

        var loop = _loop;
        var recorder = _recorder = new Recorder(TimeProvider.System, loop.Clock, outbox);
        loop.TimeLearned += recorder.Move;
        var supervisor = _supervisor = new Supervisor(loop, recorder, _heartbeat);
        _work = Task.WhenAll(
            Task.Run(() => _heartbeat.RunAsync(stop => RoundAsync(loop, supervisor, stop), _stop.Token)),
            Task.Run(() => supervisor.RunAsync(_stop.Token)),
            Task.Run(() => TickAsync(recorder, _stop.Token)));
    }

    /// <summary>Someone signed in or out, locked the PC, or another account came to the front.</summary>
    protected override void OnSessionChange(SessionChangeDescription changeDescription) => _supervisor?.LookAgain();

    protected override void OnStop()
    {
        var reason = StopNote.Read() ?? StopReason.ServiceStoppedByPerson;
        End(reason);

        // A non-zero code tells Windows this stop was not planned, so it starts the service again.
        ExitCode = reason == StopReason.ServiceStoppedByPerson ? 1 : 0;
    }

    protected override void OnShutdown() => End(StopReason.WindowsShutdown);

    private static async Task<TimeSpan> RoundAsync(AgentLoop loop, Supervisor supervisor, CancellationToken stop)
    {
        var refused = loop.Refused;
        var wait = TimeSpan.FromMinutes(1);
        try
        {
            wait = await loop.RunOnceAsync(stop).ConfigureAwait(false);
        }
        catch (Exception problem) when (problem is not OperationCanceledException)
        {
            // Only the kind of problem is written: a message could hold a person's details.
            Log.Write($"Round failed: {problem.GetType().Name}");
        }
        catch (OperationCanceledException)
        {
            // The program is stopping.
        }

        if (loop.Refused > refused)
        {
            Log.Write($"The server refused {loop.Refused - refused} of what was sent");
        }

        // The settings may have changed what happens in each Windows account.
        supervisor.LookAgain();
        return wait;
    }

    private static async Task TickAsync(Recorder recorder, CancellationToken stop)
    {
        using var second = new PeriodicTimer(TimeSpan.FromSeconds(1));
        string? lastProblem = null;
        while (!stop.IsCancellationRequested)
        {
            try
            {
                await second.WaitForNextTickAsync(stop).ConfigureAwait(false);
                recorder.Tick();
                lastProblem = null;
            }
            catch (OperationCanceledException)
            {
                // The program is stopping.
            }
            catch (Exception problem)
            {
                // Said once, not each second. What couldn't be written now is written with the next minute.
                if (lastProblem != problem.GetType().Name)
                {
                    lastProblem = problem.GetType().Name;
                    Log.Write($"Activity could not be kept: {lastProblem}");
                }
            }
        }
    }

    private void KeepWhatThereIs()
    {
        try
        {
            _recorder?.Stop();
        }
        catch (Exception problem) when (problem is IOException or UnauthorizedAccessException)
        {
            Log.Write($"The last minutes could not be kept: {problem.GetType().Name}");
        }
    }

    private void End(StopReason reason)
    {
        _stop.Cancel();
        _work.Wait(TimeSpan.FromSeconds(10));
        KeepWhatThereIs();
        _supervisor?.Dispose();
        _loop?.Stopped(reason);
        _server?.Dispose();
    }

    /// <summary>Windows counts its starts; the number tells a kill apart from a power cut.</summary>
    private static string BootId() =>
        Registry.GetValue(
            @"HKEY_LOCAL_MACHINE\SYSTEM\CurrentControlSet\Control\Session Manager\Memory Management\PrefetchParameters",
            "BootId",
            null)?.ToString() ?? "unknown";
}

/// <summary>
/// A short-lived note left by the installer before it stops the service on purpose. It sits in
/// the administrators-only folder and counts for one minute.
/// </summary>
internal static class StopNote
{
    private static string FilePath => Path.Combine(Folders.Data, "planned-stop.txt");

    public static void Leave(StopReason reason) => File.WriteAllText(FilePath, reason.ToString());

    public static void Clear()
    {
        // Deleting fails when the whole folder is gone, and that must not stop the program.
        if (File.Exists(FilePath))
        {
            File.Delete(FilePath);
        }
    }

    public static StopReason? Read()
    {
        if (!File.Exists(FilePath) || DateTime.UtcNow - File.GetLastWriteTimeUtc(FilePath) > TimeSpan.FromMinutes(1))
        {
            return null;
        }

        return Enum.TryParse<StopReason>(File.ReadAllText(FilePath), out var reason) ? reason : null;
    }
}

internal static class Folders
{
    public const string DefaultServer = "https://monitor.daydesk.in";

    public static string Program { get; } =
        Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), "DayDesk");

    public static string Data { get; } =
        Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.CommonApplicationData), "DayDesk");

    /// <summary>What waits for the site.</summary>
    public static string Waiting { get; } = Path.Combine(Data, "waiting");
}

internal static class Log
{
    public static void Write(string line)
    {
        try
        {
            var path = Path.Combine(Folders.Data, "program.log");
            if (File.Exists(path) && new FileInfo(path).Length > 1_000_000)
            {
                File.Move(path, path + ".old", overwrite: true);
            }

            File.AppendAllText(path, $"{DateTime.UtcNow:O} {line}{Environment.NewLine}");
        }
        catch (IOException)
        {
            // A full disk must not stop the program.
        }
    }
}
