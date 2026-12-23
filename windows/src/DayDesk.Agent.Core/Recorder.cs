namespace DayDesk.Agent.Core;

/// <summary>
/// Makes minutes and apps out of what is seen each second. It works in server time and only for the
/// account in front. Whoever calls SetFront has checked that this person confirmed the notice.
/// </summary>
public sealed class Recorder(TimeProvider time, ServerClock clock, Outbox outbox)
{
    /// <summary>With a check-in each minute, everything is on the site within 5 minutes.</summary>
    private static readonly TimeSpan PartLasts = TimeSpan.FromMinutes(4);

    /// <summary>A longer silence means that the PC slept, or that the helper sees nothing.</summary>
    private static readonly TimeSpan LongestGap = TimeSpan.FromSeconds(5);

    /// <summary>A window's title and address follow a moment after the window itself.</summary>
    private static readonly TimeSpan Settles = TimeSpan.FromSeconds(2);

    /// <summary>Some titles change each second. The site takes 10,000 apps from one PC in a day.</summary>
    private const int TitleChangesAnHour = 300;

    private readonly Lock _gate = new();
    private readonly List<MinuteRow> _minutes = [];
    private readonly List<AppPiece> _apps = [];
    private readonly Dictionary<string, Share> _shares = [];
    private string? _part;
    private long _partAt;
    private SignedIn? _front;
    private long _seenAt;
    private AppPiece? _open;
    private long? _tickAt;
    private DateTimeOffset _minute;
    private long _titlesFrom;
    private int _titles;

    /// <summary>Who is in front, or null when nothing may be kept about them.</summary>
    public void SetFront(SignedIn? person)
    {
        lock (_gate)
        {
            if (_front == person)
            {
                return;
            }

            Advance();
            Close(clock.ServerNow());
            _front = person;
        }
    }

    public void Seen(WindowsAccount account, Sample sample)
    {
        lock (_gate)
        {
            if (_front is not { IsLocked: false } || _front.Account != account)
            {
                return;
            }

            Advance();
            var share = ShareOf(account.Fingerprint);
            share.Keys += Math.Clamp(sample.Keys, 0, 1000);
            share.Clicks += Math.Clamp(sample.Clicks, 0, 1000);
            share.Mouse |= sample.Mouse || sample.Clicks > 0;
            _seenAt = time.GetTimestamp();
            Follow(sample.Window?.Cleaned());
        }
    }

    /// <summary>Call it each second.</summary>
    public void Tick()
    {
        lock (_gate)
        {
            Advance();
            if (!IsSeen)
            {
                Close(clock.ServerNow());
            }

            if (_part is not null && time.GetElapsedTime(_partAt) >= PartLasts)
            {
                Finish();
            }
        }
    }

    /// <summary>The program stops: keep what there is.</summary>
    public void Stop()
    {
        lock (_gate)
        {
            Advance();
            Close(clock.ServerNow());
            EndMinute();
            Finish();
        }
    }

    /// <summary>The first check-in after a start says how wrong the time was that was guessed until then.</summary>
    public void Move(TimeSpan by)
    {
        lock (_gate)
        {
            var moved = new ActivityPart(_minutes, _open is null ? _apps : [.. _apps, _open]).Moved(by);
            if (_open is not null)
            {
                _open = moved.Apps[^1];
            }

            var apps = moved.Apps.Take(_apps.Count).ToList();
            _minutes.Clear();
            _minutes.AddRange(moved.Minutes);
            _apps.Clear();
            _apps.AddRange(apps);
            _minute = Minute.Of(clock.ServerNow());
            outbox.Move(by);

            // The half-written part went away with its wrong time. The next minute writes it anew.
            _part = null;
        }
    }

    private bool IsSeen => time.GetElapsedTime(_seenAt) <= LongestGap;

    /// <summary>Gives the time since the last call to the minute that it was in, and ends minutes that are over.</summary>
    private void Advance()
    {
        var passed = _tickAt is { } before ? time.GetElapsedTime(before) : TimeSpan.Zero;
        _tickAt = time.GetTimestamp();
        var now = clock.ServerNow();
        if (passed > LongestGap)
        {
            // The PC slept. That time belongs to nobody.
            Close(now);
            passed = TimeSpan.Zero;
        }

        if (_front is { } person)
        {
            var share = ShareOf(person.Account.Fingerprint);
            share.Time += passed;
            share.Locked += person.IsLocked ? passed : TimeSpan.Zero;
        }

        var minute = Minute.Of(now);
        if (minute > _minute)
        {
            EndMinute();
            _minute = minute;
        }
    }

    private void EndMinute()
    {
        // One row for each minute of a PC: the account that had most of it.
        if (_shares.Count > 0)
        {
            var (account, share) = _shares.MaxBy(s => s.Value.Time);
            if (share.Time >= TimeSpan.FromSeconds(30) || share.HasInput)
            {
                var locked = share.Locked > share.Time / 2;
                _minutes.Add(new MinuteRow(
                    _minute, account, locked ? MinuteState.Locked : MinuteState.Active, locked ? 0 : share.Keys, locked ? 0 : share.Clicks,
                    !locked && share.Mouse));
            }

            _shares.Clear();
        }

        SaveSoFar();
    }

    private void Follow(FrontWindow? window)
    {
        var now = clock.ServerNow();
        if (window is null)
        {
            Close(now);
            return;
        }

        if (_open is not null)
        {
            _open = _open with { To = Later(_open.From, now) };
            if (Same(_open, window))
            {
                return;
            }

            var isUnknown = _open is { Title: null, Address: null };
            var sameApp = _open.App == window.App && (isUnknown || _open.PrivateWindow == window.IsPrivate);
            if (sameApp && now - _open.From < Settles)
            {
                _open = _open with { Title = window.Title, Address = window.Address, PrivateWindow = window.IsPrivate };
                return;
            }

            if (sameApp && _open.PrivateWindow == window.IsPrivate && !MayChangeTitle())
            {
                return;
            }

            Close(now);
        }

        _open = new AppPiece(Guid.NewGuid(), _front!.Account.Fingerprint, now, now, window.App, window.Title, window.Address, window.IsPrivate);
    }

    private static bool Same(AppPiece piece, FrontWindow window) =>
        (piece.App, piece.Title, piece.Address, piece.PrivateWindow) == (window.App, window.Title, window.Address, window.IsPrivate);

    private bool MayChangeTitle()
    {
        if (time.GetElapsedTime(_titlesFrom) >= TimeSpan.FromHours(1))
        {
            _titlesFrom = time.GetTimestamp();
            _titles = 0;
        }

        return ++_titles <= TitleChangesAnHour;
    }

    /// <summary>Until now, or until it was last seen when that is too long ago.</summary>
    private void Close(DateTimeOffset now)
    {
        if (_open is { } piece)
        {
            _open = null;
            piece = IsSeen ? piece with { To = Later(piece.From, now) } : piece;
            if (piece.To > piece.From)
            {
                _apps.Add(piece);
            }
        }
    }

    /// <summary>Written each minute, so that a power cut costs a minute at most.</summary>
    private void SaveSoFar()
    {
        var soFar = new ActivityPart([.. _minutes], _open is { } open && open.To > open.From ? [.. _apps, open] : [.. _apps]);
        if (soFar.IsEmpty)
        {
            return;
        }

        if (_part is null)
        {
            _part = outbox.NewName(clock.ServerNow());
            _partAt = time.GetTimestamp();
        }

        outbox.Write(_part, soFar, isFinished: false);
    }

    private void Finish()
    {
        var now = clock.ServerNow();
        var goesOn = IsSeen ? _open : null;
        Close(now);
        var part = new ActivityPart([.. _minutes], [.. _apps]);
        if (!part.IsEmpty)
        {
            outbox.Write(_part ?? outbox.NewName(now), part, isFinished: true);
        }

        _minutes.Clear();
        _apps.Clear();
        _part = null;
        if (goesOn is not null)
        {
            _open = goesOn with { Id = Guid.NewGuid(), From = now, To = now };
        }
    }

    private Share ShareOf(string account)
    {
        if (!_shares.TryGetValue(account, out var share))
        {
            _shares[account] = share = new Share();
        }

        return share;
    }

    private static DateTimeOffset Later(DateTimeOffset one, DateTimeOffset other) => one > other ? one : other;

    private sealed class Share
    {
        public TimeSpan Time { get; set; }

        public TimeSpan Locked { get; set; }

        public int Keys { get; set; }

        public int Clicks { get; set; }

        public bool Mouse { get; set; }

        public bool HasInput => Keys > 0 || Clicks > 0 || Mouse;
    }
}
