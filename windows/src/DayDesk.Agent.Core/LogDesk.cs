namespace DayDesk.Agent.Core;

/// <summary>A network that the PC is on. Key tells one from another of the same name.</summary>
public sealed record NetworkNow(string Key, ConnectionKind Kind, string? Name);

/// <summary>Something that goes on, as it is remembered over a restart.</summary>
public sealed record OpenSpan(Guid Id, string Account, DateTimeOffset From, TimeGuess? Guess);

public sealed record OpenConnection(OpenSpan Span, NetworkNow Network);

/// <summary>Private time of one Windows account. Span is null while someone else is in front.</summary>
public sealed record PrivateNow(OpenSpan? Span);

/// <summary>How long it was on, on one day of the PC's own calendar: each minute with some of it counts, as on the site.</summary>
public sealed record PrivateUsed(DateOnly Day, int Minutes, DateTimeOffset LastMinute);

/// <summary>What the logs of the PC need to go on after a restart.</summary>
public sealed record LogMemory
{
    public Dictionary<string, PrivateNow> Private { get; init; } = [];

    public Dictionary<string, PrivateUsed> Used { get; init; } = [];

    public List<OpenConnection> Connections { get; init; } = [];

    /// <summary>The storage that was plugged in when it was last looked at, with its name. Null before the first look.</summary>
    public Dictionary<string, string>? Usb { get; set; }

    /// <summary>The same for all else that is plugged in by USB.</summary>
    public Dictionary<string, string>? UsbDevices { get; set; }

    /// <summary>What came or went since then is never told: it was in Private time, or in an account that isn't recorded.</summary>
    public bool IsUnsaid { get; set; }

    /// <summary>The first full minute after Private time.</summary>
    public DateTimeOffset? PrivateUntil { get; set; }

    /// <summary>The last moment that the program knows of.</summary>
    public DateTimeOffset AliveAt { get; set; }

    public TimeGuess? AliveGuess { get; set; }
}

/// <summary>
/// Storage, scans, what is copied, networks, failed sign-ins and Private time: decides what of it may be noted,
/// for whom and until when. It works in server time. Nothing of the first five is noted in Private time.
/// </summary>
public sealed class LogDesk
{
    private const int LongestName = 120;
    private const int LongestFile = 300;
    private const int LongestCopy = 1000;

    /// <summary>The site takes 2,000 in an hour from one PC, all of them together.</summary>
    private const int MostAnHour = 300;

    private static readonly TimeSpan LeastSteady = TimeSpan.FromMinutes(30);
    private static readonly TimeSpan LongestSteady = TimeSpan.FromDays(1);
    private static readonly TimeSpan LongestSteadyGap = TimeSpan.FromMinutes(10);

    /// <summary>Shorter ones are the network changing over.</summary>
    private static readonly TimeSpan ShortestDrop = TimeSpan.FromMinutes(1);
    private static readonly TimeSpan LongestGap = TimeSpan.FromSeconds(5);
    private static readonly TimeSpan SavedEvery = TimeSpan.FromMinutes(1);

    private readonly TimeProvider _time;
    private readonly ServerClock _clock;
    private readonly Outbox _outbox;
    private readonly Lock _gate = new();
    private readonly LogMemory _memory;
    private readonly Dictionary<(Type Kind, string? Account), Queue<long>> _noted = [];
    private readonly List<(string Name, ActivityPart Part)> _notWritten = [];
    private IReadOnlyList<NetworkNow>? _networks;
    private IReadOnlyDictionary<string, string>? _usb;
    private IReadOnlyDictionary<string, string>? _usbDevices;
    private WindowsAccount? _front;
    private bool _isOnDisk;
    private bool _isThere;
    private bool _mayNote;
    private long? _offlineSince;
    private long? _tickAt;
    private long _savedAt;
    private bool _isUnsaved;
    private bool _hasLearned;

    public LogDesk(TimeProvider time, ServerClock clock, Outbox outbox)
    {
        (_time, _clock, _outbox) = (time, clock, outbox);
        var kept = outbox.ReadLogs();
        (_memory, _isOnDisk) = (kept ?? new LogMemory(), kept is not null);
        _hasLearned = clock.Base.IsSure;
        _savedAt = time.GetTimestamp();
        EndConnections(_memory.AliveAt, _memory.AliveGuess);
        Save();
    }

    public string? Problem { get; private set; }

    /// <summary>Called when storage was plugged in or something was scanned, and noted. A rule may be about it.</summary>
    public Action<WindowsAccount, UsbKind, string>? Used { get; set; }

    /// <summary>Who is in front, and whether what the whole PC does may be noted for them. Private time is looked at here.</summary>
    public void SetFront(WindowsAccount? account, bool mayNote)
    {
        lock (_gate)
        {
            mayNote &= account is not null;
            if ((account is null ? !_isThere : _isThere && account == _front) && mayNote == _mayNote)
            {
                return;
            }

            var couldNote = MayNoteNow;
            var isSomeoneElse = account is not null && account != _front;
            (_front, _isThere, _mayNote) = (account ?? _front, account is not null, mayNote);
            if (isSomeoneElse)
            {
                EndOfOthers(account!);
            }

            if (account is not null && !mayNote)
            {
                // What this person does with the PC is nobody's business, also later.
                EndConnections(Now(), Guess());
                _isUnsaved |= !_memory.IsUnsaid;
                _memory.IsUnsaid = true;
            }

            if (!couldNote && MayNoteNow)
            {
                BeginToNote();
            }

            Follow();
        }
    }

    public bool IsPrivate(WindowsAccount account)
    {
        lock (_gate)
        {
            return _memory.Private.ContainsKey(account.Fingerprint);
        }
    }

    /// <summary>Whether that moment was in this person's Private time that is on now. While someone else is in front, all of it is.</summary>
    public bool WasPrivate(WindowsAccount account, DateTimeOffset at)
    {
        lock (_gate)
        {
            return _memory.Private.GetValueOrDefault(account.Fingerprint) is { } now && (now.Span is not { } span || at >= span.From);
        }
    }

    public TimeSpan PrivateToday(WindowsAccount account)
    {
        lock (_gate)
        {
            return _memory.Used.GetValueOrDefault(account.Fingerprint) is { } used && used.Day == Today() ? TimeSpan.FromMinutes(used.Minutes) : TimeSpan.Zero;
        }
    }

    /// <summary>Only the person starts it and only the person ends it. True when something changed.</summary>
    public bool SetPrivate(WindowsAccount account, bool isOn)
    {
        lock (_gate)
        {
            if (isOn == _memory.Private.ContainsKey(account.Fingerprint))
            {
                return false;
            }

            if (isOn)
            {
                EndConnections(_clock.Base.Now(_time), Guess());
                _offlineSince = null;
                _memory.IsUnsaid |= account == _front;
                _memory.Private[account.Fingerprint] = new PrivateNow(account == _front ? BeginPrivate(account.Fingerprint) : null);
            }
            else
            {
                if (_memory.Private.Remove(account.Fingerprint, out var was) && was.Span is { } span)
                {
                    EndPrivate(span);
                }

                BeginToNote();
            }

            Save();
            return true;
        }
    }

    /// <summary>The storage that is plugged in now, by a key that stays the same while it is.</summary>
    public void Usb(IReadOnlyDictionary<string, string> now)
    {
        lock (_gate)
        {
            _usb = now;
            Follow();
        }
    }

    /// <summary>What else is plugged in by USB, in the same way. Null when that isn't known yet.</summary>
    public void UsbDevices(IReadOnlyDictionary<string, string>? now)
    {
        lock (_gate)
        {
            _usbDevices = now;
            if (now is not null && _looksUnsaid > 0 && MayNoteNow && !_memory.IsUnsaid)
            {
                // Two looks make a device sure, so the second one still finds what came in the last seconds of Private time.
                _looksUnsaid--;
                _memory.UsbDevices = null;
            }

            Follow();
        }
    }

    public void Networks(IReadOnlyList<NetworkNow> now, bool hasInternet)
    {
        lock (_gate)
        {
            _networks = now;
            if (hasInternet)
            {
                if (_offlineSince is { } since && MayNoteNow && _time.GetElapsedTime(since) is var took && took >= ShortestDrop)
                {
                    var to = Now();
                    Note(id => new Connection(id, to - took, to, _front!.Fingerprint, ConnectionKind.Drop), one => new PcLogs(Network: [one]));
                }

                _offlineSince = null;
            }
            else
            {
                _offlineSince ??= _time.GetTimestamp();
            }

            Follow();
        }
    }

    /// <summary>Someone failed to sign in to Windows. Name is null when the PC knows no such account.</summary>
    /// <param name="mayNote">Whether this PC notes that at all.</param>
    /// <summary>Answers whether it was noted.</summary>
    public bool SignInFailed(string? name, bool isSomeoneSignedIn, bool mayNote)
    {
        lock (_gate)
        {
            var isNoted = mayNote && (!isSomeoneSignedIn || MayNoteNow) && !_memory.Private.Values.Any(p => p.Span is not null);
            if (isNoted)
            {
                Note(
                    id => new FailedSignIn(id, Now(), isSomeoneSignedIn ? _front?.Fingerprint : null, Words.Clean(name, LongestName)),
                    one => new PcLogs(SignIns: [one]));
            }

            return isNoted;
        }
    }

    /// <summary>What a helper saw being copied. Whoever calls it has checked that this account's clipboard is noted.</summary>
    public void Take(WindowsAccount account, CopyNews news)
    {
        lock (_gate)
        {
            var text = news.IsImage ? null : Words.OfCopy(news.Text, LongestCopy);
            if (account == _front && !IsPrivateNow(account) && (news.IsImage || text is not null))
            {
                Note(id => new Copied(id, Now(), account.Fingerprint, text, news.IsImage ? true : null), one => new PcLogs(Clipboard: [one]));
            }
        }
    }

    public void Take(WindowsAccount account, ScanNews news)
    {
        lock (_gate)
        {
            if (account == _front && MayNoteNow)
            {
                Note(
                    id => new Scan(
                        id, Now(), account.Fingerprint, Words.Clean(news.Scanner, LongestName) ?? "Unknown scanner", Words.Clean(news.App, LongestName),
                        Words.Clean(news.File, LongestFile)),
                    one => new PcLogs(Scans: [one]));
                Used?.Invoke(account, UsbKind.Scanning, news.Scanner);
            }
        }
    }

    /// <summary>
    /// Input that a helper found too regular. Whoever calls it has checked that this person is recorded. It is noted on an
    /// employee's own PC too, and also after Private time began, when it ended before that.
    /// </summary>
    public void Take(WindowsAccount account, SteadyNews news)
    {
        lock (_gate)
        {
            var isPossible = news.Id != Guid.Empty && news.Took >= LeastSteady && news.Took <= LongestSteady && news.Before >= TimeSpan.Zero && news.Before <= LongestSteady
                && news.Gap <= LongestSteadyGap.TotalSeconds && news.Gap >= (news.Input == SteadyKind.Moves ? 1 : 0.1);
            var to = isPossible ? Now() - news.Before : default;
            if (!isPossible || WasPrivate(account, to))
            {
                return;
            }

            Note(
                _ => new SteadyInput(
                    news.Id, account.Fingerprint, to - news.Took, to, Math.Round(news.Gap, 1), news.Input, Words.Clean(news.App, LongestName), Words.Clean(news.Tool, LongestName)),
                one => new PcLogs(Steady: [one]));
        }
    }

    /// <summary>Call it each second.</summary>
    public void Tick()
    {
        lock (_gate)
        {
            LearnTime();
            var passed = _tickAt is { } before ? _time.GetElapsedTime(before) : TimeSpan.Zero;
            _tickAt = _time.GetTimestamp();
            if (passed > LongestGap)
            {
                // The PC slept. Nobody was without internet then.
                _offlineSince = _offlineSince is null ? null : _tickAt;
            }

            if (_isThere && _front is { } person && IsPrivateNow(person))
            {
                CountMinute(person.Fingerprint);
            }

            foreach (var waiting in _notWritten.ToList())
            {
                if (Try(() => _outbox.Write(waiting.Name, waiting.Part, isFinished: true)))
                {
                    _notWritten.Remove(waiting);
                }
            }

            var isGoingOn = _memory.Connections.Count + _memory.Private.Count > 0;
            if (_isUnsaved || (isGoingOn && _time.GetElapsedTime(_savedAt) >= SavedEvery))
            {
                Save();
            }
        }
    }

    /// <summary>So many more looks at what is plugged in only say what was there before.</summary>
    private int _looksUnsaid;

    private bool MayNoteNow => _mayNote && _front is { } person && !IsPrivateNow(person);

    private bool IsPrivateNow(WindowsAccount account) => _memory.Private.ContainsKey(account.Fingerprint);

    private DateTimeOffset Now() => _clock.Base.Now(_time);

    private DateOnly Today() => DateOnly.FromDateTime(_time.GetLocalNow().DateTime);

    private TimeGuess? Guess() => _clock.Base.IsSure ? null : _clock.Guess;

    private void CountMinute(string account)
    {
        var now = Now();
        var minute = now.AddTicks(-(now.Ticks % TimeSpan.TicksPerMinute));
        var used = _memory.Used.GetValueOrDefault(account);
        if (used?.Day != Today())
        {
            _memory.Used[account] = new PrivateUsed(Today(), 1, minute);
        }
        else if (used.LastMinute != minute)
        {
            _memory.Used[account] = used with { Minutes = used.Minutes + 1, LastMinute = minute };
        }
    }

    /// <summary>From now on it may be noted. What was seen before, and a time without internet until now, stay unsaid.</summary>
    private void BeginToNote()
    {
        _offlineSince = _offlineSince is null ? null : _time.GetTimestamp();
        if (_memory.IsUnsaid)
        {
            // The last look can be some seconds old. The next one is the first that counts.
            (_usb, _usbDevices, _networks) = (null, null, null);
        }
    }

    /// <summary>Another account is in front now. Private time belongs to one account, and a connection to one person.</summary>
    private void EndOfOthers(WindowsAccount front)
    {
        foreach (var (account, now) in _memory.Private.Where(p => p.Key != front.Fingerprint && p.Value.Span is not null).ToList())
        {
            EndPrivate(now.Span!);
            _memory.Private[account] = new PrivateNow(null);
        }

        if (_memory.Private.GetValueOrDefault(front.Fingerprint) is { Span: null })
        {
            _memory.Private[front.Fingerprint] = new PrivateNow(BeginPrivate(front.Fingerprint));
            _memory.IsUnsaid = true;
        }

        if (_memory.Connections.Exists(c => c.Span.Account != front.Fingerprint))
        {
            EndConnections(Now(), Guess());
        }

        _offlineSince = _offlineSince is null ? null : _time.GetTimestamp();
        _isUnsaved = true;
    }

    /// <summary>Compares what is there with what was noted.</summary>
    private void Follow()
    {
        if (!MayNoteNow)
        {
            return;
        }

        var account = _front!.Fingerprint;
        if (_memory.IsUnsaid && (_usb is not null || _usbDevices is not null))
        {
            // What came or went meanwhile is known from now on, and never told.
            (_memory.Usb, _memory.UsbDevices, _memory.IsUnsaid) = (null, null, false);
            _looksUnsaid = 2;
            _isUnsaved = true;
        }

        // The site counts Private time by whole minutes and refuses what is from the last of them, also a connection that
        // goes on for hours. So what is there then is told a moment later.
        var isLastMinute = _memory.PrivateUntil is { } until && until > Now() && until - Now() <= TimeSpan.FromMinutes(1);
        if (_usb is { } usb && (_memory.Usb is null || !isLastMinute))
        {
            _memory.Usb = Compare(_memory.Usb, usb, device => Used?.Invoke(_front!, UsbKind.Storage, device));
        }

        if (_usbDevices is { } devices && (_memory.UsbDevices is null || !isLastMinute))
        {
            _memory.UsbDevices = Compare(_memory.UsbDevices, devices, null);
        }

        if (_networks is { } networks && !isLastMinute)
        {
            foreach (var gone in _memory.Connections.Where(c => !networks.Contains(c.Network)).ToList())
            {
                EndConnection(gone, Now(), Guess());
            }

            foreach (var network in networks.Where(n => !_memory.Connections.Exists(c => c.Network == n)).ToList())
            {
                var (from, guess) = (Now(), Guess());
                Note(
                    id => new Connection(id, from, null, account, network.Kind, Words.Clean(network.Name, LongestName)),
                    one =>
                    {
                        _memory.Connections.Add(new OpenConnection(new OpenSpan(one.Id, account, from, guess), network));
                        _isUnsaved = true;
                        return new PcLogs(Network: [one]);
                    });
            }
        }
    }

    /// <summary>Notes what came and went, and answers what is there now.</summary>
    private Dictionary<string, string> Compare(Dictionary<string, string>? before, IReadOnlyDictionary<string, string> now, Action<string>? pluggedIn)
    {
        var (came, gone) = before is null ? ([], [])
            : (now.Where(n => !before.ContainsKey(n.Key)).Select(n => n.Value).ToList(), before.Where(b => !now.ContainsKey(b.Key)).Select(b => b.Value).ToList());
        foreach (var device in came)
        {
            NoteUsb(device, UsbEvent.PluggedIn);
            pluggedIn?.Invoke(device);
        }

        foreach (var device in gone)
        {
            NoteUsb(device, UsbEvent.Removed);
        }

        if (before is not null && came.Count + gone.Count == 0)
        {
            return before;
        }

        _isUnsaved = true;
        return new Dictionary<string, string>(now);
    }

    private void NoteUsb(string device, UsbEvent what) =>
        Note(id => new UsbNews(id, Now(), _front!.Fingerprint, Words.Clean(device, LongestName) ?? "USB device", what), one => new PcLogs(Usb: [one]));

    private void EndConnections(DateTimeOffset at, TimeGuess? guess)
    {
        foreach (var one in _memory.Connections.ToList())
        {
            EndConnection(one, at, guess);
        }
    }

    private void EndConnection(OpenConnection one, DateTimeOffset at, TimeGuess? guess)
    {
        _memory.Connections.Remove(one);
        _isUnsaved = true;
        var to = at > one.Span.From ? at : one.Span.From;
        Write(
            to, guess,
            new PcLogs(Network: [new Connection(one.Span.Id, one.Span.From, to, one.Span.Account, one.Network.Kind, Words.Clean(one.Network.Name, LongestName))]));
    }

    private OpenSpan BeginPrivate(string account)
    {
        var span = new OpenSpan(Guid.NewGuid(), account, Now(), Guess());
        Write(span.From, span.Guess, new PcLogs(PrivateTimes: [new PrivateSpan(span.Id, span.From, null, account)]));
        return span;
    }

    private void EndPrivate(OpenSpan span)
    {
        var to = Now() > span.From ? Now() : span.From;
        _memory.PrivateUntil = to.AddTicks((TimeSpan.TicksPerMinute - (to.Ticks % TimeSpan.TicksPerMinute)) % TimeSpan.TicksPerMinute);
        Write(to, Guess(), new PcLogs(PrivateTimes: [new PrivateSpan(span.Id, span.From, to, span.Account)]));
    }

    /// <summary>
    /// The first check-in after a start says what time it is. What was written is put right by the outbox, and here
    /// what still goes on.
    /// </summary>
    private void LearnTime()
    {
        if (_hasLearned || !_clock.Base.IsSure)
        {
            return;
        }

        _hasLearned = true;
        OpenSpan Right(OpenSpan span) =>
            span.Guess is { } was ? span with { From = Earlier(span.From + was.ClockOffset - _clock.Offset, Now()), Guess = null } : span;
        for (var i = 0; i < _memory.Connections.Count; i++)
        {
            _memory.Connections[i] = _memory.Connections[i] with { Span = Right(_memory.Connections[i].Span) };
        }

        foreach (var (account, now) in _memory.Private.ToList())
        {
            _memory.Private[account] = new PrivateNow(now.Span is { } span ? Right(span) : null);
        }

        _isUnsaved = true;
    }

    private void Note<T>(Func<Guid, T> make, Func<T, PcLogs> list)
        where T : IPcLog
    {
        var one = make(Guid.NewGuid());
        if (!_noted.TryGetValue((typeof(T), one.Account), out var times))
        {
            _noted[(typeof(T), one.Account)] = times = [];
        }

        while (times.TryPeek(out var first) && _time.GetElapsedTime(first) > TimeSpan.FromHours(1))
        {
            times.Dequeue();
        }

        if (times.Count < MostAnHour)
        {
            times.Enqueue(_time.GetTimestamp());
            Write(one.Begins, Guess(), list(one));
        }
    }

    private void Write(DateTimeOffset at, TimeGuess? guess, PcLogs logs)
    {
        var (name, part) = (Outbox.NewName(at), new ActivityPart([], [], guess, logs));
        if (!Try(() => _outbox.Write(name, part, isFinished: true)) && _notWritten.Count < MostAnHour)
        {
            _notWritten.Add((name, part));
        }
    }

    private void Save()
    {
        // Before anyone has confirmed the notice there is nothing in it, and then there is no file either.
        if (!_isOnDisk && _memory is { Usb: null, UsbDevices: null, Connections.Count: 0, Private.Count: 0, Used.Count: 0 })
        {
            _isUnsaved = false;
            return;
        }

        (_memory.AliveAt, _memory.AliveGuess) = (Now(), Guess());
        _isUnsaved = !Try(() => _outbox.KeepLogs(_memory));
        _isOnDisk |= !_isUnsaved;
        _savedAt = _time.GetTimestamp();
    }

    private bool Try(Action work)
    {
        try
        {
            work();
            Problem = null;
            return true;
        }
        catch (Exception problem) when (problem is IOException or UnauthorizedAccessException)
        {
            Problem = problem.GetType().Name;
            return false;
        }
    }

    private static DateTimeOffset Earlier(DateTimeOffset one, DateTimeOffset other) => one < other ? one : other;
}
