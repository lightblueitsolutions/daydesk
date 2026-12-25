using System.Security.Cryptography;
using System.Text;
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
    string enrolmentCode,
    Outbox? outbox = null,
    Outbox? ruleNews = null)
{
    private static readonly TimeSpan CheckInEvery = TimeSpan.FromMinutes(1);
    private static readonly TimeSpan CheckInWhileWatched = TimeSpan.FromSeconds(5);
    private static readonly TimeSpan FirstRetry = TimeSpan.FromSeconds(10);
    private static readonly TimeSpan LongestRetry = TimeSpan.FromMinutes(15);
    private static readonly TimeSpan Soon = TimeSpan.FromSeconds(2);
    private const int MostEvents = 500;
    private const int MostNotices = 50;
    private static readonly TimeSpan RefusedRetry = TimeSpan.FromHours(1);
    private static readonly TimeSpan BusyWait = TimeSpan.FromMinutes(10);

    /// <summary>While someone watches, a check-in comes every 5 seconds, and the site takes 120 batches in an hour.</summary>
    private static readonly TimeSpan LogsWait = TimeSpan.FromSeconds(50);

    /// <summary>What rules did goes at once. When more comes right after it, that goes together, for the same reason.</summary>
    private static readonly TimeSpan RulesWait = TimeSpan.FromSeconds(75);
    private const int MostOfRules = 100;
    private const int MostDisputes = 50;
    private const int MostSteady = 50;
    private const int MostMinutes = 1500;
    private const int MostApps = 1000;
    private const int MostParts = 60;
    private const int MostOfflineTriesAnHour = 5;
    private const int MostOfflineTriesKept = 50;
    private static readonly TimeSpan HeldBackFor = TimeSpan.FromMinutes(5);
    private static readonly TimeSpan OldEnoughToTell = TimeSpan.FromMinutes(15);
    private static readonly TimeSpan WindowIsThere = TimeSpan.FromSeconds(15);
    private static readonly TimeSpan CommandHolds = TimeSpan.FromMinutes(2);
    private static readonly TimeSpan HelperEventsEvery = TimeSpan.FromMinutes(10);

    private TimeSpan _nextRetry = FirstRetry;
    private TimeSpan _nextUploadRetry = FirstRetry;
    private long? _uploadFailedAt;
    private TimeSpan _uploadWait;
    private bool _isBusy;
    private long? _activitySentAt;
    private long? _rulesSentAt;

    /// <summary>What is left of the wait, when something of the rules waits for it.</summary>
    private TimeSpan? _rulesLeft;
    private long? _rulesBusyAt;

    // Said by another part of the program while a round may be going on.
    private volatile bool _isHurried;

    /// <summary>Since when something on this PC holds the program back, and whether that is noted.</summary>
    private long? _heldBackAt;
    private bool _isHeldBackNoted;
    private bool _sendOneByOne;
    private string? _hardwareSent;
    private bool _settingsAsked;
    private long? _helperEventAt;
    private long? _awaitedAt;

    /// <summary>Those that the site has heard of count too, until their hour is over.</summary>
    private readonly List<long> _offlineTriesAt = [];

    // The heartbeat, Windows' own messages and the helpers all touch the store.
    private readonly Lock _gate = new();

    public ServerClock Clock { get; } = new(time, store.ClockOffset);

    /// <summary>False until the server's settings say otherwise: an Unassigned PC records nothing. Nor does one that leaves.</summary>
    public bool MayRecord => !store.KeyRefused && store.Removal is null && store.Settings is { Record: true };

    /// <summary>Whether the site answered the last time.</summary>
    public bool IsOnline { get; private set; }

    /// <summary>The rules that count while nobody is signed in, or null when nothing of this PC may be noted then.</summary>
    public AccountRules? RulesForNobody => MayNoteSignIns ? store.Settings?.OtherAccounts : null;

    /// <summary>As the notice names it.</summary>
    public string? Company => store.Settings?.Company;

    /// <summary>The removal that was approved, or null.</summary>
    public Guid? Removal => store.Removal;

    /// <summary>Null while the PC belongs to no company.</summary>
    public string? KeyInUse => store.KeyRefused ? null : store.DeviceKey;

    /// <summary>When the oldest picture or clip was taken that still waits.</summary>
    public Func<DateTimeOffset?>? OldestPicture { get; set; }

    /// <summary>
    /// Whether nothing waits here any more that the site would take. Pictures and clips have their own sender.
    /// While the time is a guess, nobody can say so.
    /// </summary>
    public bool HasSentAll
    {
        get
        {
            lock (_gate)
            {
                return Clock.Base.IsSure && store.BatchInFlight is null && store.WaitingEvents.Count + store.OfflineTries.Count == 0
                    && !store.WaitingNotices.Exists(n => store.AccountsNamed.Contains(n.Account))
                    && !new[] { outbox, ruleNews }.OfType<Outbox>().Any(box => box.Waiting().Any(name => MayGo(box, name)));
            }
        }
    }

    /// <summary>Forgets that an upload failed, and tries at the next round. A busy site is still left alone.</summary>
    public void Hurry() => _isHurried = true;

    public Asked Asked { get; private set; } = Asked.Nothing;

    /// <summary>The newer version that the site tells this PC to install, or null. Not while DayDesk is being removed.</summary>
    public AgentCommand? Update => KeyInUse is null || Removal is not null ? null : Now(AgentCommand.UpdateProgram);

    /// <summary>Whether someone watches this PC, or asked for a clip.</summary>
    public bool IsWatchedOrRecorded => Now(AgentCommand.LiveStart) is not null || Now(AgentCommand.Record) is not null;

    private AgentCommand? Now(string name) =>
        Asked is var asked && time.GetElapsedTime(asked.At) < CommandHolds ? asked.Commands.FirstOrDefault(c => c.Name == name) : null;

    /// <summary>Where this PC hears that it should check in now, or null while it doesn't know.</summary>
    public WakeChannel? Wake { get; private set; }

    /// <summary>A PC with private accounts may play sound from one of them, so it is never listened to.</summary>
    public bool MayHear => store.Settings is { WholePcSignals: true };

    /// <summary>The PC's key was cancelled, so it belongs to no company now.</summary>
    public bool IsCancelled => store.KeyRefused;

    /// <summary>The key with which something of this account may be sent now, or null while the site wouldn't take it.</summary>
    public string? KeyFor(string account)
    {
        lock (_gate)
        {
            return Clock.Base.IsSure && !store.KeyRefused && store.AccountsNamed.Contains(account) ? store.DeviceKey : null;
        }
    }

    /// <summary>What to do in this account now, or null when nothing of it may be kept.</summary>
    public AccountRules? RulesFor(SignedIn person)
    {
        lock (_gate)
        {
            return MayKeep(person) ? store.Settings?.For(person.Account) : null;
        }
    }

    /// <summary>Why nobody may watch the screen now, or null when they may.</summary>
    public LiveRefusal? WhyNotShown(SignedIn? inFront)
    {
        if (inFront is null || OrdersFor(inFront) is not { } orders)
        {
            return LiveRefusal.Person;
        }

        return orders.Notice is not null ? LiveRefusal.Notice : IsPrivate?.Invoke(inFront.Account) == true ? LiveRefusal.Private : inFront.IsLocked ? LiveRefusal.Locked : null;
    }

    /// <summary>What the server would never accept, for the program's own log.</summary>
    public int Refused { get; private set; }

    /// <summary>The Windows account that is in use now, or null when nobody is signed in.</summary>
    public WindowsAccount? AccountInUse { get; set; }

    /// <summary>What the PC is made of, or null while that isn't known yet.</summary>
    public HardwareFacts? Hardware { get; set; }

    /// <summary>Asks for the codes by which the site knows this PC again when it joins.</summary>
    public Func<PcIdentity?>? Identity { get; init; }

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

            var notice = new NoticeOrder(settings.NoticeVersion, settings.Company, settings.IsOwnPc, settings.HasPrivateAccounts);
            var told = store.NoticesConfirmed.GetValueOrDefault(session.Account.Fingerprint)?.Covers(notice) == true;
            return new HelperOrders(
                Capture: told && session is { InFront: true, IsLocked: false } && IsPrivate?.Invoke(session.Account) != true,
                Notice: told ? null : notice,
                Tray: told && settings.For(session.Account).Mode == AccountMode.Interactive);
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

            store.NoticesConfirmed[account.Fingerprint] = NoticeRead.Of(shown);
            store.WaitingNotices.Add(new NoticeConfirmation(Guid.NewGuid(), account.Fingerprint, shown.Version, Clock.ServerNow()));
            store.Save();
            return true;
        }
    }

    /// <summary>
    /// Whether what the whole PC does is noted while this account is in use, such as printing, also when the person has
    /// just locked it. Where some accounts are private it never is.
    /// </summary>
    public bool MayNotePc(WindowsAccount account)
    {
        lock (_gate)
        {
            return store.Settings is { WholePcSignals: true } && MayKeep(account);
        }
    }

    public bool MayNoteClipboard(WindowsAccount account)
    {
        lock (_gate)
        {
            return store.Settings is { Clipboard: true } && MayKeep(account);
        }
    }

    /// <summary>As MayNotePc, and also in Private time: a job from just before it is told after it began.</summary>
    public bool MayNotePrinting(WindowsAccount account)
    {
        lock (_gate)
        {
            return store.Settings is { WholePcSignals: true } && MayKeep(new SignedIn(0, account, InFront: true, IsLocked: false));
        }
    }

    /// <summary>Failed sign-ins happen before anybody is there, so it is enough that somebody on this PC was told of them.</summary>
    public bool MayNoteSignIns
    {
        get
        {
            lock (_gate)
            {
                return MayRecord && store.Settings is { WholePcSignals: true } settings
                    && store.NoticesConfirmed.Values.Any(n => n.Version >= settings.NoticeVersion && n is { IsOwnPc: false, HasPrivateAccounts: false });
            }
        }
    }

    /// <summary>Whether this person may begin Private time. Ending it is always allowed.</summary>
    public bool MayBePrivate(WindowsAccount account)
    {
        lock (_gate)
        {
            return store.Settings?.For(account) is { Mode: AccountMode.Interactive, PrivateTime: true } && MayKeep(account);
        }
    }

    /// <summary>The most Private time in a day before the manager hears of it.</summary>
    public int? PrivateMinutes => store.Settings?.PrivateMinutes;

    /// <summary>How long nobody has to touch anything before the program asks what they did, or null when it doesn't.</summary>
    public int? IdleAfterMinutes => store.Settings?.IdleAfterMinutes;

    /// <summary>Called when the site has answered about these disputes, with the ids that it doesn't take.</summary>
    public Action<IReadOnlyList<Dispute>, IReadOnlyCollection<Guid>>? DisputesSent { get; set; }

    /// <summary>Whether Private time is on in an account.</summary>
    public Func<WindowsAccount, bool>? IsPrivate { get; set; }

    /// <summary>Someone ended the part of the program that runs in a Windows account. Ten times in a row is one event.</summary>
    public void HelperEnded(TamperHow? how = null)
    {
        lock (_gate)
        {
            if (_helperEventAt is { } last && time.GetElapsedTime(last) < HelperEventsEvery)
            {
                return;
            }

            _helperEventAt = time.GetTimestamp();
            AddTamperEvent(how);
            store.Save();
        }
    }

    /// <summary>It was approved. From now on nothing is recorded, also after a restart.</summary>
    public void Leave(Guid removal)
    {
        lock (_gate)
        {
            if (store.Removal is null)
            {
                store.Removal = removal;
                Save();
            }
        }
    }

    /// <summary>A window waits for an approval that may also be given on the site. Said each time that the window asks.</summary>
    public void AwaitApproval() => _awaitedAt = time.GetTimestamp();

    /// <summary>
    /// Counts a try that the site can't hear of now, and keeps it for the site, also the one that was too many. Null when there were too many in this hour, otherwise
    /// how many are left.
    /// </summary>
    public int? NoteOfflineTry(string approver)
    {
        lock (_gate)
        {
            var now = Clock.ServerNow();
            var hour = TimeSpan.FromHours(1);
            _offlineTriesAt.RemoveAll(at => time.GetElapsedTime(at) >= hour);
            var before = Math.Max(_offlineTriesAt.Count, store.OfflineTries.Count(t => (now - t.At)?.Duration() < hour));
            if (store.OfflineTries.Count < MostOfflineTriesKept)
            {
                store.OfflineTries.Add(new UninstallRequest(Guid.NewGuid(), approver, Offline: true, At: now));
                Save();
            }

            if (before >= MostOfflineTriesAnHour)
            {
                return null;
            }

            _offlineTriesAt.Add(time.GetTimestamp());
            return MostOfflineTriesAnHour - before - 1;
        }
    }

    /// <summary>The site doesn't know the key any more, so this PC belongs to no company.</summary>
    public void KeyWasRefused()
    {
        lock (_gate)
        {
            store.KeyRefused = true;
            store.Save();
        }

        Asked = Asked.Nothing;
        Wake = null;

        // What it kept for the company goes away.
        outbox?.Clear();
        ruleNews?.Clear();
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

    /// <summary>Whether anything may be kept about this person: DayDesk records their account, and they confirmed the notice.</summary>
    public bool MayKeep(SignedIn person) => OrdersFor(person) is { Notice: null };

    private bool MayKeep(WindowsAccount account) => MayKeep(new SignedIn(0, account, InFront: true, IsLocked: false)) && IsPrivate?.Invoke(account) != true;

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
        store.WaitingEvents.Clear();
        store.BatchInFlight = null;
        store.Removal = null;
        store.OfflineTries.Clear();
    }

    /// <summary>Does one round and says how long to wait before the next.</summary>
    public async Task<TimeSpan> RunOnceAsync(CancellationToken cancel)
    {
        try
        {
            var key = store.DeviceKey ?? await EnrolAsync(cancel).ConfigureAwait(false);
            var accountTold = await CheckInAsync(key, cancel).ConfigureAwait(false);
            (IsOnline, _heldBackAt, _isHeldBackNoted) = (true, null, false);
            _nextRetry = FirstRetry;
            _rulesLeft = null;
            var allSent = await UploadAsync(key, cancel).ConfigureAwait(false);

            // The first settings after a set-up allow the account to be named, so it is named at once.
            return !allSent || accountTold != AccountToName() ? Soon
                : Asked.Commands.Any(c => c.Name == AgentCommand.LiveStart) || IsAwaited ? CheckInWhileWatched
                : _rulesLeft < CheckInEvery ? _rulesLeft.Value : CheckInEvery;
        }
        catch (ServerUnreachableException problem)
        {
            NoteHeldBack(problem);
            IsOnline = false;
            var wait = _nextRetry;
            _nextRetry = Longer(wait);
            return wait;
        }
        catch (DeviceKeyRefusedException)
        {
            KeyWasRefused();
            return RefusedRetry;
        }
        catch (ServerRefusedException)
        {
            return RefusedRetry;
        }
    }

    /// <summary>Once for each time that it lasts for some minutes. A moment of it is no firewall. The site hears of it when the way is open again.</summary>
    private void NoteHeldBack(ServerUnreachableException problem)
    {
        if (!problem.IsHeldBack)
        {
            _heldBackAt = null;
            return;
        }

        _heldBackAt ??= time.GetTimestamp();
        if (!_isHeldBackNoted && time.GetElapsedTime(_heldBackAt.Value) >= HeldBackFor && store.DeviceKey is not null)
        {
            _isHeldBackNoted = true;
            lock (_gate)
            {
                AddTamperEvent(TamperHow.Blocked);
                Save();
            }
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

        var request = new EnrolRequest(requestId, enrolmentCode, facts.PcName, facts.WindowsVersion, facts.ProgramVersion, Identity?.Invoke());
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
        var request = new CheckInRequest(known, facts.ProgramVersion, time.GetUtcNow(), account, OldestUnsent());
        var asked = time.GetTimestamp();
        var reply = await server.CheckInAsync(key, request, cancel).ConfigureAwait(false);
        LearnTime(reply.ServerTime, time.GetElapsedTime(asked));
        _settingsAsked = true;
        lock (_gate)
        {
            var refused = store.KeyRefused;
            store.KeyRefused = false;
            store.Settings = reply.Settings ?? store.Settings;

            // After the settings, so that nobody carries a command out by older ones.
            Asked = new Asked(reply.Commands ?? [], account, asked, reply.TimerRunning, reply.ProfileVersion);
            if (Asked.Commands.FirstOrDefault(c => c.Name == AgentCommand.Uninstall) is { } approved)
            {
                store.Removal ??= approved.Id;
                store.Save();
            }

            var wake = WakeChannel.From(reply.WakeAddress, reply.WakeChannel);
            Wake = wake == Wake ? Wake : wake;
            if (reply.Settings is not null || refused)
            {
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

    private bool IsAwaited => _awaitedAt is { } at && time.GetElapsedTime(at) < WindowIsThere;

    /// <summary>Said only when it is old enough to mean something, and when the time is known.</summary>
    private DateTimeOffset? OldestUnsent()
    {
        lock (_gate)
        {
            if (!Clock.Base.IsSure)
            {
                return null;
            }

            var oldest = store.WaitingEvents.Select(e => (DateTimeOffset?)e.At).Concat(store.WaitingNotices.Select(n => (DateTimeOffset?)n.At))
                .Concat(store.OfflineTries.Select(t => t.At))
                .Append(outbox?.Oldest()).Append(ruleNews?.Oldest()).Append(OldestPicture?.Invoke()).Min();
            return Clock.ServerNow() - oldest > OldEnoughToTell ? oldest : null;
        }
    }

    private WindowsAccount? AccountToName() =>
        AccountInUse is { } account && store.Settings is { } settings && settings.MayName(account) ? account : null;

    /// <summary>For what is also true without a save. The next one keeps it.</summary>
    private void Save()
    {
        try
        {
            store.Save();
        }
        catch (IOException)
        {
            // A full disk.
        }
    }

    private static TimeSpan Longer(TimeSpan wait) => wait * 2 < LongestRetry ? wait * 2 : LongestRetry;

    private void AddTamperEvent(TamperHow? how = null) =>
        store.WaitingEvents.Add(new AgentEvent(Guid.NewGuid(), AgentEventKind.Tamper, Clock.ServerNow(), how));

    /// <summary>
    /// Until the first check-in after a start the time is a guess. Then everything that was noted since
    /// the start is put right. Older things were noted at an earlier time, so they are left alone. The
    /// recorder does the same with what it noted, as soon as it looks at the clock.
    /// </summary>
    private void LearnTime(DateTimeOffset serverTime, TimeSpan took)
    {
        lock (_gate)
        {
            var guessedStart = Clock.GuessedStart;
            var wrongBy = Clock.Learn(serverTime, took);
            if (wrongBy is { } by)
            {
                for (var i = 0; i < store.WaitingEvents.Count; i++)
                {
                    var waiting = store.WaitingEvents[i];
                    store.WaitingEvents[i] = waiting.At >= guessedStart ? waiting with { At = waiting.At + by } : waiting;
                }

                for (var i = 0; i < store.WaitingNotices.Count; i++)
                {
                    var waiting = store.WaitingNotices[i];
                    store.WaitingNotices[i] = waiting.At >= guessedStart ? waiting with { At = waiting.At + by } : waiting;
                }

                for (var i = 0; i < store.OfflineTries.Count; i++)
                {
                    var waiting = store.OfflineTries[i];
                    store.OfflineTries[i] = waiting.At >= guessedStart ? waiting with { At = waiting.At + by } : waiting;
                }
            }

            if (wrongBy is not null || (Clock.Offset - store.ClockOffset).Duration() > TimeSpan.FromSeconds(2))
            {
                store.ClockOffset = Clock.Offset;
                store.Save();
            }
        }
    }

    /// <summary>
    /// Has its own retry timing: a broken upload must not make a healthy PC look offline. False when more
    /// waits than one round takes, so that a check-in comes in between.
    /// </summary>
    private async Task<bool> UploadAsync(string key, CancellationToken cancel)
    {
        var isHurried = _isHurried;
        if (isHurried)
        {
            _isHurried = false;
            _uploadFailedAt = _isBusy ? _uploadFailedAt : null;
        }

        // Counted from Windows' own running time: the clock can be put right in between.
        if (_uploadFailedAt is { } failedAt && time.GetElapsedTime(failedAt) < _uploadWait)
        {
            return true;
        }

        try
        {
            await SendWaitingAsync(key, cancel).ConfigureAwait(false);
            var allSent = await SendRulesAsync(key, isHurried, cancel).ConfigureAwait(false)
                && await SendActivityAsync(key, isHurried, cancel).ConfigureAwait(false);

            // Last: whoever tries again and again must not hold up anything else.
            await SendOfflineTriesAsync(key, cancel).ConfigureAwait(false);
            _nextUploadRetry = FirstRetry;
            _uploadFailedAt = null;
            return allSent;
        }
        catch (ServerUnreachableException problem)
        {
            _uploadFailedAt = time.GetTimestamp();
            _isBusy = problem is ServerBusyException;
            _uploadWait = _isBusy ? BusyWait : _nextUploadRetry;
            _nextUploadRetry = Longer(_nextUploadRetry);
            return true;
        }
    }

    /// <summary>The site refuses them, as the program did, and tells the company.</summary>
    private async Task SendOfflineTriesAsync(string key, CancellationToken cancel)
    {
        while (store.OfflineTries is [var first, ..])
        {
            try
            {
                await server.UninstallRequestAsync(key, first, cancel).ConfigureAwait(false);
            }
            catch (BatchRefusedException)
            {
                // The site will never take it, and it must not hold up everything after it.
            }

            lock (_gate)
            {
                store.OfflineTries.Remove(first);
                store.Save();
            }
        }
    }

    /// <summary>
    /// They go in a batch without anything else. The site takes only so many in an hour, and when it takes no more,
    /// nothing else has to wait for it.
    /// </summary>
    private async Task<bool> SendRulesAsync(string key, bool isHurried, CancellationToken cancel)
    {
        if (ruleNews is null || (_rulesBusyAt is { } busy && time.GetElapsedTime(busy) < BusyWait))
        {
            return true;
        }

        if (!isHurried && _rulesSentAt is { } last && RulesWait - time.GetElapsedTime(last) is var left && left > TimeSpan.Zero)
        {
            _rulesLeft = ruleNews.Waiting().Count > 0 ? left : null;
            return true;
        }

        _rulesBusyAt = null;
        try
        {
            long? sentAt = null;
            var allSent = await SendPartsAsync(ruleNews, key, MostOfRules, _ => sentAt = time.GetTimestamp(), cancel).ConfigureAwait(false);
            _rulesSentAt = sentAt ?? _rulesSentAt;
            return allSent;
        }
        catch (ServerBusyException)
        {
            _rulesBusyAt = time.GetTimestamp();
            return true;
        }
    }

    private async Task<bool> SendActivityAsync(string key, bool isHurried, CancellationToken cancel)
    {
        var mayWait = !isHurried && _activitySentAt is { } last && time.GetElapsedTime(last) < LogsWait;
        return outbox is null || await SendPartsAsync(outbox, key, MostParts, part =>
        {
            if (mayWait && part is { Minutes.Count: 0, Apps.Count: 0, Logs.PrivateTimes: null })
            {
                return null;
            }

            mayWait = false;
            return _activitySentAt = time.GetTimestamp();
        }, cancel).ConfigureAwait(false);
    }

    /// <summary>Sends what waits in one of the outboxes, the oldest first, and as much of it at once as the site takes.</summary>
    /// <param name="begin">Called before each batch. Null: this one, and what comes after it, can wait.</param>
    private async Task<bool> SendPartsAsync(Outbox from, string key, int most, Func<ActivityPart, long?> begin, CancellationToken cancel)
    {
        var atOnce = most;
        var began = time.GetTimestamp();
        while (NextParts(from, atOnce) is { Names.Count: > 0 } next)
        {
            if (begin(next.Part) is null)
            {
                return true;
            }

            if (time.GetElapsedTime(began) > CheckInWhileWatched)
            {
                return false;
            }

            var logs = next.Part.Logs;
            var batch = new UploadBatch(
                IdOf(next.Names), [], Minutes: next.Part.Minutes, Apps: next.Part.Apps, Prints: logs?.Prints, Usb: logs?.Usb, Scans: logs?.Scans,
                Clipboard: logs?.Clipboard, Network: logs?.Network, SignIns: logs?.SignIns, PrivateTimes: logs?.PrivateTimes,
                RuleFires: next.Part.Said?.Fires, RuleAnswers: next.Part.Said?.Answers, Disputes: next.Part.Said?.Disputes,
                IdleAnswers: next.Part.Said?.IdleAnswers, SteadyInput: logs?.Steady);
            try
            {
                var reply = await server.UploadAsync(key, batch, cancel).ConfigureAwait(false);
                Refused += (reply.Refused?.Count ?? 0) + (reply.RefusedMinutes?.Count ?? 0);
                TellOfDisputes(batch, reply.Refused ?? []);
            }
            catch (BatchRefusedException) when (next.Names.Count > 1)
            {
                // Too much at once, or one bad part. Halves find it.
                atOnce = Math.Max(1, next.Names.Count / 2);
                continue;
            }
            catch (BatchRefusedException)
            {
                Refused++;
                TellOfDisputes(batch, [.. (batch.Disputes ?? []).Select(d => d.Id)]);
            }

            foreach (var name in next.Names)
            {
                from.Remove(name);
            }

            // More at once again: one bad part must not use up the calls that the site allows in an hour.
            atOnce = Math.Min(most, atOnce * 2);
        }

        return true;
    }

    private void TellOfDisputes(UploadBatch batch, IReadOnlyCollection<Guid> refused)
    {
        if (batch.Disputes is { Count: > 0 } disputes)
        {
            DisputesSent?.Invoke(disputes, refused);
        }
    }

    private (List<string> Names, ActivityPart Part) NextParts(Outbox from, int atOnce)
    {
        var names = new List<string>();
        var minutes = new List<MinuteRow>();
        var apps = new List<AppPiece>();
        var logs = new PcLogs();
        RuleNews? said = null;
        foreach (var name in from.Waiting())
        {
            if (names.Count >= atOnce)
            {
                break;
            }

            ActivityPart? part;
            try
            {
                part = from.Read(name);
            }
            catch (Exception problem) when (problem is IOException or UnauthorizedAccessException)
            {
                // Windows doesn't let it be opened now. The others don't wait for it.
                continue;
            }

            if (part is null)
            {
                from.Remove(name);
                continue;
            }

            if (!MayBeNamed(part))
            {
                continue;
            }

            if (names.Count > 0 && (minutes.Count + part.Minutes.Count > MostMinutes || apps.Count + part.Apps.Count > MostApps
                    || logs.All.Count() + part.Logs?.All.Count() > PcLogs.Most
                    || said?.Fires?.Count + part.Said?.Fires?.Count > MostOfRules || said?.Answers?.Count + part.Said?.Answers?.Count > MostOfRules
                    || said?.Disputes?.Count + part.Said?.Disputes?.Count > MostDisputes || said?.IdleAnswers?.Count + part.Said?.IdleAnswers?.Count > MostOfRules
                    || logs.Steady?.Count + part.Logs?.Steady?.Count > MostSteady))
            {
                break;
            }

            names.Add(name);
            minutes.AddRange(part.Minutes);
            apps.AddRange(part.Apps);
            logs = part.Logs is { } more ? logs.With(more) : logs;
            said = part.Said is { } news ? said?.With(news) ?? news : said;
        }

        return (names, new ActivityPart(minutes, apps, Logs: logs, Said: said));
    }

    /// <summary>One that Windows doesn't open now may go later.</summary>
    private bool MayGo(Outbox from, string name)
    {
        try
        {
            return from.Read(name) is { } part && MayBeNamed(part);
        }
        catch (Exception problem) when (problem is IOException or UnauthorizedAccessException)
        {
            return true;
        }
    }

    /// <summary>The site refuses what comes from an account that no check-in has named yet, so it waits here.</summary>
    private bool MayBeNamed(ActivityPart part)
    {
        lock (_gate)
        {
            return part.Accounts.All(store.AccountsNamed.Contains);
        }
    }

    /// <summary>The same parts always make the same batch, so one whose answer got lost is saved once.</summary>
    private static Guid IdOf(IEnumerable<string> names) =>
        new(SHA256.HashData(Encoding.UTF8.GetBytes(string.Join('\n', names))).AsSpan(0, 16));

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
            var events = store.WaitingEvents.Take(Math.Min(room, MostEvents)).ToList();
            room -= events.Count;
            var notices = store.WaitingNotices.Where(n => store.AccountsNamed.Contains(n.Account)).Take(Math.Min(room, MostNotices)).ToList();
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
        // On a company's PC with private accounts nothing is said while one of those is in use.
        if (!MayRecord || Hardware is not { } hardware || (store.Settings!.HasPrivateAccounts && AccountToName() is null))
        {
            return null;
        }

        var toSend = store.Settings.IsOwnPc ? hardware.WindowsOnly() : hardware;
        return JsonSerializer.Serialize(toSend, Wire.Json) == _hardwareSent ? null : toSend;
    }
}
