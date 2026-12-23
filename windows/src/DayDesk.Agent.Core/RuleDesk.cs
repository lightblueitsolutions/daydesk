namespace DayDesk.Agent.Core;

/// <summary>
/// Watches for what the rules of the account in front name, says when one fires, and what is blocked. It works without
/// internet too. In Private time nothing fires and nothing is counted, but what is blocked stays blocked.
/// </summary>
/// <param name="zoneOf">Windows' own time zone for a name such as Asia/Kolkata, or null when it isn't known.</param>
public sealed class RuleDesk(TimeProvider time, ServerClock clock, Outbox outbox, Func<string, TimeZoneInfo?> zoneOf)
{
    private const int LongestWhat = 60;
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

    private readonly Lock _gate = new();
    private readonly RuleMemory _memory = ReadMemory(outbox);
    private readonly Dictionary<(Guid Rule, string? Account), State> _states = [];
    private readonly List<Pending> _pending = [];
    private readonly Queue<long> _firedAt = [];
    private readonly Queue<(WindowsAccount Account, Guid Fire)> _warned = [];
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
                _window = null;
                (_orders, _isPrivate) = (null, isPrivate);
                if (isPrivate)
                {
                    // It fired before Private time, and what is blocked stays closed in it. How that goes, nobody hears any more.
                    _pending.ToList().ForEach(p => Finish(p, BlockResult.Done));
                }
            }

            (_front, _rules) = (person, rules);
            _orders = Orders();
        }
    }

    public void Follow(Asked asked)
    {
        lock (_gate)
        {
            _asked = asked;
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
            _window = sample.Window;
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
            if (!MayFire(account) || Rules.FirstOrDefault(r => r.Id == news.Rule && r is { Type: PcRule.Web, Do.Block: true }) is not { } rule
                || Words.Clean(news.What, LongestWhat) is not { } what)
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

            if (_pending.Find(p => p.Fire.Rule == rule.Id) is { } first)
            {
                Finish(first, news.Result);
                return;
            }

            // Each try once a minute. That it is open after all is news of its own.
            var state = StateOf(rule);
            if (state.TriedAt is { } last && time.GetElapsedTime(last) < OneTry && (news.Result != BlockResult.Failed || state.Tried == BlockResult.Failed))
            {
                return;
            }

            (state.TriedAt, state.Tried) = (time.GetTimestamp(), news.Result);
            Fire(rule, what, news.Result == BlockResult.Done && rule.Minutes > 0 ? BlockResult.Again : news.Result);
        }
    }

    public void Answer(WindowsAccount account, WarnAnswer answer)
    {
        lock (_gate)
        {
            if (!_warned.Contains((account, answer.Fire)))
            {
                return;
            }

            var others = _warned.Where(w => w != (account, answer.Fire)).ToList();
            _warned.Clear();
            others.ForEach(_warned.Enqueue);
            // It has no time in it, so there is none to put right.
            Write(Outbox.NewName(Now()), new RuleNews(Answers: [new RuleAnswer(Guid.NewGuid(), account.Fingerprint, answer.Fire, Words.Clean(answer.Note, LongestNote))]), null);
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
                Finish(late, IsInFront(late.Fire.Rule) ? BlockResult.Failed : BlockResult.Done);
            }

            if (clock.Base.IsSure && !(_cleanedAt is { } cleaned && time.GetElapsedTime(cleaned) < CleanEvery))
            {
                _cleanedAt = time.GetTimestamp();
                Try(() => outbox.Clean(Now()));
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

            if (_orders is { } now && (now.Warn is not null || now.Lock is not null) && time.GetElapsedTime(_orderedAt) >= OrderHolds)
            {
                _orders = now with { Warn = null, Lock = null };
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

    private State StateOf(PcRule rule)
    {
        var key = (rule.Id, _front?.Account.Fingerprint);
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

    private bool IsInFront(Guid id) =>
        _sampleAt is { } last && time.GetElapsedTime(last) < LongestGap && Rules.FirstOrDefault(r => r.Id == id)?.Target.Find(_window?.App, _window?.Address) is not null;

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

    private string KeyOf(PcRule rule) => $"{rule.Id} {_front?.Account.Fingerprint}";

    /// <summary>With what was used up: when that changes, it begins anew.</summary>
    private string BlockKeyOf(PcRule rule) => $"{KeyOf(rule)} {rule.Minutes} {rule.App}{string.Join(' ', rule.Sites ?? [])}";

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

    private void Fire(PcRule rule, string? what = null, BlockResult? block = null, bool waits = false)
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
        var fire = new RuleFire(Guid.NewGuid(), rule.Id, _front?.Account.Fingerprint, Now(), what, block);
        var part = Outbox.NewName(fire.At);
        if (waits)
        {
            _pending.Add(new Pending(fire, part, Guess(), time.GetTimestamp()));
        }
        else
        {
            Write(part, new RuleNews(Fires: [fire]));
        }

        if (_front is { } person && block != BlockResult.Unseen)
        {
            Do(person.Account, fire.Id, rule.Do, what, part, rule.Type == PcRule.Word ? SecondsBeforeWords : 0);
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
            _warned.Enqueue((account, fire));
            while (_warned.Count > MostWarnings)
            {
                _warned.Dequeue();
            }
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
        if (Rules.FirstOrDefault(r => r.Id == pending.Fire.Rule) is { } rule)
        {
            StateOf(rule).Tried = result;
        }

        Write(pending.Part, new RuleNews(Fires: [pending.Fire with { Block = result }]), pending.Guess);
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
        foreach (var rule in Rules.Where(r => r is { Type: PcRule.Web, Do.Block: true } && Holds(r, window: false)))
        {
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
        if (blocks.Count + words.Count == 0 && _orders is null or { Warn: null, Lock: null })
        {
            return null;
        }

        if (_orders is { } now && (now.Blocks ?? []).SequenceEqual(blocks) && (now.Words ?? []).SequenceEqual(words))
        {
            return now;
        }

        return new RuleOrders(blocks.Count > 0 ? blocks : null, words.Count > 0 ? words : null, _orders?.Warn, _orders?.Lock);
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
                : new Pending(_pending[i].Fire with { At = _pending[i].Fire.At + by }, _pending[i].Part, null, _pending[i].Since);
        }

        Try(() => outbox.LearnTime(clock.Guess, clock.Offset, clock.GuessedStart + by));
        foreach (var (rule, key, at) in _guessed)
        {
            if (rule.Type == PcRule.Web)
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

        public List<long> Tries { get; } = [];
    }

    /// <summary>A rule that fired, and whose block still goes on.</summary>
    private sealed class Pending(RuleFire fire, string part, TimeGuess? guess, long since)
    {
        public RuleFire Fire => fire;

        public string Part => part;

        public TimeGuess? Guess => guess;

        public long Since => since;
    }
}
