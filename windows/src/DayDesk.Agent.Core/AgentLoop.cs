namespace DayDesk.Agent.Core;

/// <summary>
/// The program's heartbeat: join once, check in each minute, send waiting events.
/// Times follow docs/04-architecture.md sections 3.3 and 19.
/// </summary>
public sealed class AgentLoop(
    IServerConnection server,
    IAgentStore store,
    TimeProvider time,
    PcFacts facts,
    string enrolmentCode)
{
    private static readonly TimeSpan CheckInEvery = TimeSpan.FromMinutes(1);
    private static readonly TimeSpan FirstRetry = TimeSpan.FromSeconds(10);
    private static readonly TimeSpan LongestRetry = TimeSpan.FromMinutes(15);
    private static readonly TimeSpan RefusedRetry = TimeSpan.FromHours(1);

    private TimeSpan _nextRetry = FirstRetry;
    private bool _keyRefused;

    public ServerClock Clock { get; } = new(time);

    /// <summary>False until the server's settings say otherwise: an Unassigned PC records nothing.</summary>
    public bool MayRecord => !_keyRefused && store.Settings is { Record: true };

    /// <summary>
    /// Call once when the program starts. If it was running and never stopped properly while
    /// Windows stayed on, someone ended it. After a power cut Windows has started anew, so
    /// that is not reported as tampering.
    /// </summary>
    public void Started()
    {
        if (store.RunningInBoot == facts.BootId)
        {
            store.WaitingEvents.Add(new AgentEvent(Guid.NewGuid(), AgentEventKind.Tamper, Clock.ServerNow()));
        }

        store.RunningInBoot = facts.BootId;
        store.Save();
    }

    /// <summary>A stop by a person leaves the mark in place, so the next start reports it.</summary>
    public void Stopped(StopReason reason)
    {
        if (reason == StopReason.ServiceStoppedByPerson)
        {
            return;
        }

        store.RunningInBoot = null;
        store.Save();
    }

    /// <summary>Does one round and says how long to wait before the next.</summary>
    public async Task<TimeSpan> RunOnceAsync(CancellationToken cancel)
    {
        try
        {
            var key = store.DeviceKey ?? await EnrolAsync(cancel).ConfigureAwait(false);
            await CheckInAsync(key, cancel).ConfigureAwait(false);
            await SendWaitingEventsAsync(key, cancel).ConfigureAwait(false);
            _keyRefused = false;
            _nextRetry = FirstRetry;
            return CheckInEvery;
        }
        catch (ServerUnreachableException)
        {
            var wait = _nextRetry;
            _nextRetry = wait * 2 < LongestRetry ? wait * 2 : LongestRetry;
            return wait;
        }
        catch (DeviceKeyRefusedException)
        {
            _keyRefused = true;
            return RefusedRetry;
        }
        catch (ServerRefusedException)
        {
            return RefusedRetry;
        }
    }

    private async Task<string> EnrolAsync(CancellationToken cancel)
    {
        var request = new EnrolRequest(enrolmentCode, facts.PcName, facts.WindowsVersion, facts.ProgramVersion);
        var reply = await server.EnrolAsync(request, cancel).ConfigureAwait(false);
        store.DeviceKey = reply.DeviceKey;
        store.Save();
        return reply.DeviceKey;
    }

    private async Task CheckInAsync(string key, CancellationToken cancel)
    {
        var request = new CheckInRequest(store.Settings?.Version ?? 0, facts.ProgramVersion, time.GetUtcNow());
        var reply = await server.CheckInAsync(key, request, cancel).ConfigureAwait(false);
        Clock.Learn(reply.ServerTime);
        if (reply.Settings is not null)
        {
            store.Settings = reply.Settings;
            store.Save();
        }
    }

    private async Task SendWaitingEventsAsync(string key, CancellationToken cancel)
    {
        // Loops twice when a repeated batch is followed by newer events.
        while (store.BatchInFlight is not null || store.WaitingEvents.Count > 0)
        {
            if (store.BatchInFlight is null)
            {
                store.BatchInFlight = new EventBatch(Guid.NewGuid(), [.. store.WaitingEvents]);
                store.Save();
            }

            var batch = store.BatchInFlight;
            await server.SendEventsAsync(key, batch, cancel).ConfigureAwait(false);
            var sent = batch.Events.Select(e => e.Id).ToHashSet();
            store.WaitingEvents.RemoveAll(e => sent.Contains(e.Id));
            store.BatchInFlight = null;
            store.Save();
        }
    }
}

/// <summary>Server time, worked out from the last check-in. The PC's own clock is never trusted.</summary>
public sealed class ServerClock(TimeProvider time)
{
    private static readonly TimeSpan FlagAbove = TimeSpan.FromMinutes(5);

    /// <summary>How far ahead the PC's clock is. Negative when it is behind.</summary>
    public TimeSpan Offset { get; private set; }

    public bool IsFlagged => Offset.Duration() > FlagAbove;

    public DateTimeOffset ServerNow() => time.GetUtcNow() - Offset;

    internal void Learn(DateTimeOffset serverTime) => Offset = time.GetUtcNow() - serverTime;
}
