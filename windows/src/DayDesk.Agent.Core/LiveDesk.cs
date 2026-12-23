namespace DayDesk.Agent.Core;

/// <summary>
/// Decides whose screen may be watched now, and until when. A live view belongs to the person who was there
/// when it was asked for. It runs for as long as the site says it at each check-in, and never longer than the
/// time that came with it. One that had to end doesn't come back. What a helper brings without an order counts for nothing.
/// </summary>
public sealed class LiveDesk(TimeProvider time, ServerClock clock)
{
    private const int MostScreens = 16;
    private const int MostPicture = 700_000;
    private const int LongestAnswer = 20_000;

    /// <summary>After that the site has heard it another way, or the view is over.</summary>
    private static readonly TimeSpan AnswerIsOfUse = TimeSpan.FromMinutes(1);

    private readonly Lock _gate = new();
    private readonly Dictionary<Guid, View> _views = [];
    private readonly HashSet<Guid> _over = [];
    private readonly List<(LiveAnswer Answer, long At)> _toSay = [];
    private Asked _asked = Asked.Nothing;
    private SignedIn? _front;
    private AccountRules? _rules;
    private LiveRefusal? _whyNot;
    private bool _hears;
    private bool _isKnown;
    private (WindowsAccount Of, IReadOnlyList<LiveOrder> Orders)? _orders;
    private IReadOnlyList<LiveOrder>? _told;

    /// <summary>For the program's own log: what went wrong last.</summary>
    public string? Problem { get; private set; }

    /// <summary>Who is in front, and why their screen may not be watched, or null when it may.</summary>
    /// <param name="hears">False on an employee's own PC: its speakers may play what isn't work.</param>
    public void SetFront(SignedIn? person, AccountRules? rules, LiveRefusal? whyNot, bool hears)
    {
        lock (_gate)
        {
            (_front, _rules, _whyNot, _hears, _isKnown) = (person, rules, whyNot, hears, true);
            Decide();
        }
    }

    public void Follow(Asked asked)
    {
        lock (_gate)
        {
            // Two places call this. Whoever comes late must not bring back what has ended.
            if (ReferenceEquals(asked, _asked) || (asked.Of is not null && asked.At < _asked.At))
            {
                return;
            }

            _asked = asked;
            var said = asked.Of is null ? [] : asked.Commands.Where(c => c.Name == AgentCommand.LiveStart && !_over.Contains(c.Id)).ToList();
            foreach (var gone in _views.Keys.Except(said.Select(c => c.Id)).ToList())
            {
                _views.Remove(gone);
            }

            foreach (var command in said)
            {
                if (!_views.TryGetValue(command.Id, out var view))
                {
                    _views[command.Id] = view = new View(command.Id, asked.Of!);
                }

                (view.Command, view.HeardAt) = (command, asked.At);
            }

            Decide();
        }
    }

    /// <summary>Call it each second. Says whether there is something new to tell a helper.</summary>
    public bool Tick()
    {
        lock (_gate)
        {
            var before = _told;
            Decide();
            _told = _orders?.Orders;
            return !ReferenceEquals(before, _told);
        }
    }

    /// <summary>The same list for as long as nothing changes, or null when nobody watches.</summary>
    public IReadOnlyList<LiveOrder>? OrdersFor(WindowsAccount account)
    {
        lock (_gate)
        {
            return _orders is { } orders && orders.Of == account ? orders.Orders : null;
        }
    }

    public void Take(WindowsAccount account, LiveNews news)
    {
        lock (_gate)
        {
            if (!_views.TryGetValue(news.Order, out var view) || view.Account != account
                || view.Order is not { Video: true } order || order.OfferNo != news.OfferNo)
            {
                return;
            }

            if (news.Problem is { } problem)
            {
                Problem = $"live video: {Plain(problem)}";
            }

            if (news.NoVideo)
            {
                view.HasNoVideo = true;
                Say(new LiveAnswer(view.Id, account.Fingerprint, Refused: LiveRefusal.NoVideo));
                Decide();
            }
            else if (view.Answered != order.OfferNo && news.Answer is { Length: <= LongestAnswer } answer && answer.StartsWith("v=0", StringComparison.Ordinal))
            {
                view.Answered = order.OfferNo;
                Say(new LiveAnswer(view.Id, account.Fingerprint, news.OfferNo, answer));
            }
        }
    }

    /// <summary>Says whether somebody waits for their first picture.</summary>
    public bool Take(WindowsAccount account, LiveShot shot)
    {
        lock (_gate)
        {
            var isFirst = false;
            foreach (var view in _views.Values)
            {
                if (view.Account == account && view.Order is { Video: false } order && order.Blur == shot.Blurred
                    && shot.Screen is >= 1 and <= MostScreens && (order.Screen == 0 || order.Screen == shot.Screen)
                    && WebP.IsOne(shot.Picture, MostPicture))
                {
                    isFirst |= !view.HasShown;
                    view.HasShown = true;
                    view.Next[shot.Screen] = new FreshPicture(shot.Screen, clock.ServerNow(), shot.Picture);
                }
            }

            return isFirst;
        }
    }

    /// <summary>The helper has gone, and each connection with it. A new one answers an offer that the site still says.</summary>
    public void HelperEnded(WindowsAccount account)
    {
        lock (_gate)
        {
            foreach (var view in _views.Values.Where(v => v.Account == account))
            {
                (view.Order, view.Answered) = (null, null);
            }

            Renew();
        }
    }

    // ---- for the sender

    public IReadOnlyList<LiveAnswer> ToSay()
    {
        lock (_gate)
        {
            _toSay.RemoveAll(a => time.GetElapsedTime(a.At) > AnswerIsOfUse);
            return [.. _toSay.Select(a => a.Answer)];
        }
    }

    public void Said(LiveAnswer answer)
    {
        lock (_gate)
        {
            _toSay.RemoveAll(a => a.Answer == answer);
        }
    }

    /// <summary>What each viewer of pictures gets next. An empty list asks the site whether pictures may be shown at all.</summary>
    public IReadOnlyList<PictureRound> NextPictures()
    {
        lock (_gate)
        {
            var rounds = new List<PictureRound>();
            foreach (var view in _views.Values.Where(IsReady))
            {
                rounds.Add(new PictureRound(
                    view.Id, view.Account.Fingerprint, view.Order?.Blur == true, [.. view.Arrived.Values.OrderBy(s => s.Screen)], [.. view.Next.Values.OrderBy(p => p.Screen)]));
                view.Arrived.Clear();
                view.Next.Clear();
            }

            return rounds;
        }
    }

    /// <summary>Whether this view still shows its pictures. A sharp one doesn't leave once they have to be blurred.</summary>
    public bool MaySend(Guid id, bool blurred)
    {
        lock (_gate)
        {
            return _views.TryGetValue(id, out var view) && view.Order is { Video: false } order && order.Blur == blurred;
        }
    }

    public void Arrived(Guid id, FreshPicture picture)
    {
        lock (_gate)
        {
            if (_views.TryGetValue(id, out var view))
            {
                view.Arrived[picture.Screen] = new LivePictureSent(picture.Screen, picture.At);
            }
        }
    }

    public bool HasAnswers
    {
        get
        {
            lock (_gate)
            {
                return _toSay.Count > 0;
            }
        }
    }

    /// <summary>Whether a round of pictures can go. What has arrived goes with the next picture, not in a call of its own.</summary>
    public bool HasPictures
    {
        get
        {
            lock (_gate)
            {
                return _views.Values.Any(IsReady);
            }
        }
    }

    public bool ShowsPictures
    {
        get
        {
            lock (_gate)
            {
                return _views.Values.Any(v => v.Command is { Video: false });
            }
        }
    }

    /// <summary>The site says that it has ended.</summary>
    public void Ended(Guid id)
    {
        lock (_gate)
        {
            Over(id);
            Renew();
        }
    }

    public void EndAll()
    {
        lock (_gate)
        {
            foreach (var id in _views.Keys.ToList())
            {
                Over(id);
            }

            _toSay.Clear();
            Renew();
        }
    }

    private bool IsReady(View view) => view.Command is { Video: false } && (_rules?.Screenshots is null || view.Next.Count > 0);

    private void Decide()
    {
        foreach (var view in _views.Values.ToList())
        {
            if (time.GetElapsedTime(view.HeardAt).TotalSeconds >= view.Command.Seconds)
            {
                _views.Remove(view.Id);
            }
            else if (_isKnown && WhyNot(view) is { } refusal)
            {
                Say(new LiveAnswer(view.Id, view.Account.Fingerprint, Refused: refusal));
                Over(view.Id);
            }
            else if (_isKnown)
            {
                var order = OrderOf(view);
                if (order?.Blur != view.Order?.Blur || order?.Video != false)
                {
                    view.Next.Clear();
                }

                view.Order = order == view.Order ? view.Order : order;
            }
        }

        Renew();
    }

    private LiveRefusal? WhyNot(View view) =>
        _front?.Account != view.Account ? LiveRefusal.Person : _whyNot ?? (_rules is null ? LiveRefusal.Person : null);

    private LiveOrder? OrderOf(View view)
    {
        var asked = view.Command;
        if (!asked.Video)
        {
            // Settings about screenshots are a promise, so they hold here too. Video isn't blurred: then nothing could be watched.
            return _rules?.Screenshots is { } how && asked.Screen is >= 0 and <= MostScreens ? new LiveOrder(view.Id, Video: false, asked.Screen, how.Blur) : null;
        }

        if (view.HasNoVideo || asked.Screen is < 1 or > MostScreens)
        {
            return null;
        }

        var current = view.Order is { Video: true } order ? order : null;
        if (asked.Offer is { } offer && asked.OfferNo != current?.OfferNo)
        {
            current = new LiveOrder(view.Id, Video: true, asked.Screen, Blur: false, OfferNo: asked.OfferNo, Offer: offer, Servers: asked.Servers);
        }

        return current is null ? null : current with { Screen = asked.Screen, Sound = asked.Sound && _hears };
    }

    private void Renew()
    {
        var orders = _views.Values.Select(v => v.Order).OfType<LiveOrder>().ToList();
        if (_front is not { } person || orders.Count == 0)
        {
            _orders = null;
        }
        else if (_orders is not { } before || before.Of != person.Account || !before.Orders.SequenceEqual(orders, ReferenceEqualityComparer.Instance))
        {
            _orders = (person.Account, orders);
        }
    }

    /// <summary>The newest word about a view is the one that counts.</summary>
    private void Say(LiveAnswer answer)
    {
        _toSay.RemoveAll(a => a.Answer.Id == answer.Id);
        _toSay.Add((answer, time.GetTimestamp()));
    }

    private void Over(Guid id)
    {
        _views.Remove(id);
        _over.Add(id);
    }

    /// <summary>A helper wrote it, so only a short line of plain letters goes into the log.</summary>
    private static string Plain(string text) => new([.. text.Where(c => c is >= ' ' and <= '~').Take(120)]);

    private sealed class View(Guid id, WindowsAccount account)
    {
        public Guid Id => id;

        public WindowsAccount Account => account;

        public AgentCommand Command { get; set; } = new(AgentCommand.LiveStart);

        public long HeardAt { get; set; }

        public LiveOrder? Order { get; set; }

        public bool HasNoVideo { get; set; }

        /// <summary>The offer that has its answer. A second answer to it is no helper of ours.</summary>
        public int? Answered { get; set; }

        public bool HasShown { get; set; }

        /// <summary>The newest picture of each screen that hasn't left yet.</summary>
        public Dictionary<int, FreshPicture> Next { get; } = [];

        public Dictionary<int, LivePictureSent> Arrived { get; } = [];
    }
}

/// <summary>A picture that someone waits for. It is never kept on the PC.</summary>
public sealed record FreshPicture(int Screen, DateTimeOffset At, byte[] Bytes);

/// <summary>Arrived is what lies in the store since the last round, and Next is what goes there now.</summary>
public sealed record PictureRound(Guid Id, string Account, bool Blurred, IReadOnlyList<LivePictureSent> Arrived, IReadOnlyList<FreshPicture> Next);

internal static class WebP
{
    public static bool IsOne(byte[] file, int longest) =>
        file.Length > 12 && file.Length <= longest && file.AsSpan(0, 4).SequenceEqual("RIFF"u8) && file.AsSpan(8, 4).SequenceEqual("WEBP"u8);
}
