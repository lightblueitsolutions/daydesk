namespace DayDesk.Agent.Core;

/// <summary>An alert about the person who is at the PC, in the site's own words.</summary>
public sealed record AlertOrder(Guid Id, string Title, string Text);

public enum DisputeState
{
    Sent,

    /// <summary>The site doesn't take it: someone disputed this alert before, or it isn't about this person.</summary>
    Refused,

    /// <summary>The site hasn't heard of it yet. It is kept until then.</summary>
    Waits,
}

/// <summary>What became of the dispute of this alert.</summary>
public sealed record DisputeAnswer(Guid Alert, DisputeState State);

/// <summary>Ask what the person was doing. Took and Between are written out: 14m, and 10:52–11:06 by the PC's own time zone.</summary>
public sealed record IdleOrder(Guid Id, string Took, string Between);

/// <summary>What there is to say to the person in front, one of each at a time.</summary>
public sealed record TalkOrders(AlertOrder? Alert = null, DisputeAnswer? Answer = null, IdleOrder? Idle = null);

/// <summary>Without a comment: this alert is on the screen now. With one: the person says that it is wrong.</summary>
public sealed record AlertNews(Guid Alert, string? Comment = null);

public enum IdleAnswer
{
    Meeting,
    PhoneCall,
    Break,

    /// <summary>Away from the desk for work.</summary>
    Away,
}

/// <summary>Answer is null for "Skip".</summary>
public sealed record IdleNews(Guid Question, IdleAnswer? Answer = null, string? Note = null);

/// <summary>"This alert is wrong", for the site.</summary>
public sealed record Dispute(Guid Id, string Account, Guid Alert, string Comment);

/// <summary>What someone was doing while their PC was idle, for the site.</summary>
public sealed record IdleTold(Guid Id, string Account, DateTimeOffset From, DateTimeOffset To, IdleAnswer Answer, string? Note = null);

/// <summary>The alerts that were on the screen, and when. It outlasts a restart, so that none shows twice.</summary>
public sealed record AlertMemory(Dictionary<Guid, DateTimeOffset> Shown);

/// <summary>The words of both windows (03-screens.md section 12).</summary>
public static class AlertWords
{
    public const string Title = "Alert on your account";
    public const string IfWrong = "If this is wrong, tell your manager why. They accept or reject it.";
    public const string Example = "For example: I was at the bank for the company deposit.";
    public const string WriteWhy = "Write at least a few words.";
    public const string Close = "Close";
    public const string SendDispute = "Send dispute";
    public const string Sending = "Sending…";
    public const string IsSent = "Dispute sent to your manager";
    public const string IsRefused = "This alert was disputed already. See My alerts on the site.";
    public const string Waits = "Your dispute is kept on this computer. It goes to your manager as soon as DayDesk is online.";
    public const string Ok = "OK";

    public const string WelcomeBack = "Welcome back";
    public const string YouWereAway = "You were away ";
    public const string WhatWereYouDoing = "). What were you doing?";
    public const string AddNote = "Add a note (optional)";
    public const string PickOne = "Pick what you were doing";
    public const string Skip = "Skip";
    public const string Save = "Save";

    public static string SavedAs(string answer) => $"Saved as \"{answer}\". Your manager sees it beside the idle time.";

    public const int LeastComment = 5;
    public const int LongestComment = 500;
    public const int LongestNote = 200;

    public static readonly IReadOnlyList<(IdleAnswer Answer, string Name)> Answers =
        [(IdleAnswer.Meeting, "Meeting"), (IdleAnswer.PhoneCall, "Phone call"), (IdleAnswer.Break, "Break"), (IdleAnswer.Away, "Away from desk for work")];

    /// <summary>As on the site: 14m, 1h 05m.</summary>
    public static string Took(TimeSpan time) => time.TotalHours >= 1 ? $"{(int)time.TotalHours}h {time.Minutes:00}m" : $"{time.Minutes}m";
}

/// <summary>
/// What DayDesk says to an Interactive person about their own day, and what they say to it: alerts with a box for a
/// dispute, and the question what they were doing while the PC was idle. In Background mode there is none of it.
/// </summary>
public sealed class AlertDesk(TimeProvider time, ServerClock clock, Outbox outbox)
{
    private const int MostKept = 50;

    /// <summary>The site says a command at each check-in. One that was heard before that is over.</summary>
    private static readonly TimeSpan CommandHolds = TimeSpan.FromMinutes(2);
    private static readonly TimeSpan LongestWait = TimeSpan.FromSeconds(10);

    /// <summary>A tick and a look come each second. Without any for this long, the PC slept, or nothing could be seen.</summary>
    private static readonly TimeSpan LongestGap = TimeSpan.FromMinutes(1);
    private static readonly TimeSpan RememberedFor = TimeSpan.FromDays(2);

    /// <summary>Longer ago was yesterday, or the night.</summary>
    private static readonly TimeSpan LongestIdle = TimeSpan.FromHours(8);

    private readonly Lock _gate = new();
    private readonly AlertMemory _memory = ReadMemory(outbox);
    private readonly List<AlertOrder> _toShow = [];
    private readonly List<(WindowsAccount Account, Guid Alert)> _open = [];
    private readonly List<Pending> _sending = [];

    /// <summary>The newest dispute of each account, and what became of it. Its window can still be open there.</summary>
    private readonly Dictionary<string, (Guid Alert, DisputeState? State)> _newest = [];
    private readonly List<Question> _questions = [];
    private readonly List<(string Name, ActivityPart Part)> _notWritten = [];
    private Asked _asked = Asked.Nothing;

    /// <summary>What it asked for was meant for someone who went away meanwhile.</summary>
    private Asked? _over;
    private SignedIn? _front;
    private bool _mayTalk;
    private bool _isPrivate;
    private int? _idleAfter;
    private long? _inputAt;

    /// <summary>When the PC fell asleep, if it did since the last input.</summary>
    private long? _sleptAt;
    private long? _tickAt;

    /// <summary>When the helper was heard last, or when it had nothing to look at.</summary>
    private long? _heardAt;
    private Question? _question;
    private TalkOrders? _orders;
    private TalkOrders? _seenByTick;

    /// <summary>Called when there is something new for the site.</summary>
    public Action? Said { get; set; }

    public string? Problem { get; private set; }

    /// <param name="rules">Null when nothing of this person may be kept.</param>
    public void SetFront(SignedIn? person, AccountRules? rules, bool isPrivate, int? idleAfterMinutes)
    {
        lock (_gate)
        {
            var mayTalk = person is not null && rules is { Record: true, Mode: AccountMode.Interactive };
            if (person?.Account != _front?.Account || mayTalk != _mayTalk)
            {
                // What wasn't shown yet is thrown away. The site keeps every alert.
                _toShow.Clear();
                _over = _asked;
                (_question, _inputAt) = (null, null);
            }

            if (isPrivate || isPrivate != _isPrivate)
            {
                // What someone does in Private time is nobody's business.
                _inputAt = null;
            }

            (_front, _mayTalk, _isPrivate, _idleAfter) = (person, mayTalk, isPrivate, idleAfterMinutes);
            Arrange();
        }
    }

    public void Follow(Asked asked)
    {
        lock (_gate)
        {
            _asked = asked;
        }
    }

    /// <summary>The same object as before while nothing changed.</summary>
    public TalkOrders? OrdersFor(WindowsAccount account)
    {
        lock (_gate)
        {
            return _front is { IsLocked: false } front && front.Account == account ? _orders : null;
        }
    }

    /// <summary>What the helper sees in about each second.</summary>
    public void Seen(WindowsAccount account, Sample sample)
    {
        lock (_gate)
        {
            if (!_mayTalk || _isPrivate || _front?.Account != account)
            {
                return;
            }

            NoteGaps();
            _heardAt = time.GetTimestamp();
            if (sample is { Keys: 0, Clicks: 0, Mouse: false })
            {
                return;
            }

            var now = time.GetTimestamp();
            if (_inputAt is { } from && _idleAfter is > 0 and var least && time.GetElapsedTime(from, now) <= LongestIdle)
            {
                var to = _sleptAt ?? now;
                if (time.GetElapsedTime(from, to) >= TimeSpan.FromMinutes(least))
                {
                    Ask(account, from, to);
                }
            }

            (_inputAt, _sleptAt) = (now, null);
        }
    }

    public void Take(WindowsAccount account, AlertNews news)
    {
        lock (_gate)
        {
            if (news.Comment is null)
            {
                if (_front?.Account == account && _toShow.RemoveAll(a => a.Id == news.Alert) > 0)
                {
                    _open.Add((account, news.Alert));
                    Cut(_open);
                    Remember(news.Alert);
                    Arrange();
                }

                return;
            }

            if (_open.Contains((account, news.Alert)) && Words.OfCopy(news.Comment, AlertWords.LongestComment) is { } comment)
            {
                _open.Remove((account, news.Alert));
                var dispute = new Dispute(Guid.NewGuid(), account.Fingerprint, news.Alert, comment);
                _sending.Add(new Pending(dispute, time.GetTimestamp()));
                Cut(_sending);
                _newest[account.Fingerprint] = (news.Alert, null);
                Arrange();

                // It has no time in it, so there is none to put right.
                Write(new RuleNews(Disputes: [dispute]), guess: null);
            }
        }
    }

    public void Take(WindowsAccount account, IdleNews news)
    {
        lock (_gate)
        {
            if (_questions.Find(q => q.Order.Id == news.Question && q.Account == account) is not { } question)
            {
                return;
            }

            _questions.Remove(question);
            _question = _question == question ? null : _question;
            Arrange();
            if (news.Answer is { } answer)
            {
                var now = Now();
                Write(
                    new RuleNews(IdleAnswers:
                    [
                        new IdleTold(
                            Guid.NewGuid(), account.Fingerprint, now - time.GetElapsedTime(question.From), now - time.GetElapsedTime(question.To), answer,
                            Words.Clean(news.Note, AlertWords.LongestNote)),
                    ]),
                    clock.Base.IsSure ? null : clock.Guess);
            }
        }
    }

    /// <summary>The site has heard of these disputes, and doesn't take those that are refused.</summary>
    public void Sent(IReadOnlyList<Dispute> disputes, IReadOnlyCollection<Guid> refused)
    {
        lock (_gate)
        {
            foreach (var dispute in disputes)
            {
                if (_sending.Find(s => s.Dispute.Id == dispute.Id) is { } pending)
                {
                    _sending.Remove(pending);
                    Say(pending, refused.Contains(dispute.Id) ? DisputeState.Refused : DisputeState.Sent);
                }
            }

            Arrange();
        }
    }

    /// <summary>Call it each second. True when a helper has something new to do.</summary>
    public bool Tick()
    {
        lock (_gate)
        {
            NoteGaps();
            if (_front is { } person && _mayTalk && !ReferenceEquals(_asked, _over) && _asked.Of == person.Account && time.GetElapsedTime(_asked.At) < CommandHolds)
            {
                foreach (var command in _asked.Commands.Where(c => c.Name == AgentCommand.Alert && c.Id != Guid.Empty))
                {
                    if (!string.IsNullOrWhiteSpace(command.Title) && !string.IsNullOrWhiteSpace(command.Text)
                        && !_memory.Shown.ContainsKey(command.Id) && !_toShow.Exists(a => a.Id == command.Id))
                    {
                        _toShow.Add(new AlertOrder(command.Id, command.Title.Trim(), command.Text.Trim()));
                    }
                }
            }

            foreach (var late in _sending.Where(s => !s.IsLate && time.GetElapsedTime(s.Since) >= LongestWait))
            {
                late.IsLate = true;
                Say(late, DisputeState.Waits);
            }

            foreach (var waiting in _notWritten.ToList())
            {
                if (Try(() => outbox.Write(waiting.Name, waiting.Part, isFinished: true)))
                {
                    _notWritten.Remove(waiting);
                    Said?.Invoke();
                }
            }

            Arrange();
            var isNew = !ReferenceEquals(_seenByTick, _orders);
            _seenByTick = _orders;
            return isNew;
        }
    }

    private DateTimeOffset Now() => clock.Base.Now(time);

    private void NoteGaps()
    {
        var now = time.GetTimestamp();
        var slept = _tickAt is { } last && time.GetElapsedTime(last, now) > LongestGap;
        if (slept)
        {
            // Asleep it is not idle, it is off.
            _sleptAt ??= _tickAt;
        }

        _tickAt = now;
        if (slept || _front is not { IsLocked: false } || !_mayTalk || _isPrivate)
        {
            _heardAt = now;
        }
        else if (_heardAt is { } heard && time.GetElapsedTime(heard, now) > LongestGap)
        {
            // Whoever worked meanwhile was not seen, so it is not known to be idle.
            _inputAt = null;
        }
    }

    private void Ask(WindowsAccount account, long from, long to)
    {
        var now = Now();
        var (began, ended) = (Here(now - time.GetElapsedTime(from)), Here(now - time.GetElapsedTime(to)));
        var order = new IdleOrder(Guid.NewGuid(), AlertWords.Took(ended - began), $"{began:HH:mm}–{ended:HH:mm}");
        _question = new Question(account, order, from, to);
        _questions.Add(_question);
        Cut(_questions);
        Arrange();
    }

    /// <summary>Whole minutes, so that the length is that between the two times that stand beside it.</summary>
    private DateTime Here(DateTimeOffset at)
    {
        var here = TimeZoneInfo.ConvertTime(at, time.LocalTimeZone).DateTime;
        return here.AddTicks(-(here.Ticks % TimeSpan.TicksPerMinute));
    }

    private void Say(Pending pending, DisputeState state)
    {
        if (_newest.TryGetValue(pending.Dispute.Account, out var newest) && newest.Alert == pending.Dispute.Alert)
        {
            _newest[pending.Dispute.Account] = (newest.Alert, state);
        }
    }

    private void Arrange()
    {
        var answer = _front is { } person && _newest.TryGetValue(person.Account.Fingerprint, out var newest) && newest.State is { } state
            ? new DisputeAnswer(newest.Alert, state) : null;
        var orders = new TalkOrders(_toShow.FirstOrDefault(), answer, _question?.Order);
        _orders = !_mayTalk || orders == new TalkOrders() ? null : orders == _orders ? _orders : orders;
    }

    private void Remember(Guid alert)
    {
        var now = Now();
        foreach (var old in _memory.Shown.Where(s => (now - s.Value).Duration() > RememberedFor).Select(s => s.Key).ToList())
        {
            _memory.Shown.Remove(old);
        }

        _memory.Shown[alert] = now;
        Try(() => outbox.KeepAlerts(_memory));
    }

    private void Write(RuleNews news, TimeGuess? guess)
    {
        var (name, part) = (Outbox.NewName(Now()), new ActivityPart([], [], guess, Said: news));
        if (!Try(() => outbox.Write(name, part, isFinished: true)) && _notWritten.Count < MostKept)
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

    private static void Cut<T>(List<T> list)
    {
        if (list.Count > MostKept)
        {
            list.RemoveAt(0);
        }
    }

    private static AlertMemory ReadMemory(Outbox outbox)
    {
        try
        {
            return outbox.ReadAlerts() ?? new AlertMemory([]);
        }
        catch (Exception problem) when (problem is IOException or UnauthorizedAccessException)
        {
            return new AlertMemory([]);
        }
    }

    private sealed record Question(WindowsAccount Account, IdleOrder Order, long From, long To);

    private sealed class Pending(Dispute dispute, long since)
    {
        public Dispute Dispute => dispute;

        public long Since => since;

        public bool IsLate { get; set; }
    }
}
