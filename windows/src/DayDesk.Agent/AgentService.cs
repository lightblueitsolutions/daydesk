using System.ServiceProcess;
using DayDesk.Agent.Core;
using DayDesk.Agent.Watching;
using Microsoft.Win32;

namespace DayDesk.Agent;

/// <summary>The Windows service. Windows restarts it if it ends without a proper reason.</summary>
internal sealed class AgentService : ServiceBase
{
    private readonly CancellationTokenSource _stop = new();
    private readonly Pacer _heartbeat = new(TimeProvider.System);
    private readonly Pacer _sending = new(TimeProvider.System);
    private readonly Pacer _saying = new(TimeProvider.System, shortest: TimeSpan.FromMilliseconds(200));
    private readonly Pacer _judging = new(TimeProvider.System);
    private readonly Pacer _updating = new(TimeProvider.System);
    private readonly Pacer _showing = new(TimeProvider.System, shortest: TimeSpan.FromMilliseconds(200));
    private AgentLoop? _loop;
    private HttpServerConnection? _server;
    private SpoolKeeper? _spool;
    private Supervisor? _supervisor;
    private Recorder? _recorder;
    private PcWatch? _watch;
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
        var facts = new PcFacts(Environment.MachineName, Environment.OSVersion.Version.ToString(), Installer.Version, BootId());
        _server = new HttpServerConnection(new Uri(store.Server ?? Folders.DefaultServer));
        var outbox = new Outbox(Folders.Waiting, store.OutboxKey);
        var ruleNews = new Outbox(Folders.RuleNews, store.OutboxKey);
        _loop = new AgentLoop(_server, store, TimeProvider.System, facts, store.EnrolmentCode ?? string.Empty, outbox, ruleNews) { Identity = PcHardware.Identity };
        var logs = new LogDesk(TimeProvider.System, _loop.Clock, outbox);
        _loop.IsPrivate = logs.IsPrivate;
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
        var pictures = new MediaBox(Folders.Pictures, store.OutboxKey);
        var desk = new CaptureDesk(TimeProvider.System, loop.Clock, pictures);
        var server = _server;
        var profiles = new ProfileDesk(TimeProvider.System, ruleNews, store.Server ?? Folders.DefaultServer) { Wanted = _judging.Nudge };
        var rules = new RuleDesk(TimeProvider.System, loop.Clock, ruleNews, TimeZones.Of, profiles) { Capture = desk.Ask, Said = _heartbeat.Nudge };
        var talk = new AlertDesk(TimeProvider.System, loop.Clock, ruleNews)
        {
            Said = () =>
            {
                // Whoever says something waits for the answer.
                loop.Hurry();
                _heartbeat.Nudge();
            },
        };
        loop.DisputesSent = talk.Sent;
        var sender = new MediaSender(
            _server, pictures, TimeProvider.System, loop.KeyFor, part => outbox.Has(part) || rules.IsPending(part) || ruleNews.Has(part));
        var prints = new PrintDesk(TimeProvider.System, loop.Clock, outbox, pictures) { Used = rules.Used };
        logs.Used = rules.Used;
        var live = new LiveDesk(TimeProvider.System, loop.Clock);
        var shower = new LiveSender(_server, live, TimeProvider.System, () => loop.IsCancelled ? null : store.DeviceKey);
        var update = new UpdateDesk(
            _server, TimeProvider.System, Installer.Version, Folders.Updates, () => loop.Update, () => loop.KeyInUse, () => loop.IsWatchedOrRecorded, Installer.StartUpdate);
        var wake = new WakeListener(() => loop.Wake, _heartbeat.Nudge);
        var spool = _spool = new SpoolKeeper();
        var supervisor = _supervisor = new Supervisor(loop, recorder, desk, prints, spool, logs, rules, talk, live, store.Server ?? Folders.DefaultServer, SiteLinks.Of(store.Server ?? Folders.DefaultServer), _heartbeat, _sending, _saying, _showing);
        var watch = _watch = new PcWatch(loop, logs, rules);
        loop.OldestPicture = () => pictures.Waiting().Min(i => (DateTimeOffset?)i.At);
        var farewell = new Farewell(
            _server, loop, TimeProvider.System, () => store.DeviceKey,
            stopRecording: () =>
            {
                supervisor.LookAgain();
                recorder.Stop(forGood: true);
            },
            isAllSent: () => loop.HasSentAll && pictures.Waiting().All(i => loop.KeyFor(i.Account) is null),
            sendNow: () =>
            {
                loop.Hurry();
                sender.Hurry();
                _heartbeat.Nudge();
                _sending.Nudge();
            },
            remove: () =>
            {
                // The copy that removes the program reads the approval there.
                store.Save();
                Installer.RemoveApproved();
            });
        try
        {
            Installer.ShowVersion();
        }
        catch (Exception problem) when (problem is IOException or UnauthorizedAccessException)
        {
            Log.Write($"The list of programs shows another version: {problem.GetType().Name}");
        }

        _work = Task.WhenAll(
            Task.Run(() => LeaveAsync(farewell, _stop.Token)),
            Task.Run(() => RemovalPipe.ServeAsync(() => new RemovalTalk(_server, loop, TimeProvider.System, _heartbeat.Nudge), _stop.Token)),
            Task.Run(() => _heartbeat.RunAsync(stop => RoundAsync(loop, live, supervisor, stop), _stop.Token)),
            Task.Run(() => supervisor.RunAsync(_stop.Token)),
            Task.Run(() => _sending.RunAsync(stop => SendAsync(loop, sender, pictures, stop), _stop.Token)),
            Task.Run(() => _saying.RunAsync(stop => LiveAsync(shower.SayAsync, stop), _stop.Token)),
            Task.Run(() => _showing.RunAsync(stop => LiveAsync(shower.ShowAsync, stop), _stop.Token)),
            Task.Run(() => _judging.RunAsync(stop => JudgeAsync(profiles, server, loop, stop), _stop.Token)),
            Task.Run(() => _updating.RunAsync(stop => UpdateAsync(update, stop), _stop.Token)),
            Task.Run(() => wake.RunAsync(_stop.Token)),
            Task.Run(() => watch.RunAsync(_stop.Token)),
            Task.Run(() => TickAsync(loop, recorder, desk, prints, spool, logs, rules, talk, watch, live, wake, update, supervisor, _saying, _showing, _stop.Token)));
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

    private static async Task<TimeSpan> RoundAsync(AgentLoop loop, LiveDesk live, Supervisor supervisor, CancellationToken stop)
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

        if (loop.IsOnline || loop.IsCancelled)
        {
            SayItWorks();
        }

        // The settings may have changed what happens in each Windows account, and someone may want to watch now.
        live.Follow(loop.Asked);
        supervisor.LookAgain();
        return wait;
    }

    /// <summary>The part that installed this version waits for it, and puts the one before back when it never comes.</summary>
    private static void SayItWorks()
    {
        try
        {
            if (!UpdateNotes.HasArrived(Folders.Updates, Installer.Version))
            {
                UpdateNotes.Arrived(Folders.Updates, Installer.Version);
            }
        }
        catch (Exception problem) when (problem is IOException or UnauthorizedAccessException)
        {
            // The next round says it.
        }
    }

    private static async Task<TimeSpan> JudgeAsync(ProfileDesk profiles, HttpServerConnection server, AgentLoop loop, CancellationToken stop)
    {
        try
        {
            return await profiles.RunOnceAsync(server, loop.KeyInUse, stop).ConfigureAwait(false);
        }
        catch (OperationCanceledException)
        {
            // The program is stopping.
        }
        catch (Exception problem)
        {
            Log.Write($"A profile could not be asked: {problem.GetType().Name}");
        }

        return TimeSpan.FromMinutes(1);
    }

    private static async Task<TimeSpan> UpdateAsync(UpdateDesk update, CancellationToken stop)
    {
        try
        {
            return await update.RunOnceAsync(stop).ConfigureAwait(false);
        }
        catch (OperationCanceledException)
        {
            // The program is stopping.
        }
        catch (Exception problem)
        {
            Log.Write($"Getting a newer version failed: {problem.GetType().Name}");
        }

        return TimeSpan.FromMinutes(15);
    }

    private static async Task<TimeSpan> SendAsync(AgentLoop loop, MediaSender sender, MediaBox pictures, CancellationToken stop)
    {
        try
        {
            if (loop.IsCancelled)
            {
                pictures.Clear();
            }
            else if (loop.Clock.Base.IsSure)
            {
                pictures.Clean(loop.Clock.ServerNow());
            }

            return await sender.RunOnceAsync(stop).ConfigureAwait(false);
        }
        catch (OperationCanceledException)
        {
            // The program is stopping.
        }
        catch (Exception problem)
        {
            Log.Write($"Sending pictures failed: {problem.GetType().Name}");
        }

        return TimeSpan.FromMinutes(1);
    }

    /// <summary>The removal ends this program. When it doesn't, something went wrong, and it is tried again.</summary>
    private static async Task LeaveAsync(Farewell farewell, CancellationToken stop)
    {
        while (!stop.IsCancellationRequested)
        {
            try
            {
                await farewell.RunAsync(stop).ConfigureAwait(false);
                await Task.Delay(TimeSpan.FromMinutes(5), stop).ConfigureAwait(false);
            }
            catch (OperationCanceledException)
            {
                // The program is stopping.
            }
            catch (Exception problem)
            {
                Log.Write($"The approved removal failed: {problem.GetType().Name}");
                await Task.Delay(TimeSpan.FromMinutes(1), stop).ConfigureAwait(ConfigureAwaitOptions.SuppressThrowing);
            }
        }
    }

    private static async Task<TimeSpan> LiveAsync(Func<CancellationToken, Task<TimeSpan>> round, CancellationToken stop)
    {
        try
        {
            return await round(stop).ConfigureAwait(false);
        }
        catch (OperationCanceledException)
        {
            // The program is stopping.
        }
        catch (Exception problem)
        {
            Log.Write($"Showing the screen failed: {problem.GetType().Name}");
        }

        return TimeSpan.FromMinutes(1);
    }

    private static async Task TickAsync(AgentLoop loop, Recorder recorder, CaptureDesk desk, PrintDesk prints, SpoolKeeper spool, LogDesk logs, RuleDesk rules, AlertDesk talk, PcWatch watch, LiveDesk live, WakeListener wake, UpdateDesk update, Supervisor supervisor, Pacer saying, Pacer showing, CancellationToken stop)
    {
        using var second = new PeriodicTimer(TimeSpan.FromSeconds(1));
        var told = new Dictionary<string, string?>();
        while (!stop.IsCancellationRequested)
        {
            try
            {
                await second.WaitForNextTickAsync(stop).ConfigureAwait(false);
                recorder.Tick();
                logs.Tick();
                desk.Follow(loop.Asked, loop.RulesFor);
                live.Follow(loop.Asked);
                rules.Follow(loop.Asked);
                talk.Follow(loop.Asked);
                if (rules.Tick() | talk.Tick() | desk.Tick() | live.Tick())
                {
                    supervisor.LookAgain();
                }

                if (live.HasAnswers)
                {
                    saying.Nudge();
                }

                if (live.HasPictures)
                {
                    showing.Nudge();
                }

                Tell("activity", recorder.Problem);
                Tell("pictures", desk.Problem);
                Tell("printing", prints.Problem);
                Tell("print files", spool.Problem);
                Tell("logs of the computer", logs.Problem);
                Tell("rules", rules.Problem);
                Tell("profiles", rules.ProfileProblem);
                Tell("alerts", talk.Problem);
                Tell("watching the computer", watch.Problem);
                Tell("live view", live.Problem);
                Tell("wake-up", wake.Problem);
                Tell("update", update.Problem);
            }
            catch (OperationCanceledException)
            {
                // The program is stopping.
            }
            catch (Exception problem)
            {
                Tell("each second", problem.GetType().Name);
            }
        }

        // Said once, not each second. What couldn't be written now is written with the next minute.
        void Tell(string where, string? problem)
        {
            if (problem is not null && problem != told.GetValueOrDefault(where))
            {
                Log.Write($"Something went wrong, {where}: {problem}");
            }

            told[where] = problem;
        }
    }

    private void End(StopReason reason)
    {
        _stop.Cancel();
        try
        {
            _work.Wait(TimeSpan.FromSeconds(10));
        }
        catch (AggregateException problem)
        {
            // One part had ended by itself. The stop is still written down.
            Log.Write($"A part of the program had ended: {problem.InnerException?.GetType().Name}");
        }

        _recorder?.Stop();
        _supervisor?.Dispose();
        _spool?.Dispose();
        _watch?.Dispose();
        _loop?.Stopped(reason);
        _server?.Dispose();
    }

    /// <summary>Windows counts its starts; the number tells a kill apart from a power cut.</summary>
    internal static string BootId() =>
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

    /// <summary>What rules did, which goes to the site on its own.</summary>
    public static string RuleNews { get; } = Path.Combine(Data, "waiting-rules");

    /// <summary>A newer version on its way, and what became of it.</summary>
    public static string Updates { get; } = Path.Combine(Data, "updates");

    public static string Pictures { get; } = Path.Combine(Data, "waiting-pictures");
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
