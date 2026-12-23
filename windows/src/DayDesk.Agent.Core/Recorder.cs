namespace DayDesk.Agent.Core;

/// <summary>
/// Makes minutes and apps out of what is seen each second. It works in server time and only for the
/// account in front. Whoever calls SetFront has checked that this person confirmed the notice.
/// A full disk never stops it: what can't be written stays in memory and is tried again each minute.
/// </summary>
public sealed class Recorder(TimeProvider time, ServerClock clock, Outbox outbox)
{
    /// <summary>With a check-in each minute, everything is on the site within 5 minutes.</summary>
    private static readonly TimeSpan PartLasts = TimeSpan.FromMinutes(3);

    /// <summary>A longer silence means that the PC slept, or that the helper sees nothing.</summary>
    private static readonly TimeSpan LongestGap = TimeSpan.FromSeconds(5);

    /// <summary>A window's title and address follow a moment after the window itself.</summary>
    private static readonly TimeSpan Settles = TimeSpan.FromSeconds(2);

    /// <summary>A helper looks once a second. One that someone tampered with could tell more.</summary>
    private static readonly TimeSpan WindowsAtMostEvery = TimeSpan.FromMilliseconds(300);

    /// <summary>Half a day of parts. Only a disk that stays full gets there.</summary>
    private const int MostInMemory = 250;

    private readonly Lock _gate = new();
    private readonly List<MinuteRow> _minutes = [];
    private readonly List<AppPiece> _apps = [];
    private readonly Dictionary<string, string> _files = [];
    private readonly List<(string Name, ActivityPart Part)> _notWritten = [];
    private readonly Dictionary<string, Limits> _limits = [];
    private Dictionary<string, Share> _shares = [];
    private TimeBase _time = clock.Base;
    private SignedIn? _front;
    private bool _isPrivate;
    private AppPiece? _open;
    private bool _pageIsLeftOut;
    private DateTimeOffset _lastEnd;
    private DateTimeOffset _minute;
    private long? _partSince;
    private long? _tickAt;
    private long _seenAt;
    private long? _windowAt;

    /// <summary>What went wrong with the disk the last time, or null when all was written.</summary>
    public string? Problem { get; private set; }

    /// <summary>Who is in front, or null when nothing may be kept about them.</summary>
    /// <param name="isPrivate">Private time is on. Then only that is kept of each minute.</param>
    public void SetFront(SignedIn? person, bool isPrivate = false)
    {
        lock (_gate)
        {
            isPrivate &= person is not null;
            if (_front == person && _isPrivate == isPrivate)
            {
                return;
            }

            Advance();
            Close(Now());
            (_front, _isPrivate) = (person, isPrivate);
            if (isPrivate)
            {
                ShareOf(person!.Account.Fingerprint).IsPrivate = true;
            }

            _windowAt = null;
        }
    }

    public void Seen(WindowsAccount account, Sample sample)
    {
        lock (_gate)
        {
            if (_isPrivate || _front is not { IsLocked: false } || _front.Account != account)
            {
                return;
            }

            Advance();
            ShareOf(account.Fingerprint).Add(sample.Keys, sample.Clicks, sample.Mouse);
            _seenAt = time.GetTimestamp();
            if (_windowAt is { } last && time.GetElapsedTime(last) < WindowsAtMostEvery)
            {
                return;
            }

            _windowAt = _seenAt;
            Follow(account.Fingerprint, sample.Window?.Cleaned());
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
                Close(Now());
            }

            if (_partSince is { } since && time.GetElapsedTime(since) >= PartLasts)
            {
                Finish();
            }
        }
    }

    /// <summary>The program stops: keep what there is. Nothing is taken in any more.</summary>
    /// <param name="forGood">No later start will go on with this minute, so it is sent as it is.</param>
    public void Stop(bool forGood = false)
    {
        lock (_gate)
        {
            Advance();
            Close(Now());
            _front = null;
            if (forGood)
            {
                EndMinute();
            }
            else if (_shares.Count > 0)
            {
                Try(() => outbox.Keep(new OpenMinute(_minute, _shares, Guess)));
                _shares = [];
            }

            Finish();
        }
    }

    private bool IsSeen => time.GetElapsedTime(_seenAt) <= LongestGap;

    private TimeGuess? Guess => _time.IsSure ? null : clock.Guess;

    private DateTimeOffset Now() => _time.Now(time);

    /// <summary>Gives the time since the last call to the minute that it was in, and ends minutes that are over.</summary>
    private void Advance()
    {
        LearnTime();
        var now = Now();
        if (_tickAt is null)
        {
            GoOn(Minute.Of(now));
        }

        var passed = _tickAt is { } before ? time.GetElapsedTime(before) : TimeSpan.Zero;
        _tickAt = time.GetTimestamp();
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
            share.IsPrivate |= _isPrivate;
            share.Locked += person.IsLocked ? passed : TimeSpan.Zero;
        }

        var minute = Minute.Of(now);
        if (minute > _minute)
        {
            EndMinute();
            _minute = minute;
        }
    }

    /// <summary>After a start within the minute of the last stop, that minute goes on.</summary>
    private void GoOn(DateTimeOffset minute)
    {
        _minute = minute;
        if (outbox.TakeOpenMinute() is not { } left)
        {
            return;
        }

        if (left.At == minute)
        {
            _shares = left.Shares;
        }
        else if (Share.RowOf(left.At, left.Shares) is { } row)
        {
            Write(Outbox.NewName(left.At), new ActivityPart([row], [], left.Guess), isFinished: true);
        }
    }

    /// <summary>
    /// The site said what time it is. The first time after a start, everything that was noted with a
    /// guessed time is put right. It happens here, so nothing can be noted in between.
    /// </summary>
    private void LearnTime()
    {
        var latest = clock.Base;
        if (latest == _time)
        {
            return;
        }

        var wasGuessed = !_time.IsSure;
        var by = latest.Then - (_time.Then + time.GetElapsedTime(_time.At, latest.At));
        _time = latest;
        if (!wasGuessed)
        {
            return;
        }

        var moved = new ActivityPart([.. _minutes], [.. _apps]).Moved(by);
        _minutes.Clear();
        _minutes.AddRange(moved.Minutes);
        _apps.Clear();
        _apps.AddRange(moved.Apps);
        _open = _open is { } open ? open with { From = open.From + by, To = open.To + by } : null;
        _lastEnd = _lastEnd == default ? default : _lastEnd + by;
        for (var i = 0; i < _notWritten.Count; i++)
        {
            var (name, part) = _notWritten[i];
            _notWritten[i] = part.Guess?.Run == clock.Guess.Run ? (name, part.Moved(by)) : (name, part);
        }

        _files.Clear();
        outbox.LearnTime(clock.Guess, clock.Offset, clock.GuessedStart + by);
        if (_tickAt is not null)
        {
            // The minute that is going on now may have begun in what turns out to be the one before.
            _minute = Minute.Of(_minute + by);
        }
    }

    private void EndMinute()
    {
        if (Share.RowOf(_minute, _shares) is { } row)
        {
            _minutes.Add(row);
        }

        _shares = [];
        if (_time.IsSure)
        {
            // A PC clock that jumped days ahead must not delete what waits.
            outbox.Clean(Now());
        }

        SaveSoFar();
    }

    private void Follow(string account, FrontWindow? window)
    {
        var now = Now();
        if (window is null)
        {
            Close(now);
            return;
        }

        var limits = _limits.TryGetValue(account, out var known) ? known : _limits[account] = new Limits(time);
        var leaveOut = false;
        if (_open is not null)
        {
            _open = _open with { To = Later(_open.From, now) };
            if (Same(_open, window))
            {
                return;
            }

            var isUnknown = _open is { Title: null, Address: null };
            var sameApp = _open.App == window.App && (isUnknown || _open.PrivateWindow == window.IsPrivate);
            if (sameApp && !_pageIsLeftOut && now - _open.From < Settles)
            {
                _open = _open with { Title = window.Title, Address = window.Address, PrivateWindow = window.IsPrivate };
                return;
            }

            if (sameApp && _open.PrivateWindow == window.IsPrivate && !limits.Titles.Allows())
            {
                // From here on only the app is known, not the page: a wrong page would be a false record.
                leaveOut = true;
                window = window with { Title = null, Address = null };
                if (Same(_open, window))
                {
                    return;
                }
            }

            Close(now);
        }

        _pageIsLeftOut = leaveOut;
        if (limits.PiecesAnHour.Allows() && limits.PiecesADay.Allows())
        {
            var from = Later(now, _lastEnd);
            _open = new AppPiece(Guid.NewGuid(), account, from, from, window.App, window.Title, window.Address, window.IsPrivate);
        }
    }

    private static bool Same(AppPiece piece, FrontWindow window) =>
        (piece.App, piece.Title, piece.Address, piece.PrivateWindow) == (window.App, window.Title, window.Address, window.IsPrivate);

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
                _lastEnd = piece.To;
            }
        }
    }

    /// <summary>Written each minute, so that a power cut costs a minute at most.</summary>
    private void SaveSoFar()
    {
        Problem = null;
        foreach (var (name, part) in _notWritten.ToList())
        {
            if (Try(() => outbox.Write(name, part, isFinished: true)))
            {
                _notWritten.Remove((name, part));
            }
        }

        WriteAll(_open is { } open && open.To > open.From ? [.. _apps, open] : _apps, isFinished: false);
    }

    private void Finish()
    {
        var now = Now();
        var goesOn = IsSeen ? _open : null;
        Close(now);
        WriteAll(_apps, isFinished: true);
        _minutes.Clear();
        _apps.Clear();
        _files.Clear();

        // The minute that isn't over yet needs an end too, also when nobody is there any more.
        _partSince = goesOn is null && _shares.Count == 0 ? null : time.GetTimestamp();
        if (goesOn is not null)
        {
            var from = Later(now, _lastEnd);
            _open = goesOn with { Id = Guid.NewGuid(), From = from, To = from };
        }
    }

    /// <summary>A file for each account: the site may know one of them and not yet the other.</summary>
    private void WriteAll(List<AppPiece> apps, bool isFinished)
    {
        foreach (var account in _minutes.Select(m => m.Account).Concat(apps.Select(a => a.Account)).Distinct().ToList())
        {
            var part = new ActivityPart([.. _minutes.Where(m => m.Account == account)], [.. apps.Where(a => a.Account == account)], Guess);
            if (!_files.TryGetValue(account, out var name))
            {
                _files[account] = name = Outbox.NewName(part.Begins);
            }

            Write(name, part, isFinished);
        }
    }

    private void Write(string name, ActivityPart part, bool isFinished)
    {
        if (!Try(() => outbox.Write(name, part, isFinished)) && isFinished)
        {
            if (_notWritten.Count >= MostInMemory)
            {
                _notWritten.RemoveAt(0);
            }

            _notWritten.Add((name, part));
        }
    }

    private bool Try(Action work)
    {
        try
        {
            work();
            return true;
        }
        catch (Exception problem) when (problem is IOException or UnauthorizedAccessException)
        {
            Problem = problem.GetType().Name;
            return false;
        }
    }

    private Share ShareOf(string account)
    {
        _partSince ??= time.GetTimestamp();
        if (!_shares.TryGetValue(account, out var share))
        {
            _shares[account] = share = new Share();
        }

        return share;
    }

    private static DateTimeOffset Later(DateTimeOffset one, DateTimeOffset other) => one > other ? one : other;

    /// <summary>
    /// Some titles change each second, and a helper that someone tampered with could tell anything. The site
    /// takes 10,000 apps from one PC in a day, so no account may use them all up. Each account has its own.
    /// </summary>
    private sealed class Limits(TimeProvider time)
    {
        public Limit Titles { get; } = new(time, 300, TimeSpan.FromHours(1));

        public Limit PiecesAnHour { get; } = new(time, 1500, TimeSpan.FromHours(1));

        public Limit PiecesADay { get; } = new(time, 8000, TimeSpan.FromDays(1));
    }

    private sealed class Limit(TimeProvider time, int most, TimeSpan during)
    {
        private long _since = time.GetTimestamp();
        private int _count;

        public bool Allows()
        {
            if (time.GetElapsedTime(_since) >= during)
            {
                _since = time.GetTimestamp();
                _count = 0;
            }

            return ++_count <= most;
        }
    }
}
