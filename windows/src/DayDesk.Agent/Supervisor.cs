using DayDesk.Agent.Core;
using DayDesk.Agent.Watching;

namespace DayDesk.Agent;

/// <summary>
/// Keeps one helper running in each Windows account that DayDesk records, and none in any other.
/// It looks every few seconds, and at once when Windows says that something changed.
/// </summary>
internal sealed class Supervisor(AgentLoop loop, Recorder recorder, CaptureDesk desk, PrintDesk prints, SpoolKeeper spool, LogDesk logs, RuleDesk rulesOfPc, AlertDesk talk, LiveDesk live, string server, SiteLinks links, Pacer heartbeat, Pacer sending, Pacer saying, Pacer showing) : IDisposable
{
    private static readonly TimeSpan LookEvery = TimeSpan.FromSeconds(5);
    private static readonly TimeSpan TimeToSignOut = TimeSpan.FromSeconds(10);
    private static readonly TimeSpan HardwareAgain = TimeSpan.FromMinutes(10);

    /// <summary>
    /// A helper says something every 10 seconds. Counted in looks, not minutes: a PC that slept missed none.
    /// Looks that follow each other closely count as one.
    /// </summary>
    private const int MostSilentLooks = 24;
    private static readonly TimeSpan OneLook = TimeSpan.FromSeconds(2);

    private readonly Dictionary<int, Helper> _helpers = [];

    /// <summary>Soon after each event: a live view has to end when the screen locks.</summary>
    private readonly Pacer _pace = new(TimeProvider.System, shortest: TimeSpan.FromMilliseconds(300));

    private HardwareFacts? _hardware;
    private long _hardwareAt;
    private long _listenedAt;

    public void LookAgain() => _pace.Nudge();

    public Task RunAsync(CancellationToken stop) => _pace.RunAsync(
        _ =>
        {
            try
            {
                Look();
            }
            catch (Exception problem)
            {
                Log.Write($"Looking after the helpers failed: {problem.GetType().Name}");
            }

            return Task.FromResult(LookEvery);
        },
        stop);

    public void Dispose()
    {
        foreach (var helper in _helpers.Values)
        {
            helper.Process?.Dispose();
        }

        _helpers.Clear();
    }

    private void Look()
    {
        var people = Sessions.Now();
        var inFront = people.FirstOrDefault(p => p.InFront);
        var rules = inFront is null ? null : loop.RulesFor(inFront);
        var isPrivate = inFront is not null && logs.IsPrivate(inFront.Account);

        // Before the logs: what was plugged in with nobody there is noted for who comes now, and their rules have to know them.
        rulesOfPc.SetFront(inFront, inFront is null ? loop.RulesForNobody : rules, isPrivate);
        talk.SetFront(inFront, rules, isPrivate, loop.IdleAfterMinutes);
        logs.SetFront(inFront?.Account, inFront is not null && loop.MayNotePc(inFront.Account));
        spool.For = inFront is not null && !isPrivate && loop.MayNotePrinting(inFront.Account) ? inFront.Account : null;
        recorder.SetFront(rules is null ? null : inFront, isPrivate);
        desk.SetFront(rules is null || isPrivate ? null : inFront, rules);
        live.SetFront(inFront, rules, loop.WhyNotShown(inFront), loop.MayHear);
        var inUse = inFront?.Account;
        if (loop.AccountInUse != inUse)
        {
            loop.AccountInUse = inUse;
            heartbeat.Nudge();
        }

        var listens = Environment.TickCount64 - _listenedAt >= OneLook.TotalMilliseconds;
        _listenedAt = listens ? Environment.TickCount64 : _listenedAt;
        foreach (var (session, helper) in _helpers.ToList())
        {
            var person = people.FirstOrDefault(p => p.Session == session && p.Account.Fingerprint == helper.Account.Fingerprint);
            if (person is null || loop.OrdersFor(person) is null)
            {
                desk.HelperEnded(helper.Account);
                live.HelperEnded(helper.Account);
                helper.Process?.Dispose();
                _helpers.Remove(session);
            }
            else if (helper.Process is { HasEnded: true })
            {
                NoteEnd(helper);
            }
            else if (helper.Process is { } process)
            {
                if (desk.IsStuck(helper.Account))
                {
                    process.EndStuck();
                }

                if (listens)
                {
                    helper.SilentLooks = process.WasHeard() ? 0 : helper.SilentLooks + 1;
                }

                if (helper.SilentLooks > MostSilentLooks)
                {
                    process.EndSilent();
                }
            }
        }

        foreach (var person in people)
        {
            if (loop.OrdersFor(person) is { } orders)
            {
                LookAfter(person, orders);
            }
        }

        if (inFront is { } front && _helpers.GetValueOrDefault(front.Session)?.Displays is { } displays)
        {
            loop.Hardware = PcParts() with { Displays = displays };
        }
    }

    /// <summary>Asked once. When Windows couldn't tell everything, for example just after its start, it is asked again.</summary>
    private HardwareFacts PcParts()
    {
        var isWhole = _hardware is { Make: not null, Processor: not null, MemoryMb: not null, Disks: not null };
        if (_hardware is null || (!isWhole && Environment.TickCount64 - _hardwareAt > HardwareAgain.TotalMilliseconds))
        {
            _hardware = PcHardware.Read();
            _hardwareAt = Environment.TickCount64;
        }

        return _hardware;
    }

    private void LookAfter(SignedIn person, HelperOrders orders)
    {
        if (!_helpers.TryGetValue(person.Session, out var helper))
        {
            _helpers[person.Session] = helper = new Helper(person.Account);
        }

        if (helper.Process is null)
        {
            if (!helper.Care.MayStart)
            {
                return;
            }

            helper.Care.Started();
            helper.SilentLooks = 0;
            try
            {
                helper.Process = HelperProcess.Start(person.Session, report => Take(helper, report));
            }
            catch (Exception problem)
            {
                Log.Write($"The helper could not start: {problem.GetType().Name}");
                var isHeldBack = HelperProcess.IsHeldBack(problem);
                Report(helper.Care.Ended(isHeldBack ? HelperEnd.HeldBack : HelperEnd.Trouble), isHeldBack ? TamperHow.Blocked : null);
                return;
            }
        }

        if (orders.Capture)
        {
            var (shot, clip) = desk.OrdersFor(person.Account);
            var mayNotePc = loop.MayNotePc(person.Account);
            orders = orders with
            {
                Shot = shot, Clip = clip, Live = live.OrdersFor(person.Account), Prints = mayNotePc, Scans = mayNotePc,
                Clipboard = loop.MayNoteClipboard(person.Account),
            };
        }

        // Whoever has it on can always end it, also after the company switched the button off.
        var isPrivate = logs.IsPrivate(person.Account);
        if (isPrivate || loop.MayBePrivate(person.Account))
        {
            orders = orders with { Private = new PrivateOrder(isPrivate, (int)logs.PrivateToday(person.Account).TotalMinutes, loop.PrivateMinutes) };
        }

        if (isPrivate)
        {
            // It can have begun since these orders were made.
            orders = orders with { Capture = false, Shot = null, Clip = null, Live = null, Prints = false, Scans = false, Clipboard = false };
        }

        orders = orders.Tray ? orders with { Links = links } : orders;

        // Private time pauses the recording, not what the company blocks.
        if (orders.Notice is null && person is { InFront: true, IsLocked: false } && rulesOfPc.OrdersFor(person.Account) is { } rules)
        {
            orders = orders with { Rules = rules with { Site = server, IsOnline = loop.IsOnline, Company = loop.Company } };
        }

        if (orders.Tray && person.InFront)
        {
            orders = orders with { Talk = talk.OrdersFor(person.Account) };
        }

        helper.Process.Tell(orders);
    }

    /// <summary>
    /// Signing out ends the helper too, a moment before Windows says so. Only an end while the
    /// person stays signed in was someone's doing.
    /// </summary>
    private void NoteEnd(Helper helper)
    {
        helper.EndedAt ??= Environment.TickCount64;
        if (Environment.TickCount64 - helper.EndedAt < TimeToSignOut.TotalMilliseconds)
        {
            return;
        }

        desk.HelperEnded(helper.Account);
        live.HelperEnded(helper.Account);
        var how = helper.Process!.End;
        helper.Process.Dispose();
        helper.Process = null;
        helper.EndedAt = null;
        Log.Write($"A helper ended: {how}");
        Report(helper.Care.Ended(how));
    }

    private void Report(bool mustBeHeard, TamperHow? how = null)
    {
        if (mustBeHeard)
        {
            loop.HelperEnded(how);
            heartbeat.Nudge();
        }
    }

    /// <summary>What a helper says comes from the person's own account, so it is only believed about that account.</summary>
    private void Take(Helper helper, HelperReport report)
    {
        if (report.NoticeConfirmed is { } shown && loop.ConfirmNotice(helper.Account, shown))
        {
            heartbeat.Nudge();
            LookAgain();
        }

        if (report.Private is { } isPrivate && (!isPrivate || loop.MayBePrivate(helper.Account)) && logs.SetPrivate(helper.Account, isPrivate))
        {
            if (isPrivate)
            {
                desk.Forget(helper.Account);
            }

            LookAgain();
            heartbeat.Nudge();
        }

        if (report.Seen is { } sample && !logs.IsPrivate(helper.Account))
        {
            recorder.Seen(helper.Account, sample);
            rulesOfPc.Seen(helper.Account, sample);
            talk.Seen(helper.Account, sample);
        }

        if (report.Picture is { } picture)
        {
            desk.Take(helper.Account, picture);
            sending.Nudge();
        }

        if (report.PictureProblem is { } problem)
        {
            desk.PictureFailed(problem);
        }

        if (report.Clip is { } news)
        {
            desk.Take(helper.Account, news);
            if (news.IsLast)
            {
                sending.Nudge();
            }
        }

        if (report.Print is { } print && loop.MayNotePrinting(helper.Account))
        {
            prints.Take(helper.Account, print, at => logs.WasPrivate(helper.Account, at));
        }

        // Always answered: the helper waits for it.
        if (report.Spool is { } wish)
        {
            var may = loop.MayNotePrinting(helper.Account) && !logs.IsPrivate(helper.Account);
            _ = AnswerAsync(helper.Process, wish, may ? spool.FindAsync(helper.Account, wish) : Task.FromResult<byte[]?>(null));
        }

        // Only pages of a job that was taken, which may be from before Private time.
        if (report.Page is { } page && loop.MayNotePrinting(helper.Account))
        {
            prints.Take(helper.Account, page);
            sending.Nudge();
        }

        if (report.Copied is { } copy && loop.MayNoteClipboard(helper.Account))
        {
            logs.Take(helper.Account, copy);
            rulesOfPc.Copied(helper.Account, copy.Text);
        }

        if (report.Scan is { } scan && loop.MayNotePc(helper.Account))
        {
            logs.Take(helper.Account, scan);
        }

        if (report.Word is { } word)
        {
            rulesOfPc.Take(helper.Account, word);
        }

        if (report.Block is { } block)
        {
            rulesOfPc.Take(helper.Account, block);
        }

        if (report.Warned is { } answer)
        {
            rulesOfPc.Answer(helper.Account, answer);
        }

        if (report.Alert is { } alert)
        {
            talk.Take(helper.Account, alert);
            LookAgain();
        }

        if (report.Idle is { } answered)
        {
            talk.Take(helper.Account, answered);
            LookAgain();
        }

        // It can have ended because Private time began.
        if (report.Steady is { } steady && loop.MayKeep(new SignedIn(0, helper.Account, InFront: true, IsLocked: false)))
        {
            logs.Take(helper.Account, steady);
        }

        if (report.Live is { } told)
        {
            live.Take(helper.Account, told);
            saying.Nudge();
        }

        if (report.LiveShot is { } fresh && live.Take(helper.Account, fresh))
        {
            showing.Nudge();
        }

        if (report.Displays is { Count: <= 16 } displays)
        {
            helper.Displays = displays;
            LookAgain();
        }
    }

    private static async Task AnswerAsync(HelperProcess? helper, SpoolWish wish, Task<byte[]?> copy)
    {
        try
        {
            helper?.Give(wish.Job, await copy.ConfigureAwait(false));
        }
        catch (Exception problem)
        {
            Log.Write($"A print job's copy was lost: {problem.GetType().Name} {problem.HResult:X8}");
        }
    }

    private sealed class Helper(WindowsAccount account)
    {
        public WindowsAccount Account => account;

        public HelperCare Care { get; } = new(TimeProvider.System);

        public HelperProcess? Process { get; set; }

        public long? EndedAt { get; set; }

        public int SilentLooks { get; set; }

        public IReadOnlyList<Display>? Displays { get; set; }
    }
}
