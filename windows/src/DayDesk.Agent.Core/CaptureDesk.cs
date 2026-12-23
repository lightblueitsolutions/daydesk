namespace DayDesk.Agent.Core;

/// <summary>
/// Decides when a picture is taken and when a clip is made, and keeps what the helper brings. Only of the
/// account in front, never on a locked screen, and never before the notice was confirmed: whoever calls
/// SetFront has checked that. What a helper brings without an order, or for another order, counts for nothing.
/// </summary>
/// <param name="later">When in a minute this PC takes its scheduled pictures. By chance, so that not every PC sends at once.</param>
public sealed class CaptureDesk(TimeProvider time, ServerClock clock, MediaBox box, TimeSpan? later = null)
{
    private const int MostScreens = 16;
    private const int MostPicture = 700_000;
    private const int MostSmall = 200_000;
    private const long MostClip = 200_000_000;
    private const int LongestClip = 610;

    private static readonly TimeSpan PictureTakes = TimeSpan.FromSeconds(20);
    private static readonly TimeSpan ClipBeginsWithin = TimeSpan.FromSeconds(30);
    private static readonly TimeSpan ClipArrivesWithin = TimeSpan.FromMinutes(2);

    private readonly TimeSpan _later = later ?? TimeSpan.FromSeconds(Random.Shared.Next(60));

    private readonly Lock _gate = new();
    private readonly Dictionary<string, long> _lastSlot = [];
    private readonly HashSet<Guid> _done = [];
    private TimeBase _time = clock.Base;
    private IReadOnlyList<AgentCommand> _commands = [];
    private SignedIn? _front;
    private AccountRules? _rules;
    private Shot? _shot;
    private Clip? _clip;

    /// <summary>For the program's own log: what went wrong last.</summary>
    public string? Problem { get; private set; }

    /// <summary>Who is in front and what the settings say, or null when nothing may be captured now.</summary>
    public void SetFront(SignedIn? person, AccountRules? rules)
    {
        lock (_gate)
        {
            Allow(person, rules);
        }
    }

    /// <param name="rulesFor">The settings as they are now: they may have come together with these commands.</param>
    public void Follow(IReadOnlyList<AgentCommand> commands, Func<SignedIn, AccountRules?>? rulesFor = null)
    {
        lock (_gate)
        {
            _commands = commands;
            if (_front is { } person && rulesFor is not null)
            {
                Allow(person, rulesFor(person));
            }
        }
    }

    public (ShotOrder? Shot, ClipOrder? Clip) OrdersFor(WindowsAccount account)
    {
        lock (_gate)
        {
            return (_shot is { } shot && shot.Account == account ? shot.Order : null,
                _clip is { IsOver: false } clip && clip.Account == account ? clip.Order : null);
        }
    }

    /// <summary>Call it each second. Says whether there is something new to tell a helper.</summary>
    public bool Tick()
    {
        lock (_gate)
        {
            LearnTime();
            var (shot, clip) = (_shot?.Order, _clip is { IsOver: false } running ? running.Order : null);
            GoOnWithClip();
            NextClip();
            NextShot();
            return shot != _shot?.Order || clip != (_clip is { IsOver: false } now ? now.Order : null);
        }
    }

    public void Take(WindowsAccount account, TakenPicture picture)
    {
        lock (_gate)
        {
            if (_shot is not { } shot || shot.Account != account || shot.Order.Id != picture.Order
                || picture.Screen is < 1 or > MostScreens || (shot.Order.Screen != 0 && shot.Order.Screen != picture.Screen)
                || picture.Blurred != shot.Order.Blur
                || !IsWebP(picture.Picture, MostPicture) || !IsWebP(picture.Small, MostSmall)
                || !shot.Screens.Add(picture.Screen))
            {
                return;
            }

            var item = new MediaItem(
                shot.Reason == ShotReason.OnDemand ? shot.Order.Id : Guid.NewGuid(), MediaKind.Screenshot, shot.At, account.Fingerprint, picture.Screen, 0,
                Blurred: picture.Blurred, Reason: shot.Reason, Guess: shot.Guess);
            Try(() => box.PutShot(item, picture.Picture, picture.Small));
            if (shot.Reason == ShotReason.OnDemand)
            {
                _done.Add(shot.Order.Id);
                _shot = null;
            }
        }
    }

    public void Take(WindowsAccount account, ClipNews news)
    {
        lock (_gate)
        {
            if (_clip is not { } clip || clip.Account != account || clip.Order.Id != news.Order)
            {
                return;
            }

            if (news.Failed)
            {
                // A helper wrote this, so only a short line of plain letters goes into the log.
                Drop($"no clip could be made: {new string([.. (news.Problem ?? "").Where(c => c is >= ' ' and <= '~').Take(120)])}");
            }
            else if (news.Began)
            {
                clip.BeganAt ??= time.GetTimestamp();
            }
            else if (clip.BeganAt is { } began && news.Bytes is { } bytes && news.Number == clip.Pieces && clip.Length + bytes.Length <= MostClip)
            {
                // It ended by itself, or because it was told to. Either way it isn't longer than the time that went by.
                var longest = (int)Math.Min(LongestClip, Math.Ceiling(time.GetElapsedTime(began, clip.EndedAt ?? time.GetTimestamp()).TotalSeconds) + 1);
                End(clip);
                clip.Pieces++;
                clip.HeardAt = time.GetTimestamp();
                if (!Try(() =>
                {
                    clip.File ??= box.StartClip(clip.Order.Id);
                    clip.File.Append(bytes);
                    if (news.IsLast)
                    {
                        var at = _time.Now(time) - time.GetElapsedTime(began);
                        clip.File.Finish(new MediaItem(
                            clip.Order.Id, MediaKind.Clip, at, account.Fingerprint, clip.Order.Screen, 0,
                            Blurred: clip.Order.Blur, Reason: ShotReason.OnDemand, Seconds: Math.Clamp(news.Seconds, 1, longest), Guess: Guess));
                    }
                }))
                {
                    Drop("the clip could not be written");
                }
                else if (news.IsLast)
                {
                    Drop(null);
                }
            }
            else
            {
                Drop("the clip came in the wrong order");
            }
        }
    }

    /// <summary>The helper has gone, and what it was making with it.</summary>
    public void HelperEnded(WindowsAccount account)
    {
        lock (_gate)
        {
            _shot = _shot?.Account == account ? null : _shot;
            if (_clip?.Account == account)
            {
                Drop("the helper ended during a clip");
            }
        }
    }

    private TimeGuess? Guess => _time.IsSure ? null : clock.Guess;

    private void Allow(SignedIn? person, AccountRules? rules)
    {
        (_front, _rules) = person is { IsLocked: false } && rules is { Record: true } ? (person, rules) : (null, null);
        if (_shot is { } shot && (shot.Account != _front?.Account || _rules?.Screenshots?.Blur != shot.Order.Blur))
        {
            _shot = null;
        }

        if (_clip is { IsOver: false } clip && (clip.Account != _front?.Account || _rules?.Screenshots?.Blur != clip.Order.Blur))
        {
            End(clip);
        }
    }

    private void LearnTime()
    {
        var latest = clock.Base;
        if (latest == _time)
        {
            return;
        }

        var by = latest.Then - (_time.Then + time.GetElapsedTime(_time.At, latest.At));
        var wasGuessed = !_time.IsSure;
        _time = latest;
        if (wasGuessed)
        {
            if (_shot is { } shot)
            {
                (shot.At, shot.Guess) = (shot.At + by, null);
            }

            Try(() => box.LearnTime(clock.Guess, clock.Offset, clock.GuessedStart + by));
        }
    }

    private void GoOnWithClip()
    {
        if (_clip is not { } clip)
        {
            return;
        }

        var command = _commands.FirstOrDefault(c => c.Name == AgentCommand.Record && c.Id == clip.Order.Id);
        if (!clip.IsOver && command is not null)
        {
            if (command.Stop)
            {
                End(clip);
            }
            else if (command.Seconds is >= 1 and <= LongestClip)
            {
                clip.Order = clip.Order with { Seconds = command.Seconds };
            }
        }

        if (clip.BeganAt is null && time.GetElapsedTime(clip.OrderedAt) > ClipBeginsWithin)
        {
            Drop("the clip never began");
        }
        else if (clip.BeganAt is { } began && !clip.IsOver && time.GetElapsedTime(began).TotalSeconds > clip.Order.Seconds + 5)
        {
            End(clip);
        }
        else if (clip.IsOver && time.GetElapsedTime(clip.HeardAt) > ClipArrivesWithin)
        {
            Drop("the clip never came");
        }
    }

    private void NextClip()
    {
        // One that is stopped before it began isn't made.
        foreach (var stopped in _commands.Where(c => c is { Name: AgentCommand.Record, Stop: true } && c.Id != _clip?.Order.Id))
        {
            _done.Add(stopped.Id);
        }

        // A clip is a kept picture of the screen. So what the settings promise about screenshots, none or blurred, holds here too.
        if (_clip is not null || _front is not { } person || _rules?.Screenshots is not { } how)
        {
            return;
        }

        var next = _commands.FirstOrDefault(c =>
            c is { Name: AgentCommand.Record, Screen: >= 1 and <= MostScreens, Seconds: >= 1 and <= LongestClip } && !_done.Contains(c.Id) && !box.Has(c.Id));
        if (next is not null)
        {
            var order = new ClipOrder(next.Id, next.Screen, next.Seconds, how.Blur);
            _clip = new Clip(person.Account, order, time.GetTimestamp());
        }
    }

    private void NextShot()
    {
        if (_shot is { } old && time.GetElapsedTime(old.OrderedAt) > PictureTakes)
        {
            // What was asked for is tried again for as long as the site asks. A scheduled one waits for the next time.
            _shot = null;
        }

        if (_front is not { } person || _rules?.Screenshots is not { } how)
        {
            return;
        }

        var asked = _commands.FirstOrDefault(c =>
            c is { Name: AgentCommand.CaptureNow, Screen: >= 1 and <= MostScreens } && !_done.Contains(c.Id) && !box.Has(c.Id));
        if (asked is not null && _shot?.Reason != ShotReason.OnDemand)
        {
            _shot = new Shot(person.Account, new ShotOrder(asked.Id, asked.Screen, how.Blur), ShotReason.OnDemand, _time.Now(time), Guess, time.GetTimestamp());
            return;
        }

        // Someone who comes back in the middle of a stretch has their picture then, and not only at the next one.
        var slot = (_time.Now(time) - _later).UtcTicks / TimeSpan.FromMinutes(Math.Max(1, how.EveryMinutes)).Ticks;
        var which = $"{person.Account.Fingerprint} {how.EveryMinutes}";
        if (_shot is null && (!_lastSlot.TryGetValue(which, out var last) || last != slot))
        {
            _lastSlot[which] = slot;
            _shot = new Shot(person.Account, new ShotOrder(Guid.NewGuid(), 0, how.Blur), ShotReason.Schedule, _time.Now(time), Guess, time.GetTimestamp());
        }
    }

    private void End(Clip clip)
    {
        if (!clip.IsOver)
        {
            clip.EndedAt = clip.HeardAt = time.GetTimestamp();
        }
    }

    private void Drop(string? problem)
    {
        Problem = problem ?? Problem;
        _done.Add(_clip!.Order.Id);
        _clip.File?.Dispose();
        _clip = null;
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

    private static bool IsWebP(byte[] file, int longest) =>
        file.Length > 12 && file.Length <= longest && file.AsSpan(0, 4).SequenceEqual("RIFF"u8) && file.AsSpan(8, 4).SequenceEqual("WEBP"u8);

    private sealed class Shot(WindowsAccount account, ShotOrder order, ShotReason reason, DateTimeOffset at, TimeGuess? guess, long orderedAt)
    {
        public WindowsAccount Account => account;

        public ShotOrder Order => order;

        public ShotReason Reason => reason;

        public DateTimeOffset At { get; set; } = at;

        public TimeGuess? Guess { get; set; } = guess;

        public long OrderedAt => orderedAt;

        public HashSet<int> Screens { get; } = [];
    }

    private sealed class Clip(WindowsAccount account, ClipOrder order, long orderedAt)
    {
        public WindowsAccount Account => account;

        public ClipOrder Order { get; set; } = order;

        public long OrderedAt => orderedAt;

        public long? BeganAt { get; set; }

        /// <summary>When it was over. Its bytes may still have to come.</summary>
        public long? EndedAt { get; set; }

        public long HeardAt { get; set; }

        public bool IsOver => EndedAt is not null;

        public int Pieces { get; set; }

        public long Length => File?.Length ?? 0;

        public MediaBox.ClipFile? File { get; set; }
    }
}
