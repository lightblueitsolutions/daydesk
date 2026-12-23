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

    /// <summary>The site says a command again at each check-in, so one that wasn't heard for so long is over.</summary>
    private static readonly TimeSpan CommandHolds = TimeSpan.FromMinutes(2);
    private static readonly TimeSpan PicturesTake = TimeSpan.FromSeconds(20);
    private static readonly TimeSpan OnePictureTakes = TimeSpan.FromSeconds(8);
    private static readonly TimeSpan ClipBeginsWithin = TimeSpan.FromSeconds(30);
    private static readonly TimeSpan ClipArrivesWithin = TimeSpan.FromMinutes(2);

    /// <summary>The site takes the clip of a rule only when it began at most 2 minutes after the rule fired.</summary>
    private static readonly TimeSpan RuleClipHolds = TimeSpan.FromSeconds(100);
    private static readonly TimeSpan OtherScreensTake = TimeSpan.FromSeconds(3);
    private const int MostAsks = 50;

    private readonly TimeSpan _later = later ?? TimeSpan.FromSeconds(Random.Shared.Next(60));

    private readonly Lock _gate = new();
    private readonly Dictionary<string, long> _lastSlot = [];
    private readonly HashSet<Guid> _done = [];
    private readonly List<RuleShots> _ruleShots = [];
    private readonly List<(RuleCapture Ask, long Since)> _ruleClips = [];
    private long _cameAt = time.GetTimestamp();
    private TimeBase _time = clock.Base;
    private Asked _asked = Asked.Nothing;
    private SignedIn? _front;
    private AccountRules? _rules;
    private Shot? _shot;
    private Clip? _clip;
    private WindowsAccount? _stuck;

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
    public void Follow(Asked asked, Func<SignedIn, AccountRules?>? rulesFor = null)
    {
        lock (_gate)
        {
            _asked = asked;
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

    /// <summary>A rule fired in the account in front, or the site judged that one did.</summary>
    public void Ask(RuleCapture ask)
    {
        lock (_gate)
        {
            var minutes = Math.Max(ask.Do.Screenshots ?? 0, ask.Do.Screenshot ? 1 : 0);
            if (minutes > 0 && _ruleShots.Count < MostAsks)
            {
                _ruleShots.Add(new RuleShots(ask, minutes, time.GetTimestamp()));
            }

            if (ask.Do.Record is > 0 && _ruleClips.Count < MostAsks)
            {
                _ruleClips.Add((ask, time.GetTimestamp()));
            }
        }
    }

    /// <summary>Call it each second. Says whether there is something new to tell a helper.</summary>
    public bool Tick()
    {
        Action? putRight;
        bool isNew;
        lock (_gate)
        {
            putRight = LearnTime();
            var (shot, clip) = (_shot?.Order, _clip is { IsOver: false } running ? running.Order : null);
            GoOnWithClip();
            NextClip();
            NextRuleClip();
            NextShot();
            isNew = shot != _shot?.Order || clip != (_clip is { IsOver: false } now ? now.Order : null);
        }

        // After days without internet there can be many of them, and who is in front must not wait for that.
        if (putRight is not null)
        {
            Try(putRight);
        }

        return isNew;
    }

    public void Take(WindowsAccount account, TakenPicture picture)
    {
        lock (_gate)
        {
            if (_shot is not { } shot || shot.Account != account || shot.Order.Id != picture.Order
                || picture.Screen is < 1 or > MostScreens || (shot.Order.Screen != 0 && shot.Order.Screen != picture.Screen)
                || picture.Blurred != shot.Order.Blur
                || !WebP.IsOne(picture.Picture, MostPicture) || !WebP.IsOne(picture.Small, MostSmall)
                || !shot.Screens.Add(picture.Screen))
            {
                return;
            }

            var item = new MediaItem(
                shot.Command ?? Guid.NewGuid(), MediaKind.Screenshot, shot.At, account.Fingerprint, picture.Screen, 0,
                Blurred: picture.Blurred, Reason: shot.Reason, Guess: shot.Guess, After: shot.Rule?.Ask.After, Fire: shot.Rule?.Ask.Fire);
            Try(() => box.PutShot(item, picture.Picture, picture.Small, picture.Blurred ? null : Read(picture.Text)));
            if (shot.Command is { } command)
            {
                _done.Add(command);
                _shot = null;
            }
        }
    }

    public void PictureFailed(string problem)
    {
        lock (_gate)
        {
            Problem = $"no picture could be taken: {Plain(problem)}";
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
                Drop($"no clip could be made: {Plain(news.Problem ?? "")}");
            }
            else if (news.Began)
            {
                clip.BeganAt ??= time.GetTimestamp();
                clip.Before = Math.Clamp(news.Before, 0, clip.Order.Before);
                clip.Screen = clip.Order.Screen > 0 ? clip.Order.Screen : Math.Clamp(news.Screen, 1, MostScreens);
            }
            else if (clip.BeganAt is { } began && news.Bytes is { } bytes && news.Number == clip.Pieces && clip.Length + bytes.Length <= MostClip)
            {
                // It ended by itself, or because it was told to. Either way it isn't longer than the time that went by.
                var longest = (int)Math.Min(LongestClip, Math.Ceiling(time.GetElapsedTime(began, clip.EndedAt ?? time.GetTimestamp()).TotalSeconds) + 1) + clip.Before;
                End(clip);
                clip.Pieces++;
                clip.HeardAt = time.GetTimestamp();
                if (!Try(() =>
                {
                    clip.File ??= box.StartClip(clip.Order.Id, longest);
                    clip.File.Append(bytes);
                    if (news.IsLast)
                    {
                        var at = _time.Now(time) - time.GetElapsedTime(began) - TimeSpan.FromSeconds(clip.Before);
                        clip.File.Finish(new MediaItem(
                            clip.Order.Id, MediaKind.Clip, at, account.Fingerprint, clip.Screen, 0,
                            Blurred: clip.Order.Blur, Reason: clip.Rule is null ? ShotReason.OnDemand : ShotReason.Rule, Seconds: Math.Clamp(news.Seconds, 1, longest), Guess: Guess,
                            After: clip.Rule?.After, Fire: clip.Rule?.Fire),
                            clip.Order.Blur ? null : Read(news.Text));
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

    /// <summary>Private time began. A clip of this account that is being made isn't kept, not even its beginning.</summary>
    public void Forget(WindowsAccount account)
    {
        lock (_gate)
        {
            _ruleShots.RemoveAll(r => r.Ask.Account == account);
            _ruleClips.RemoveAll(r => r.Ask.Account == account);
            _shot = _shot?.Account == account ? null : _shot;
            if (_clip?.Account == account)
            {
                Drop(null);
            }
        }
    }

    /// <summary>
    /// True once when the helper there began no clip, or never brought it. Whatever holds it up would hold up
    /// each later one too, so it needs a new start.
    /// </summary>
    public bool IsStuck(WindowsAccount account)
    {
        lock (_gate)
        {
            var isIt = _stuck == account;
            _stuck = isIt ? null : _stuck;
            return isIt;
        }
    }

    private static string? Read(string? text) => text is null ? null : Words.OfLines(text.Split('\n'));

    private TimeGuess? Guess => _time.IsSure ? null : clock.Guess;

    private void Allow(SignedIn? person, AccountRules? rules)
    {
        var before = _rules?.Screenshots is null ? null : _front?.Account;
        (_front, _rules) = person is { IsLocked: false } && rules is { Record: true } ? (person, rules) : (null, null);
        if (_front is { } here && here.Account != before)
        {
            _cameAt = time.GetTimestamp();
        }

        if (_shot is { } shot && (shot.Account != _front?.Account || _rules?.Screenshots?.Blur != shot.Order.Blur))
        {
            _shot = null;
        }

        if (_clip is { IsOver: false } clip && (clip.Account != _front?.Account || _rules?.Screenshots?.Blur != clip.Order.Blur))
        {
            End(clip);
        }
    }

    /// <summary>Answers with what is left to do about it: the pictures that wait were noted with a guessed time.</summary>
    private Action? LearnTime()
    {
        var latest = clock.Base;
        if (latest == _time)
        {
            return null;
        }

        var by = latest.Then - (_time.Then + time.GetElapsedTime(_time.At, latest.At));
        var wasGuessed = !_time.IsSure;
        _time = latest;
        if (!wasGuessed)
        {
            return null;
        }

        if (_shot is { } shot)
        {
            (shot.At, shot.Guess) = (shot.At + by, null);
        }

        var (guess, offset, start) = (clock.Guess, clock.Offset, clock.GuessedStart + by);
        return () => box.LearnTime(guess, offset, start);
    }

    private void GoOnWithClip()
    {
        if (_clip is not { } clip)
        {
            return;
        }

        var command = _asked.Commands.FirstOrDefault(c => c.Name == AgentCommand.Record && c.Id == clip.Order.Id);
        if (!clip.IsOver && command is not null)
        {
            if (command.Stop)
            {
                End(clip);
                if (_clip is null)
                {
                    return;
                }
            }
            else if (command.Seconds is >= 1 and <= LongestClip)
            {
                clip.Order = clip.Order with { Seconds = command.Seconds };
            }
        }

        if (clip.BeganAt is null && time.GetElapsedTime(clip.OrderedAt) > ClipBeginsWithin)
        {
            _stuck = clip.Account;
            Drop("the clip never began");
        }
        else if (clip.BeganAt is { } began && !clip.IsOver && time.GetElapsedTime(began).TotalSeconds > clip.Order.Seconds + 5)
        {
            End(clip);
        }
        else if (clip.IsOver && time.GetElapsedTime(clip.HeardAt) > ClipArrivesWithin)
        {
            _stuck = clip.Account;
            Drop("the clip never came");
        }
    }

    private void NextClip()
    {
        // One that is stopped before it began isn't made.
        foreach (var stopped in _asked.Commands.Where(c => c is { Name: AgentCommand.Record, Stop: true } && c.Id != _clip?.Order.Id))
        {
            _done.Add(stopped.Id);
        }

        // A clip is a kept picture of the screen. So what the settings promise about screenshots, none or blurred, holds here too.
        if (_clip is not null || _front is not { } person || _rules?.Screenshots is not { } how || !IsMeantFor(person))
        {
            return;
        }

        var next = _asked.Commands.FirstOrDefault(c =>
            c is { Name: AgentCommand.Record, Screen: >= 1 and <= MostScreens, Seconds: >= 1 and <= LongestClip } && !_done.Contains(c.Id) && !box.Has(c.Id));
        if (next is not null)
        {
            var order = new ClipOrder(next.Id, next.Screen, next.Seconds, how.Blur);
            _clip = new Clip(person.Account, order, time.GetTimestamp());
        }
    }

    private void NextRuleClip()
    {
        _ruleClips.RemoveAll(r => time.GetElapsedTime(r.Since) > RuleClipHolds);
        if (_clip is null && _front is { } person && _rules?.Screenshots is { } how && _ruleClips.FindIndex(r => r.Ask.Account == person.Account) is >= 0 and var next)
        {
            var ask = _ruleClips[next].Ask;
            _ruleClips.RemoveAt(next);
            var order = new ClipOrder(Guid.NewGuid(), 0, Math.Min(LongestClip, ask.Do.Record!.Value * 60), how.Blur, Math.Min(ask.Before, SecondsSinceCame()));
            _clip = new Clip(person.Account, order, time.GetTimestamp(), ask);
        }
    }

    /// <summary>
    /// How long pictures of this person could be taken by now. The minute in which that began doesn't count: another
    /// person or Private time may be in it, and then the site refuses the whole clip.
    /// </summary>
    private int SecondsSinceCame()
    {
        var now = _time.Now(time);
        var came = (now - time.GetElapsedTime(_cameAt)).UtcTicks;
        const long minute = TimeSpan.TicksPerMinute;
        return (int)Math.Clamp((now.UtcTicks - ((came + minute - 1) / minute * minute)) / TimeSpan.TicksPerSecond, 0, LongestClip);
    }

    private void NextShot()
    {
        if (_shot is { } old && time.GetElapsedTime(old.OrderedAt) > (old.Command is null ? PicturesTake : OnePictureTakes))
        {
            // What was asked for is tried again for as long as the site asks. A scheduled one waits for the next time.
            GiveBack(old);
            _shot = null;
        }

        if (_front is not { } person || _rules?.Screenshots is not { } how)
        {
            return;
        }

        var slot = (_time.Now(time) - _later).UtcTicks / TimeSpan.FromMinutes(Math.Max(1, how.EveryMinutes)).Ticks;
        var which = $"{person.Account.Fingerprint} {how.EveryMinutes}";
        var asked = !IsMeantFor(person) ? null : _asked.Commands.FirstOrDefault(c =>
            c is { Name: AgentCommand.CaptureNow, Screen: >= 1 and <= MostScreens } && !_done.Contains(c.Id) && !box.Has(c.Id));
        if (asked is not null && _shot?.Command is null)
        {
            GiveWay(which);

            // Each try has an id of its own, or the helper would take it for one that it did already.
            _shot = new Shot(person.Account, new ShotOrder(Guid.NewGuid(), asked.Screen, how.Blur), asked.Id, _time.Now(time), Guess, time.GetTimestamp());
            return;
        }

        _ruleShots.RemoveAll(r => time.GetElapsedTime(r.Since).TotalMinutes >= r.Minutes);
        if (_shot is null or { Rule: null, Command: null, Screens.Count: 0 } || (_shot.Command is null && _shot.Screens.Count > 0 && time.GetElapsedTime(_shot.OrderedAt) >= OtherScreensTake))
        {
            if (_ruleShots.Find(r => r.Ask.Account == person.Account && (int)time.GetElapsedTime(r.Since).TotalMinutes > r.Last) is { } rule)
            {
                GiveWay(which);
                rule.Last = (int)time.GetElapsedTime(rule.Since).TotalMinutes;
                _shot = new Shot(person.Account, new ShotOrder(Guid.NewGuid(), 0, how.Blur), null, _time.Now(time), Guess, time.GetTimestamp(), rule);
                return;
            }
        }

        // Someone who comes back in the middle of a stretch has their picture then, and not only at the next one.
        if (_shot is null && (!_lastSlot.TryGetValue(which, out var last) || last != slot))
        {
            _lastSlot[which] = slot;
            _shot = new Shot(person.Account, new ShotOrder(Guid.NewGuid(), 0, how.Blur), null, _time.Now(time), Guess, time.GetTimestamp());
        }
    }

    /// <summary>Another picture is more urgent. One that didn't come yet has its turn afterwards.</summary>
    private void GiveWay(string which)
    {
        if (_shot is { Rule: null, Screens.Count: 0 })
        {
            _lastSlot.Remove(which);
        }
        else if (_shot is { } shot)
        {
            GiveBack(shot);
        }
    }

    private static void GiveBack(Shot shot)
    {
        if (shot is { Rule: { } rule, Screens.Count: 0 })
        {
            rule.Last--;
        }
    }

    private bool IsMeantFor(SignedIn person) => _asked.Of == person.Account && time.GetElapsedTime(_asked.At) < CommandHolds;

    /// <summary>One that didn't begin yet isn't made at all.</summary>
    private void End(Clip clip)
    {
        if (clip.BeganAt is null)
        {
            Drop(null);
        }
        else if (!clip.IsOver)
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

    /// <summary>A helper wrote it, so only a short line of plain letters goes into the log.</summary>
    private static string Plain(string text) => new([.. text.Where(c => c is >= ' ' and <= '~').Take(120)]);

    private sealed class Shot(WindowsAccount account, ShotOrder order, Guid? command, DateTimeOffset at, TimeGuess? guess, long orderedAt, RuleShots? rule = null)
    {
        public WindowsAccount Account => account;

        public ShotOrder Order => order;

        /// <summary>Of the site, or null when it is a scheduled one.</summary>
        public Guid? Command => command;

        public RuleShots? Rule => rule;

        public ShotReason Reason => rule is not null ? ShotReason.Rule : command is null ? ShotReason.Schedule : ShotReason.OnDemand;

        public DateTimeOffset At { get; set; } = at;

        public TimeGuess? Guess { get; set; } = guess;

        public long OrderedAt => orderedAt;

        public HashSet<int> Screens { get; } = [];
    }

    /// <summary>One picture each minute, for so many minutes.</summary>
    private sealed class RuleShots(RuleCapture ask, int minutes, long since)
    {
        public RuleCapture Ask => ask;

        public int Minutes => minutes;

        public long Since => since;

        /// <summary>The last minute that had its picture.</summary>
        public int Last { get; set; } = -1;
    }

    private sealed class Clip(WindowsAccount account, ClipOrder order, long orderedAt, RuleCapture? rule = null)
    {
        public RuleCapture? Rule => rule;

        /// <summary>The one that the helper took, when it was to be the one with the window in front.</summary>
        public int Screen { get; set; } = order.Screen;

        /// <summary>How many seconds of it are from before it began.</summary>
        public int Before { get; set; }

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
