using System.ServiceProcess;
using DayDesk.Agent.Core;
using Microsoft.Win32;

namespace DayDesk.Agent;

/// <summary>The Windows service. Windows restarts it if it ends without a proper reason.</summary>
internal sealed class AgentService : ServiceBase
{
    private readonly CancellationTokenSource _stop = new();
    private AgentLoop? _loop;
    private HttpServerConnection? _server;
    private Task _work = Task.CompletedTask;

    public AgentService()
    {
        ServiceName = ServiceIdentity.ServiceName;
        CanShutdown = true;
    }

    protected override void OnStart(string[] args)
    {
        StopNote.Clear();
        var store = FileStore.Open(Folders.Data);
        var version = typeof(AgentService).Assembly.GetName().Version?.ToString(3) ?? "0.0.0";
        var facts = new PcFacts(Environment.MachineName, Environment.OSVersion.Version.ToString(), version, BootId());
        _server = new HttpServerConnection(new Uri(store.Server ?? Folders.DefaultServer));
        _loop = new AgentLoop(_server, store, TimeProvider.System, facts, store.EnrolmentCode ?? string.Empty);
        try
        {
            _loop.Started();
        }
        catch (IOException)
        {
            // A full disk must not stop the program. The next save tries again.
        }

        _work = Task.Run(() => WorkAsync(_loop, _stop.Token));
    }

    protected override void OnStop()
    {
        var reason = StopNote.Read() ?? StopReason.ServiceStoppedByPerson;
        End(reason);

        // A non-zero code tells Windows this stop was not planned, so it starts the service again.
        ExitCode = reason == StopReason.ServiceStoppedByPerson ? 1 : 0;
    }

    protected override void OnShutdown() => End(StopReason.WindowsShutdown);

    private static async Task WorkAsync(AgentLoop loop, CancellationToken stop)
    {
        var refused = 0;
        while (!stop.IsCancellationRequested)
        {
            TimeSpan wait;
            try
            {
                wait = await loop.RunOnceAsync(stop).ConfigureAwait(false);
            }
            catch (OperationCanceledException)
            {
                return;
            }
            catch (Exception problem)
            {
                // Only the kind of problem is written: a message could hold a person's details.
                Log.Write($"Round failed: {problem.GetType().Name}");
                wait = TimeSpan.FromMinutes(1);
            }

            if (loop.EventsRefused > refused)
            {
                Log.Write($"Events the server refused: {loop.EventsRefused - refused}");
                refused = loop.EventsRefused;
            }

            await Task.Delay(wait, stop).ConfigureAwait(ConfigureAwaitOptions.SuppressThrowing);
        }
    }

    private void End(StopReason reason)
    {
        _stop.Cancel();
        _work.Wait(TimeSpan.FromSeconds(10));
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
