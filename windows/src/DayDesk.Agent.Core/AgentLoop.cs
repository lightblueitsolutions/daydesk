using System.Text.Json;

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
    private static readonly TimeSpan Soon = TimeSpan.FromSeconds(2);
    private const int MostEvents = 500;
    private const int MostNotices = 50;
    private static readonly TimeSpan RefusedRetry = TimeSpan.FromHours(1);
    private static readonly TimeSpan HelperEventsEvery = TimeSpan.FromMinutes(10);

    private TimeSpan _nextRetry = FirstRetry;
    private TimeSpan _nextUploadRetry = FirstRetry;
    private long? _uploadFailedAt;
    private TimeSpan _uploadWait;
    private bool _sendOneByOne;
    private string? _hardwareSent;
    private bool _settingsAsked;
    private long? _helperEventAt;

    // The heartbeat, Windows' own messages and the helpers all touch the store.
    private readonly Lock _gate = new();

    public ServerClock Clock { get; } = new(time);

    /// <summary>False until the server's settings say otherwise: an Unassigned PC records nothing.</summary>
    public bool MayRecord => !store.KeyRefused && store.Settings is { Record: true };

    /// <summary>What the server would never accept, for the program's own log.</summary>
    public int Refused { get; private set; }

    /// <summary>The Windows account that is in use now, or null when nobody is signed in.</summary>
    public WindowsAccount? AccountInUse { get; set; }

    /// <summary>What the PC is made of, or null while that isn't known yet.</summary>
    public HardwareFacts? Hardware { get; set; }

    /// <summary>
    /// What the program's helper does in one Windows account, or null when nothing of DayDesk runs
    /// there. Nothing is captured before the person has confirmed the notice.
    /// </summary>
    public HelperOrders? OrdersFor(SignedIn session)
    {
        lock (_gate)
        {
            if (!MayRecord || store.Settings is not { Company.Length: > 0, NoticeVersion: > 0 } settings
                || !settings.For(session.Account).Record)
            {
                return null;
            }

            var notice = new NoticeOrder(settings.NoticeVersion, settings.Company, IsOwnPc: !settings.WholePcSignals);
            var told = store.NoticesConfirmed.GetValueOrDefault(session.Account.Fingerprint) is { } read
                && read.Version >= notice.Version && read.IsOwnPc == notice.IsOwnPc;
            return new HelperOrders(
                Capture: told && session is { InFront: true, IsLocked: false },
                Notice: told ? null : notice);
        }
    }

    /// <summary>Says whether this confirmation is new. An answer to a notice that isn't asked for counts for nothing.</summary>
    public bool ConfirmNotice(WindowsAccount account, NoticeOrder shown)
    {
        lock (_gate)
        {
            if (OrdersFor(new SignedIn(0, account, InFront: false, IsLocked: false))?.Notice != shown)
            {
                return false;
            }

            store.NoticesConfirmed[account.Fingerprint] = new NoticeRead(shown.Version, shown.IsOwnPc);
            store.WaitingNotices.Add(new NoticeConfirmation(Guid.NewGuid(), account.Fingerprint, shown.Version, time.GetUtcNow()));
            store.Save();
            return true;
        }
    }

    /// <summary>Someone ended the part of the program that runs in a Windows account. Ten times in a row is one event.</summary>
    public void HelperEnded()
    {
        lock (_gate)
        {
            if (_helperEventAt is { } last && time.GetElapsedTime(last) < HelperEventsEvery)
            {
                return;
            }

            _helperEventAt = time.GetTimestamp();
            AddTamperEvent();
            store.Save();
        }
    }

    /// <summary>
    /// Call once when the program starts. If it was running and never stopped properly while
    /// Windows stayed on, someone ended it. After a power cut Windows has started anew, so
    /// that is not reported as tampering.
    /// </summary>
    public void Started()
    {
        lock (_gate)
        {
            if (store.RunningInBoot == facts.BootId)
            {
                AddTamperEvent();
            }

            store.RunningInBoot = facts.BootId;
            store.Save();
        }
    }

    /// <summary>A stop by a person is written down at once, so a Windows restart can't lose it.</summary>
    public void Stopped(StopReason reason)
    {
        lock (_gate)
        {
            if (reason == StopReason.ServiceStoppedByPerson)
            {
                AddTamperEvent();
            }

            store.RunningInBoot = null;
            store.Save();
        }
    }

    /// <summary>
    /// Forgets the old key so this PC joins again as a new one. The old settings go too: a new PC
    /// is Unassigned and records nothing until the server says otherwise. It may be another
    /// company's, so everyone reads the notice again.
    /// </summary>
    public static void PrepareToJoinAgain(IAgentStore store)
    {
        store.DeviceKey = null;
        store.EnrolRequestId = null;
        store.Settings = null;
        store.KeyRefused = false;
        store.NoticesConfirmed.Clear();
        store.AccountsNamed.Clear();
        store.WaitingNotices.Clear();
        store.BatchInFlight = null;
    }

    /// <summary>Does one round and says how long to wait before the next.</summary>
    public async Task<TimeSpan> RunOnceAsync(CancellationToken cancel)
    {
        try
        {
            var key = store.DeviceKey ?? await EnrolAsync(cancel).ConfigureAwait(false);
            var accountTold = await CheckInAsync(key, cancel).ConfigureAwait(false);
            _nextRetry = FirstRetry;
            await UploadAsync(key, cancel).ConfigureAwait(false);

            // The first settings after a set-up allow the account to be named, so it is named at once.
            return accountTold == AccountToName() ? CheckInEvery : Soon;
        }
        catch (ServerUnreachableException)
        {
            var wait = _nextRetry;
            _nextRetry = Longer(wait);
            return wait;
        }
        catch (DeviceKeyRefusedException)
        {
            lock (_gate)
            {
                store.KeyRefused = true;
                store.Save();
            }

            return RefusedRetry;
        }
        catch (ServerRefusedException)
        {
            return RefusedRetry;
        }
    }

    private async Task<string> EnrolAsync(CancellationToken cancel)
    {
        Guid requestId;
        lock (_gate)
        {
            requestId = store.EnrolRequestId ??= Guid.NewGuid();
            store.Save();
        }

        var request = new EnrolRequest(requestId, enrolmentCode, facts.PcName, facts.WindowsVersion, facts.ProgramVersion);
        var reply = await server.EnrolAsync(request, cancel).ConfigureAwait(false);
        lock (_gate)
        {
            store.DeviceKey = reply.DeviceKey;
            store.Save();
        }

        return reply.DeviceKey;
    }

    /// <summary>Answers with the account that it named.</summary>
    private async Task<WindowsAccount?> CheckInAsync(string key, CancellationToken cancel)
    {
        var account = AccountToName();

        // Asked for once after each start: a new version of the program may read more in them than the one that kept them.
        var known = _settingsAsked ? store.Settings?.Version ?? 0 : 0;
        var request = new CheckInRequest(known, facts.ProgramVersion, time.GetUtcNow(), account);
        var reply = await server.CheckInAsync(key, request, cancel).ConfigureAwait(false);
        Clock.Learn(reply.ServerTime);
        _settingsAsked = true;
        lock (_gate)
        {
            if (reply.Settings is not null || store.KeyRefused)
            {
                store.KeyRefused = false;
                store.Settings = reply.Settings ?? store.Settings;
                store.Save();
            }

            // The site took the name only if it still wants it.
            if (account is not null && store.Settings?.MayName(account) == true && store.AccountsNamed.Add(account.Fingerprint))
            {
                store.Save();
            }
        }

        return account;
    }

    private WindowsAccount? AccountToName() =>
        AccountInUse is { } account && store.Settings is { } settings && settings.MayName(account) ? account : null;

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
            await SendWaitingAsync(key, cancel).ConfigureAwait(false);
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

    private async Task SendWaitingAsync(string key, CancellationToken cancel)
    {
        // Loops twice when a repeated batch is followed by something newer.
        while (NextBatch() is { } batch)
        {
            try
            {
                var reply = await server.UploadAsync(key, batch, cancel).ConfigureAwait(false);
                Refused += reply.Refused?.Count ?? 0;
            }
            catch (BatchRefusedException) when (CountOf(batch) > 1)
            {
                // One bad part must not block the rest: send them singly to find it.
                lock (_gate)
                {
                    _sendOneByOne = true;
                    store.BatchInFlight = null;
                    store.Save();
                }

                continue;
            }
            catch (BatchRefusedException)
            {
                Refused++;
            }

            Finished(batch);
        }

        _sendOneByOne = false;
    }

    /// <summary>The batch that is on its way, or a new one from what waits. Null when nothing waits.</summary>
    private UploadBatch? NextBatch()
    {
        lock (_gate)
        {
            if (store.BatchInFlight is not null)
            {
                return store.BatchInFlight;
            }

            var room = _sendOneByOne ? 1 : MostEvents + MostNotices + 1;
            var events = store.WaitingEvents.Take(Math.Min(room, MostEvents))
                .Select(e => e with { At = Clock.ToServerTime(e.At) }).ToList();
            room -= events.Count;
            var notices = store.WaitingNotices.Where(n => store.AccountsNamed.Contains(n.Account)).Take(Math.Min(room, MostNotices))
                .Select(n => n with { At = Clock.ToServerTime(n.At) }).ToList();
            room -= notices.Count;
            var hardware = room > 0 ? HardwareToSend() : null;
            if (events.Count + notices.Count == 0 && hardware is null)
            {
                return null;
            }

            store.BatchInFlight = new UploadBatch(Guid.NewGuid(), events, hardware, notices.Count > 0 ? notices : null);
            store.Save();
            return store.BatchInFlight;
        }
    }

    private void Finished(UploadBatch batch)
    {
        lock (_gate)
        {
            var sent = batch.Events.Select(e => e.Id).Concat(batch.Notices?.Select(n => n.Id) ?? []).ToHashSet();
            store.WaitingEvents.RemoveAll(e => sent.Contains(e.Id));
            store.WaitingNotices.RemoveAll(n => sent.Contains(n.Id));
            store.BatchInFlight = null;
            store.Save();
            if (batch.Hardware is not null)
            {
                _hardwareSent = JsonSerializer.Serialize(batch.Hardware, Wire.Json);
            }
        }
    }

    private static int CountOf(UploadBatch batch) =>
        batch.Events.Count + (batch.Notices?.Count ?? 0) + (batch.Hardware is null ? 0 : 1);

    /// <summary>Once after each start, and when it changed. A PC that isn't set up keeps it to itself.</summary>
    private HardwareFacts? HardwareToSend()
    {
        if (!MayRecord || Hardware is not { } hardware)
        {
            return null;
        }

        var toSend = store.Settings!.WholePcSignals ? hardware : hardware.WindowsOnly();
        return JsonSerializer.Serialize(toSend, Wire.Json) == _hardwareSent ? null : toSend;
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
