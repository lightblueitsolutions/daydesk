using DayDesk.Agent.Core;

namespace DayDesk.Agent;

/// <summary>
/// Keeps one helper running in each Windows account that DayDesk records, and none in any other.
/// It looks every few seconds, and at once when Windows says that something changed.
/// </summary>
internal sealed class Supervisor(AgentLoop loop, Pacer heartbeat) : IDisposable
{
    private static readonly TimeSpan LookEvery = TimeSpan.FromSeconds(5);
    private static readonly TimeSpan TimeToSignOut = TimeSpan.FromSeconds(10);
    private static readonly TimeSpan RestAfterTrouble = TimeSpan.FromMinutes(1);
    private const int MostStartsInAMinute = 5;

    private readonly Dictionary<int, Helper> _helpers = [];
    private readonly Pacer _pace = new(TimeProvider.System);
    private readonly Lazy<HardwareFacts> _hardware = new(PcHardware.Read);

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
        var inUse = people.FirstOrDefault(p => p.InFront)?.Account;
        if (loop.AccountInUse != inUse)
        {
            loop.AccountInUse = inUse;
            heartbeat.Nudge();
        }

        foreach (var (session, helper) in _helpers.ToList())
        {
            var person = people.FirstOrDefault(p => p.Session == session && p.Account.Fingerprint == helper.Account.Fingerprint);
            if (person is null || loop.OrdersFor(person) is null)
            {
                helper.Process?.Dispose();
                _helpers.Remove(session);
            }
            else if (helper.Process is { HasEnded: true })
            {
                NoteEnd(helper);
            }
        }

        foreach (var person in people)
        {
            if (loop.OrdersFor(person) is { } orders)
            {
                LookAfter(person, orders);
            }
        }
    }

    private void LookAfter(SignedIn person, HelperOrders orders)
    {
        if (!_helpers.TryGetValue(person.Session, out var helper))
        {
            _helpers[person.Session] = helper = new Helper(person.Account);
        }

        if (helper.Process is null)
        {
            if (!helper.MayStart())
            {
                return;
            }

            try
            {
                helper.Process = HelperProcess.Start(person.Session, report => Take(person.Account, report));
            }
            catch (Exception problem)
            {
                Log.Write($"The helper could not start: {problem.GetType().Name}");
                return;
            }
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

        helper.Process!.Dispose();
        helper.Process = null;
        helper.EndedAt = null;
        loop.HelperEnded();
        heartbeat.Nudge();
    }

    /// <summary>What a helper says comes from the person's own account, so it is only believed about that account.</summary>
    private void Take(WindowsAccount account, HelperReport report)
    {
        if (report.NoticeConfirmed is { } version && loop.ConfirmNotice(account, version))
        {
            heartbeat.Nudge();
            LookAgain();
        }

        if (report.Displays is { Count: <= 16 } displays)
        {
            loop.Hardware = _hardware.Value with { Displays = displays };
        }
    }

    private sealed class Helper(WindowsAccount account)
    {
        private readonly Queue<long> _starts = new();

        public WindowsAccount Account => account;

        public HelperProcess? Process { get; set; }

        public long? EndedAt { get; set; }

        /// <summary>One that keeps ending gets a rest, so it can't keep the PC busy.</summary>
        public bool MayStart()
        {
            var now = Environment.TickCount64;
            while (_starts.TryPeek(out var first) && now - first > RestAfterTrouble.TotalMilliseconds)
            {
                _starts.Dequeue();
            }

            if (_starts.Count >= MostStartsInAMinute)
            {
                return false;
            }

            _starts.Enqueue(now);
            return true;
        }
    }
}
