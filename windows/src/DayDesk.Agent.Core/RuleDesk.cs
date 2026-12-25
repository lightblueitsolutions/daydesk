namespace DayDesk.Agent.Core;

/// <summary>
/// Watches for what the rules of the account in front name, says when one fires, and what is blocked. It works without
/// internet too. In Private time nothing fires and nothing is counted, but what is blocked stays blocked.
/// </summary>
/// <param name="zoneOf">Windows' own time zone for a name such as Asia/Kolkata, or null when it isn't known.</param>
public sealed class RuleDesk(TimeProvider time, ServerClock clock, Outbox outbox, Func<string, TimeZoneInfo?> zoneOf, ProfileDesk? profiles = null)
{
    private const int LongestWhat = 60;
    private const int LongestName = 120;
    private const int LongestNote = 200;

    /// <summary>The site takes 300 in an hour from one PC.</summary>
    private const int MostAnHour = 250;
    private const int MostWarnings = 100;

    /// <summary>A clip about words shows how they came there.</summary>
    private const int SecondsBeforeWords = 30;

    /// <summary>A shorter pause doesn't break a visit, and words that weren't read for a moment aren't gone.</summary>
    private static readonly TimeSpan VisitGap = TimeSpan.FromSeconds(30);
    private static readonly TimeSpan WordsGap = TimeSpan.FromSeconds(60);
    private static readonly TimeSpan LongestGap = TimeSpan.FromSeconds(5);
    private static readonly TimeSpan OneTry = TimeSpan.FromMinutes(1);

    /// <summary>An app has 60 seconds to close. A helper that says nothing for longer didn't block it.</summary>
    private static readonly TimeSpan BlockTakes = TimeSpan.FromSeconds(70);
    private static readonly TimeSpan CommandHolds = TimeSpan.FromMinutes(2);

    /// <summary>A warning and a lock are for now. A helper that starts later doesn't do them any more.</summary>
    private static readonly TimeSpan OrderHolds = TimeSpan.FromSeconds(30);

    /// <summary>"Until midnight" is never further away. What was noted by a wrong clock may say so.</summary>
    private static readonly TimeSpan LongestBlock = TimeSpan.FromHours(25);
    private static readonly TimeSpan CleanEvery = TimeSpan.FromMinutes(10);
    private static readonly TimeSpan ForgetNameAfter = TimeSpan.FromDays(1);

    private readonly Lock _gate = new();
    private readonly RuleMemory _memory = ReadMemory(outbox);
    private readonly Dictionary<(Guid Rule, string? Account, ProfileName? Name), State> _states = [];
    private readonly List<Pending> _pending = [];
    private readonly Queue<long> _firedAt = [];
    private readonly Queue<(WindowsAccount Account, Guid Fire, ProfileName? Asks)> _warned = [];
    private readonly HashSet<Guid> _done = [];
    private readonly Dictionary<string, TimeZoneInfo> _zones = [];
    private readonly List<(string Name, ActivityPart Part)> _notWritten = [];

    /// <summary>What was remembered of a rule while the time was a guess.</summary>
    private readonly List<(PcRule Rule, string Key, DateTimeOffset At)> _guessed = [];
    private Asked _asked = Asked.Nothing;
    private SignedIn? _front;
    private AccountRules? _rules;
    private bool _isPrivate;
    private FrontWindow? _window;
    private ProfileName? _named;
    private long _inputAt = time.GetTimestamp();
    private long? _tickAt;
    private long? _sampleAt;
    private long? _cleanedAt;
    private bool _hasLearned = clock.Base.IsSure;
    private RuleOrders? _orders;
    private RuleOrders? _seenByTick;
    private long _orderedAt;

    /// <summary>Called when a rule wants pictures or a clip.</summary>
    public Action<RuleCapture>? Capture { get; set; }

    /// <summary>Called when there is something new for the site.</summary>
    public Action? Said { get; set; }

    public string? Problem { get; private set; }

    public string? ProfileProblem => profiles?.Problem;

    /// <summary>Who is in front, with the rules of that account. With nobody signed in, those of the other accounts.</summary>
    public void SetFront(SignedIn? person, AccountRules? rules, bool isPrivate)
    {
        lock (_gate)
        {
            if (person?.Account != _front?.Account || isPrivate != _isPrivate)
            {
                // Nobody's visit or pause goes on in another account, or over Private time.
                foreach (var state in _states.Values)
                {
                    (state.Since, state.SeenAt, state.HasFired) = (null, null, false);
                }

                _inputAt = time.GetTimestamp();
                (_window, _named) = (null, null);
                (_orders, _isPrivate) = (null, isPrivate);
                if (isPrivate)
                {
                    // It fired before Private time, and what is blocked stays closed in it. How that goes, nobody hears any more.
                    _pending.ToList().ForEach(p => Finish(p, BlockResult.Done));
                }
            }

            (_front, _rules) = (person, rules);
            var goesByProfile = Rules.Any(r => r.Type == PcRule.Profile);
            profiles?.SetFront(person?.Account, mayAsk: goesByProfile && !isPrivate, isOver: rules?.Record == true && !goesByProfile);
            _orders = Orders();
        }
    }

    public void Follow(Asked asked)
    {
        lock (_gate)
        {
            _asked = asked;
            profiles?.Follow(asked);
        }
    }

    public RuleOrders? OrdersFor(WindowsAccount account)
    {
        lock (_gate)
        {
            return _front?.Account == account ? _orders : null;
        }
    }

    /// <summary>Whether this part will be written, once it is known how the block went.</summary>
    public bool IsPending(string part)
    {
        lock (_gate)
        {
            return _pending.Exists(p => p.Part == part) || _notWritten.Exists(n => n.Name == part);
        }
    }

    /// <summary>What the helper sees in about each second.</summary>
    public void Seen(WindowsAccount account, Sample sample)
    {
        lock (_gate)
        {
            if (!MayFire(account))
            {
                return;
            }

            if (_sampleAt is { } last && time.GetElapsedTime(last) >= VisitGap)
            {
                Pause();
            }

            _sampleAt = time.GetTimestamp();
            (_window, _named) = (sample.Window, sample.Named);
            if (sample is { IsNewVisit: true, Named: { } named })
            {
                foreach (var state in _states.Where(s => s.Key.Name == named && s.Key.Account == account.Fingerprint).Select(s => s.Value))
                {
                    state.HasFired = false;
                }
            }

            var hasInput = sample.Keys > 0 || sample.Clicks > 0 || sample.Mouse;
            if (hasInput)
            {
                _inputAt = time.GetTimestamp();
            }

            foreach (var rule in Rules)
            {
                if (rule.Type == PcRule.Web)
                {
                    Visit(rule);
                }
                else if (rule.Type == PcRule.Profile)
                {
                    VisitName(rule);
                }
                else if (hasInput && rule.Type == PcRule.Idle)
                {
                    StateOf(rule).HasFired = false;
                }
                else if (hasInput && rule.Type == PcRule.Hours && Holds(rule) && BeganOf(rule) is { } began
                    && !(_memory.LastHours.TryGetValue(KeyOf(rule), out var before) && before == began))
                {
                    _memory.LastHours[KeyOf(rule)] = began;
                    NoteGuess(rule, KeyOf(rule));
                    Remember();
                    Fire(rule);
                }
            }
        }
    }

    /// <summary>Whoever calls it has checked that what the whole PC does may be noted for this person.</summary>
    public void Used(WindowsAccount account, UsbKind kind, string? what)
    {
        lock (_gate)
        {
            foreach (var rule in Rules.Where(r => r.Type == PcRule.Usb && r.Kinds?.Contains(kind) == true && MayFire(account) && Holds(r)))
            {
                Fire(rule, Words.Clean(what, LongestWhat));
            }
        }
    }

    /// <summary>Whoever calls it has checked that this account's clipboard is noted.</summary>
    public void Copied(WindowsAccount account, string? text)
    {
        lock (_gate)
        {
            foreach (var rule in Rules.Where(r => r is { Type: PcRule.Clip, Words.Length: > 0 } && MayFire(account) && Holds(r)))
            {
                if (text?.Contains(rule.Words!, StringComparison.OrdinalIgnoreCase) == true)
                {
                    Fire(rule);
                }
            }
        }
    }

    /// <summary>Whoever calls it has checked that this PC notes that.</summary>
    public void SignInFailed()
    {
        lock (_gate)
        {
            foreach (var rule in Rules.Where(r => r is { Type: PcRule.SignIn, Tries: > 0, Minutes: > 0 } && !_isPrivate && Holds(r)))
            {
                var tries = StateOf(rule).Tries;
                tries.RemoveAll(t => time.GetElapsedTime(t) >= TimeSpan.FromMinutes(rule.Minutes!.Value));
                tries.Add(time.GetTimestamp());
                if (tries.Count >= rule.Tries)
                {
                    tries.Clear();
                    Fire(rule);
                }
            }
        }
    }

    public void Take(WindowsAccount account, WordNews news)
    {
        lock (_gate)
        {
            if (!MayFire(account) || Rules.FirstOrDefault(r => r.Id == news.Rule && r.Type == PcRule.Word) is not { } rule || !Holds(rule))
            {
                return;
            }

            var state = StateOf(rule);
            if (!news.IsThere)
            {
                return;
            }

            var wasGone = state.SeenAt is not { } last || time.GetElapsedTime(last) >= WordsGap;
            state.SeenAt = time.GetTimestamp();
            if (wasGone)
            {
                Fire(rule);
            }
        }
    }

    public void Take(WindowsAccount account, BlockNews news)
    {
        lock (_gate)
        {
            if (!MayFire(account) || Rules.FirstOrDefault(r => r.Id == news.Rule && r is { Type: PcRule.Web or PcRule.Profile, Do.Block: true }) is not { } rule
                || Words.Clean(news.What, rule.Type == PcRule.Profile && news.Result != BlockResult.Unseen ? LongestName : LongestWhat) is not { } what)
            {
                return;
            }

            if (news.Result == BlockResult.Unseen)
            {
                if (string.IsNullOrEmpty(rule.App))
                {
                    Fire(rule, what, BlockResult.Unseen);
                }

                return;
            }

            var name = rule.Type == PcRule.Profile ? new ProfileName(what, news.IsSite) : null;
            if (_pending.Find(p => p.Fire.Rule == rule.Id && p.Name == name) is { } first)
            {
                Finish(first, news.Result);
                return;
            }

            // Each try once a minute. That it is open after all is news of its own.
            var state = StateOf(rule, name);
            if (state.TriedAt is { } last && time.GetElapsedTime(last) < OneTry && (news.Result != BlockResult.Failed || state.Tried == BlockResult.Failed))
            {
                if (news.Result == BlockResult.Done && state.Fire is { } fired)
                {
                    Ask(rule, fired, name, news.Result, ++state.Again);
                }

                return;
            }

            (state.TriedAt, state.Tried) = (time.GetTimestamp(), news.Result);
            (state.Again, state.Fire) = (0, null);
            Fire(rule, what, news.Result == BlockResult.Done && rule.Minutes > 0 ? BlockResult.Again : news.Result, name: name);
        }
    }

    public void Answer(WindowsAccount account, WarnAnswer answer)
    {
        lock (_gate)
        {
            // One firing can bring a warning and the window about the profile.
            if (_warned.Where(w => w.Account == account && w.Fire == answer.Fire && w.Asks is not null == answer.Ask).ToList() is not [var shown, ..])
            {
                return;
            }

            var others = _warned.Where(w => w != shown).ToList();
            _warned.Clear();
            others.ForEach(_warned.Enqueue);
            // It waits for the right time together with its firing: the site takes it only after that one.
            Write(Outbox.NewName(Now()), new RuleNews(Answers: [new RuleAnswer(
                Guid.NewGuid(), account.Fingerprint, answer.Fire, Words.Clean(answer.Note, LongestNote), answer.Ask ? true : null, IsSite(shown.Asks))], AnsweredAt: Now()));
        }
    }

    /// <summary>Call it each second. True when a helper has something new to do.</summary>
    public bool Tick()
    {
        lock (_gate)
        {
            LearnTime();
            var passed = _tickAt is { } before ? time.GetElapsedTime(before) : TimeSpan.Zero;
            _tickAt = time.GetTimestamp();
            if (passed > LongestGap)
            {
                // The PC slept. That was neither a visit nor a pause.
                _inputAt = time.GetTimestamp();
                Pause();
            }

            foreach (var rule in Rules.Where(r => r is { Type: PcRule.Idle, Minutes: > 0 } && !_isPrivate && _front is not null))
            {
                if (!StateOf(rule).HasFired && time.GetElapsedTime(_inputAt) >= TimeSpan.FromMinutes(rule.Minutes!.Value) && Holds(rule))
                {
                    StateOf(rule).HasFired = true;
                    Fire(rule);
                }
            }

            foreach (var late in _pending.Where(p => time.GetElapsedTime(p.Since) > BlockTakes).ToList())
            {
                // The helper only judges what is in front. Who went elsewhere meanwhile finds it closed when they come back.
                Finish(late, IsInFront(late) ? BlockResult.Failed : BlockResult.Done);
            }

            if (clock.Base.IsSure && !(_cleanedAt is { } cleaned && time.GetElapsedTime(cleaned) < CleanEvery))
            {
                _cleanedAt = time.GetTimestamp();
                Try(() => outbox.Clean(Now()));
                foreach (var old in _states.Where(s => s.Key.Name is not null && IsLongAgo(s.Value.SeenAt) && IsLongAgo(s.Value.TriedAt)).Select(s => s.Key).ToList())
                {
                    _states.Remove(old);
                }

                foreach (var wrong in _memory.BlockedUntil.Where(b => b.Value - Now() > LongestBlock).Select(b => b.Key).ToList())
                {
                    _memory.BlockedUntil.Remove(wrong);
                }
            }

            DoWhatTheSiteJudged();
            foreach (var waiting in _notWritten.ToList())
            {
                if (Try(() => outbox.Write(waiting.Name, waiting.Part, isFinished: true)))
                {
                    _notWritten.Remove(waiting);
                }
            }

            if (_orders is { } now && (now.Warn is not null || now.Lock is not null || now.Ask is not null) && time.GetElapsedTime(_orderedAt) >= OrderHolds)
            {
                _orders = now with { Warn = null, Lock = null, Ask = null };
            }

            _orders = Orders();
            var isNew = !ReferenceEquals(_seenByTick, _orders);
            _seenByTick = _orders;
            return isNew;
        }
    }

    private IReadOnlyList<PcRule> Rules => _rules is { Record: true, Rules: { } rules } ? rules : [];

    private bool MayFire(WindowsAccount account) => !_isPrivate && _front?.Account == account;

    private DateTimeOffset Now() => clock.Base.Now(time);

    private bool IsLongAgo(long? at) => at is not { } then || time.GetElapsedTime(then) >= ForgetNameAfter;

    private State StateOf(PcRule rule, ProfileName? name = null)
    {
        var key = (rule.Id, _front?.Account.Fingerprint, name);
        return _states.TryGetValue(key, out var state) ? state : _states[key] = new State();
    }

    /// <summary>
    /// Nothing was seen for a while, for example because the screen was locked. That was no visit, but nobody went
    /// elsewhere either: what is there again fires no second time.
    /// </summary>
    private void Pause()
    {
        foreach (var state in _states.Values)
        {
            (state.Since, state.SeenAt) = (null, state.SeenAt is null ? null : time.GetTimestamp());
        }
    }

    private bool IsInFront(Pending one) => _sampleAt is { } last && time.GetElapsedTime(last) < LongestGap && (one.Name is { } name
        ? _named == name : Rules.FirstOrDefault(r => r.Id == one.Fire.Rule)?.Target.Find(_window?.App, _window?.Address) is not null);

    private void Visit(PcRule rule)
    {
        var what = Holds(rule) && !IsBlocked(rule) ? rule.Target.Find(_window?.App, _window?.Address) : null;
        var state = StateOf(rule);
        if (state.SeenAt is { } last && time.GetElapsedTime(last) >= VisitGap)
        {
            (state.Since, state.SeenAt, state.HasFired) = (null, null, false);
        }

        if (what is null)
        {
            return;
        }

        state.SeenAt = time.GetTimestamp();
        state.Since ??= state.SeenAt;
        if (state.HasFired || time.GetElapsedTime(state.Since.Value) < TimeSpan.FromMinutes(rule.Minutes ?? 0))
        {
            return;
        }

        state.HasFired = true;
        if (rule.Do.Block)
        {
            // From now on it is closed. How that goes, the helper says in a moment.
            _memory.BlockedUntil[BlockKeyOf(rule)] = MidnightAfter(rule, Now());
            NoteGuess(rule, BlockKeyOf(rule));
            Remember();
            (state.TriedAt, state.Tried) = (time.GetTimestamp(), null);
        }

        Fire(rule, what, waits: rule.Do.Block);
    }

    /// <summary>The app or the site in front, for a rule that goes by a profile. Each name counts by itself.</summary>
    private void VisitName(PcRule rule)
    {
        if (_named is not { } name || !Holds(rule))
        {
            return;
        }

        profiles?.Seen(name);
        if (profiles?.Of(rule.Id, name) is not { } answer)
        {
            return;
        }

        var closes = rule.Do.Block && answer.Answer == ProfileAnswer.Block;
        if (closes && IsDue(rule, name))
        {
            return;
        }

        var state = StateOf(rule, name);
        if (state.SeenAt is { } last && time.GetElapsedTime(last) >= VisitGap)
        {
            (state.Since, state.HasFired) = (null, false);
        }

        state.SeenAt = time.GetTimestamp();
        state.Since ??= state.SeenAt;
        if (state.HasFired || (!IsDue(rule, name) && time.GetElapsedTime(state.Since.Value) < TimeSpan.FromMinutes(rule.Minutes ?? 0)))
        {
            return;
        }

        state.HasFired = true;
        if (!IsDue(rule, name))
        {
            _memory.BlockedUntil[BlockKeyOf(rule, name)] = MidnightAfter(rule, Now());
            NoteGuess(rule, BlockKeyOf(rule, name));
            Remember();
        }

        if (closes)
        {
            (state.TriedAt, state.Tried) = (time.GetTimestamp(), null);
        }

        Fire(rule, name.Name, closes ? null : BlockResult.Ask, waits: closes, name: name);
    }

    private void Remember()
    {
        foreach (var over in _memory.BlockedUntil.Where(b => b.Value <= Now()).Select(b => b.Key).ToList())
        {
            _memory.BlockedUntil.Remove(over);
        }

        var longAgo = DateOnly.FromDateTime(Now().UtcDateTime).AddDays(-3);
        foreach (var over in _memory.LastHours.Where(h => h.Value < longAgo).Select(h => h.Key).ToList())
        {
            _memory.LastHours.Remove(over);
        }

        Try(() => outbox.KeepRules(_memory));
    }

    /// <summary>Whether it is closed now. With minutes only after they were used up, until midnight.</summary>
    private bool IsBlocked(PcRule rule) =>
        rule.Do.Block && (rule.Minutes is null or 0 || (_memory.BlockedUntil.TryGetValue(BlockKeyOf(rule), out var until) && Now() < until));

    /// <summary>Whether the minutes of a rule by a profile are used up for this name, until midnight. Without minutes they always are.</summary>
    private bool IsDue(PcRule rule, ProfileName name) =>
        rule.Minutes is null or 0 || (_memory.BlockedUntil.TryGetValue(BlockKeyOf(rule, name), out var until) && Now() < until);

    private string KeyOf(PcRule rule) => $"{rule.Id} {_front?.Account.Fingerprint}";

    /// <summary>With what was used up: when that changes, it begins anew.</summary>
    private string BlockKeyOf(PcRule rule) => $"{KeyOf(rule)} {rule.Minutes} {rule.App}{string.Join(' ', rule.Sites ?? [])}";

    private string BlockKeyOf(PcRule rule, ProfileName name) => $"{KeyOf(rule)} {rule.Minutes} {(name.IsSite ? "site" : "app")} {name.Name.ToLowerInvariant()}";

    private DateTimeOffset MidnightAfter(PcRule rule, DateTimeOffset at)
    {
        var here = Here(rule, at);
        return at + (here.Date.AddDays(1) - here);
    }

    private void NoteGuess(PcRule rule, string key)
    {
        if (!clock.Base.IsSure)
        {
            _guessed.Add((rule, key, Now()));
        }
    }

    private DateTime Here(PcRule rule, DateTimeOffset? at = null)
    {
        var zone = rule.Zone is not { } name ? time.LocalTimeZone
            : _zones.TryGetValue(name, out var known) ? known : _zones[name] = zoneOf(name) ?? time.LocalTimeZone;
        return TimeZoneInfo.ConvertTime(at ?? Now(), zone).DateTime;
    }

    /// <param name="window">False: what has to be in front is looked at by the helper itself.</param>
    private bool Holds(PcRule rule, bool window = true) =>
        !(rule.Until <= Now()) && (!rule.NoTimer || (_asked.TimerRunning == false && _asked.Of == _front?.Account))
        && (!window || rule.WhenApp is null || rule.WhenApp.Find(_window?.App, _window?.Address) is not null)
        && ((rule.During, rule.Outside, rule.Days) is (null, null, null) || HoldsAt(rule, Here(rule)));

    private static bool HoldsAt(PcRule rule, DateTime here) =>
        rule.During?.Any(h => h.Hold(here)) != false && rule.Outside?.Any(h => h.Hold(here)) != true && rule.Days?.Contains(RuleTime.DayOf(here)) != false;

    /// <summary>On which day the hours of the rule began in which it is now, or null outside them.</summary>
    private DateOnly? BeganOf(PcRule rule, DateTimeOffset? at = null)
    {
        var here = Here(rule, at);
        var (from, to) = (RuleTime.Of(rule.From), RuleTime.Of(rule.To));
        return here.TimeOfDay >= from && (from >= to || here.TimeOfDay < to) ? DateOnly.FromDateTime(here)
            : from >= to && here.TimeOfDay < to ? DateOnly.FromDateTime(here).AddDays(-1) : null;
    }

    private void Fire(PcRule rule, string? what = null, BlockResult? block = null, bool waits = false, ProfileName? name = null)
    {
        while (_firedAt.TryPeek(out var first) && time.GetElapsedTime(first) > TimeSpan.FromHours(1))
        {
            _firedAt.Dequeue();
        }

        if (_firedAt.Count >= MostAnHour)
        {
            return;
        }

        _firedAt.Enqueue(time.GetTimestamp());
        var fire = new RuleFire(Guid.NewGuid(), rule.Id, _front?.Account.Fingerprint, Now(), what, block, block == BlockResult.Unseen ? null : IsSite(name));
        var part = Outbox.NewName(fire.At);
        if (waits)
        {
            _pending.Add(new Pending(fire, part, Guess(), time.GetTimestamp(), name));
        }
        else
        {
            Write(part, new RuleNews(Fires: [fire]));
        }

        if (_front is { } person && block != BlockResult.Unseen)
        {
            Do(person.Account, fire.Id, rule.Do, what, part, rule.Type == PcRule.Word ? SecondsBeforeWords : 0);
        }

        if (block is not null)
        {
            Ask(rule, fire.Id, name, block.Value);
        }
    }

    private static bool? IsSite(ProfileName? name) => name?.IsSite == true ? true : null;

    /// <summary>The window "Not on your profile", once it is known how it went.</summary>
    private void Ask(PcRule rule, Guid fire, ProfileName? name, BlockResult result, int again = 0)
    {
        if (name is null || _front is not { } person || _isPrivate || !rule.Do.Ask || result == BlockResult.Unseen)
        {
            return;
        }

        StateOf(rule, name).Fire = fire;
        if (!_warned.Contains((person.Account, fire, name)))
        {
            NoteShown(person.Account, fire, name);
        }

        _orderedAt = time.GetTimestamp();
        // Only a shared device has this window in Background mode.
        _orders = (_orders ?? new RuleOrders()) with
        {
            Ask = new AskOrder(fire, name, result is BlockResult.Done or BlockResult.Again, IsShared: _rules?.Mode != AccountMode.Interactive, again),
        };
    }

    private void NoteShown(WindowsAccount account, Guid fire, ProfileName? asks)
    {
        _warned.Enqueue((account, fire, asks));
        while (_warned.Count > MostWarnings)
        {
            _warned.Dequeue();
        }
    }

    private void Do(WindowsAccount account, Guid fire, RuleDo what, string? name, string? part, int before = 0)
    {
        if (!_isPrivate && (what.Screenshot || what.Screenshots > 0 || what.Record > 0))
        {
            Capture?.Invoke(new RuleCapture(account, fire, what, part, before));
        }

        var warn = what.Warn && _rules?.Mode == AccountMode.Interactive;
        if (warn)
        {
            NoteShown(account, fire, asks: null);
        }

        if (warn || what.Lock)
        {
            var now = _orders ?? new RuleOrders();
            _orderedAt = time.GetTimestamp();
            _orders = now with { Warn = warn ? new WarnOrder(fire, name) : now.Warn, Lock = what.Lock ? fire : now.Lock };
        }
    }

    private void Finish(Pending pending, BlockResult result)
    {
        _pending.Remove(pending);
        Write(pending.Part, new RuleNews(Fires: [pending.Fire with { Block = result }]), pending.Guess);
        if (_front?.Account.Fingerprint == pending.Fire.Account && Rules.FirstOrDefault(r => r.Id == pending.Fire.Rule) is { } rule)
        {
            StateOf(rule, pending.Name).Tried = result;
            Ask(rule, pending.Fire.Id, pending.Name, result);
        }
    }

    private void DoWhatTheSiteJudged()
    {
        if (_front is not { } person || _asked.Of != person.Account || time.GetElapsedTime(_asked.At) >= CommandHolds)
        {
            return;
        }

        foreach (var command in _asked.Commands.Where(c => c is { Name: AgentCommand.Rule, Do: not null } && _done.Add(c.Id)))
        {
            Do(person.Account, command.Id, command.Do!, null, null);
        }
    }

    /// <summary>What the helper of the person in front has to do. The same object as before when nothing changed.</summary>
    private RuleOrders? Orders()
    {
        if (_front is null)
        {
            return null;
        }

        var blocks = new List<BlockOrder>();
        foreach (var rule in Rules.Where(r => r is { Type: PcRule.Web or PcRule.Profile, Do.Block: true } && Holds(r, window: false)))
        {
            if (rule.Type == PcRule.Profile)
            {
                var names = (profiles?.Blocked(rule.Id) ?? []).Where(n => IsDue(rule, n)).ToList();
                var isFirst = !blocks.Exists(b => b.TellsUnseen);
                if (names.Count > 0 || isFirst)
                {
                    blocks.Add(new BlockOrder(
                        rule.Id, new RuleTarget(Names: names), rule.WhenApp, _rules!.Mode == AccountMode.Interactive, isFirst, IsOpenYet: names.Count == 0, HasOwnWindow: rule.Do.Ask));
                }

                continue;
            }

            // In a browser that hides its site the minutes of a rule never pass, so that is told before it is blocked too.
            var tells = string.IsNullOrEmpty(rule.App) && !blocks.Exists(b => b.TellsUnseen);
            if (IsBlocked(rule) || tells)
            {
                blocks.Add(new BlockOrder(rule.Id, rule.Target, rule.WhenApp, _rules!.Mode == AccountMode.Interactive, tells, IsOpenYet: !IsBlocked(rule)));
            }
        }

        var words = _isPrivate ? [] : Rules
            .Where(r => r is { Type: PcRule.Word, Words.Length: > 0 } && Holds(r) && (r.In is null || r.In.Any(i => i.Find(_window?.App, _window?.Address) is not null)))
            .Select(r => new WordOrder(r.Id, r.Words!, r.In, HoldsPictures: r.Do.Record > 0)).ToList();
        if (blocks.Count + words.Count == 0 && _orders is null or { Warn: null, Lock: null, Ask: null })
        {
            return null;
        }

        if (_orders is { } now && (now.Blocks ?? []).SequenceEqual(blocks) && (now.Words ?? []).SequenceEqual(words))
        {
            return now;
        }

        return new RuleOrders(blocks.Count > 0 ? blocks : null, words.Count > 0 ? words : null, _orders?.Warn, _orders?.Lock, Ask: _orders?.Ask);
    }

    private TimeGuess? Guess() => clock.Base.IsSure ? null : clock.Guess;

    /// <summary>What was written with a guessed time is put right once the first check-in says what time it is.</summary>
    private void LearnTime()
    {
        if (_hasLearned || !clock.Base.IsSure)
        {
            return;
        }

        _hasLearned = true;
        var by = clock.Guess.ClockOffset - clock.Offset;
        for (var i = 0; i < _notWritten.Count; i++)
        {
            _notWritten[i] = _notWritten[i].Part.Guess is null ? _notWritten[i] : (_notWritten[i].Name, _notWritten[i].Part.Moved(by));
        }

        for (var i = 0; i < _pending.Count; i++)
        {
            _pending[i] = _pending[i].Guess is null ? _pending[i]
                : new Pending(_pending[i].Fire with { At = _pending[i].Fire.At + by }, _pending[i].Part, null, _pending[i].Since, _pending[i].Name);
        }

        Try(() => outbox.LearnTime(clock.Guess, clock.Offset, clock.GuessedStart + by));
        foreach (var (rule, key, at) in _guessed)
        {
            if (rule.Type is PcRule.Web or PcRule.Profile)
            {
                _memory.BlockedUntil[key] = MidnightAfter(rule, at + by);
            }
            else if (BeganOf(rule, at + by) is { } began)
            {
                _memory.LastHours[key] = began;
            }
        }

        if (_guessed.Count > 0)
        {
            _guessed.Clear();
            Remember();
        }
    }

    private void Write(string name, RuleNews news) => Write(name, news, Guess());

    private void Write(string name, RuleNews news, TimeGuess? guess)
    {
        var part = new ActivityPart([], [], guess, Said: news);
        if (!Try(() => outbox.Write(name, part, isFinished: true)) && _notWritten.Count < MostAnHour)
        {
            _notWritten.Add((name, part));
        }

        Said?.Invoke();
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

    private static RuleMemory ReadMemory(Outbox outbox)
    {
        try
        {
            return outbox.ReadRules() ?? new RuleMemory();
        }
        catch (Exception problem) when (problem is IOException or UnauthorizedAccessException)
        {
            return new RuleMemory();
        }
    }

    /// <summary>What is known of one rule in one account.</summary>
    private sealed class State
    {
        public long? Since { get; set; }

        public long? SeenAt { get; set; }

        public bool HasFired { get; set; }

        public long? TriedAt { get; set; }

        /// <summary>What was said of it last.</summary>
        public BlockResult? Tried { get; set; }

        /// <summary>The last firing that had the window about the profile, and how often it closed again since.</summary>
        public Guid? Fire { get; set; }

        public int Again { get; set; }

        public List<long> Tries { get; } = [];
    }

    /// <summary>A rule that fired, and whose block still goes on.</summary>
    private sealed class Pending(RuleFire fire, string part, TimeGuess? guess, long since, ProfileName? name)
    {
        public RuleFire Fire => fire;

        public string Part => part;

        public TimeGuess? Guess => guess;

        public long Since => since;

        /// <summary>For a rule by a profile: which of its names it was.</summary>
        public ProfileName? Name => name;
    }
}
