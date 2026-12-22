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
    private const int MostInOneBatch = 500;
    private static readonly TimeSpan RefusedRetry = TimeSpan.FromHours(1);

    private TimeSpan _nextRetry = FirstRetry;
    private TimeSpan _nextUploadRetry = FirstRetry;
    private long? _uploadFailedAt;
    private TimeSpan _uploadWait;
    private bool _sendOneByOne;

    public ServerClock Clock { get; } = new(time);

    /// <summary>False until the server's settings say otherwise: an Unassigned PC records nothing.</summary>
    public bool MayRecord => !store.KeyRefused && store.Settings is { Record: true };

    /// <summary>Events the server would never accept, for the program's own log.</summary>
    public int EventsRefused { get; private set; }

    /// <summary>
    /// Call once when the program starts. If it was running and never stopped properly while
    /// Windows stayed on, someone ended it. After a power cut Windows has started anew, so
    /// that is not reported as tampering.
    /// </summary>
    public void Started()
    {
        if (store.RunningInBoot == facts.BootId)
        {
            AddTamperEvent();
        }

        store.RunningInBoot = facts.BootId;
        store.Save();
    }

    /// <summary>A stop by a person is written down at once, so a Windows restart can't lose it.</summary>
    public void Stopped(StopReason reason)
    {
        if (reason == StopReason.ServiceStoppedByPerson)
        {
            AddTamperEvent();
        }

        store.RunningInBoot = null;
        store.Save();
    }

    /// <summary>
    /// Forgets the old key so this PC joins again as a new one. The old settings go too: a new PC
    /// is Unassigned and records nothing until the server says otherwise.
    /// </summary>
    public static void PrepareToJoinAgain(IAgentStore store)
    {
        store.DeviceKey = null;
        store.EnrolRequestId = null;
        store.Settings = null;
        store.KeyRefused = false;
    }

    /// <summary>Does one round and says how long to wait before the next.</summary>
    public async Task<TimeSpan> RunOnceAsync(CancellationToken cancel)
    {
        try
        {
            var key = store.DeviceKey ?? await EnrolAsync(cancel).ConfigureAwait(false);
            await CheckInAsync(key, cancel).ConfigureAwait(false);
            _nextRetry = FirstRetry;
            await UploadAsync(key, cancel).ConfigureAwait(false);
            return CheckInEvery;
        }
        catch (ServerUnreachableException)
        {
            var wait = _nextRetry;
            _nextRetry = Longer(wait);
            return wait;
        }
        catch (DeviceKeyRefusedException)
        {
            store.KeyRefused = true;
            store.Save();
            return RefusedRetry;
        }
        catch (ServerRefusedException)
        {
            return RefusedRetry;
        }
    }

    private async Task<string> EnrolAsync(CancellationToken cancel)
    {
        if (store.EnrolRequestId is not { } requestId)
        {
            store.EnrolRequestId = requestId = Guid.NewGuid();
            store.Save();
        }

        var request = new EnrolRequest(requestId, enrolmentCode, facts.PcName, facts.WindowsVersion, facts.ProgramVersion);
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
        if (reply.Settings is not null || store.KeyRefused)
        {
            store.KeyRefused = false;
            store.Settings = reply.Settings ?? store.Settings;
            store.Save();
        }
    }

    private static TimeSpan Longer(TimeSpan wait) => wait * 2 < LongestRetry ? wait * 2 : LongestRetry;

    /// <summary>The PC's own time is kept until the batch is made, when server time is known.</summary>
    private void AddTamperEvent() =>
        store.WaitingEvents.Add(new AgentEvent(Guid.NewGuid(), AgentEventKind.Tamper, time.GetUtcNow()));

    /// <summary>Has its own retry timing: a broken upload must not make a healthy PC look offline.</summary>
    private async Task UploadAsync(string key, CancellationToken cancel)
    {
        // Counted from Windows' own running time: the clock can be put right in between.
        if (_uploadFailedAt is { } failedAt && time.GetElapsedTime(failedAt) < _uploadWait)
        {
            return;
        }

        try
        {
            await SendWaitingEventsAsync(key, cancel).ConfigureAwait(false);
            _nextUploadRetry = FirstRetry;
            _uploadFailedAt = null;
        }
        catch (ServerUnreachableException)
        {
            _uploadFailedAt = time.GetTimestamp();
            _uploadWait = _nextUploadRetry;
            _nextUploadRetry = Longer(_nextUploadRetry);
        }
    }

    private async Task SendWaitingEventsAsync(string key, CancellationToken cancel)
    {
        // Loops twice when a repeated batch is followed by newer events.
        while (store.BatchInFlight is not null || store.WaitingEvents.Count > 0)
        {
            if (store.BatchInFlight is null)
            {
                var next = store.WaitingEvents.Take(_sendOneByOne ? 1 : MostInOneBatch);
                store.BatchInFlight = new EventBatch(Guid.NewGuid(), [.. next.Select(e => e with { At = Clock.ToServerTime(e.At) })]);
                store.Save();
            }

            var batch = store.BatchInFlight;
            try
            {
                var reply = await server.SendEventsAsync(key, batch, cancel).ConfigureAwait(false);
                EventsRefused += reply.Refused?.Count ?? 0;
            }
            catch (BatchRefusedException) when (batch.Events.Count > 1)
            {
                // One bad event must not block the rest: send them singly to find it.
                _sendOneByOne = true;
                store.BatchInFlight = null;
                store.Save();
                continue;
            }
            catch (BatchRefusedException)
            {
                EventsRefused++;
            }

            var sent = batch.Events.Select(e => e.Id).ToHashSet();
            store.WaitingEvents.RemoveAll(e => sent.Contains(e.Id));
            store.BatchInFlight = null;
            store.Save();
        }

        _sendOneByOne = false;
    }
}

/// <summary>Server time, worked out from the last check-in. The PC's own clock is never trusted.</summary>
public sealed class ServerClock(TimeProvider time)
{
    private static readonly TimeSpan FlagAbove = TimeSpan.FromMinutes(5);

    /// <summary>How far ahead the PC's clock is. Negative when it is behind.</summary>
    public TimeSpan Offset { get; private set; }

    public bool IsFlagged => Offset.Duration() > FlagAbove;

    public DateTimeOffset ServerNow() => ToServerTime(time.GetUtcNow());

    public DateTimeOffset ToServerTime(DateTimeOffset pcTime) => pcTime - Offset;

    internal void Learn(DateTimeOffset serverTime) => Offset = time.GetUtcNow() - serverTime;
}
