using DayDesk.Agent.Core;

namespace DayDesk.Agent.Helper;

/// <summary>
/// "Heads up": what a rule doesn't allow, and what the person says to it (03-screens.md section 12). It never takes the
/// keyboard by itself: whoever is typing goes on.
/// </summary>
internal sealed class WarnWindow : Popup
{
    private const int LongestReason = 200;

    private readonly Action<string> _isForWork;
    private readonly MixedText _text;
    private readonly ConsoleBox _reason;
    private readonly Label _problem;
    private readonly Label _goesTo;
    private readonly Button _forWork;
    private readonly Button _closing;
    private readonly Button _cancel;
    private readonly Button _send;

    /// <param name="isForWork">Gets the reason, when the person gave one.</param>
    public WarnWindow(string? what, Action<string> isForWork, Look? look = null, float? scale = null)
        : base(RuleWords.Title, width: 340, look, scale)
    {
        _isForWork = isForWork;
        _text = AddMixedText(before: 12);
        _text.Say(new Piece(RuleWords.NotAllowedHere(what), Bold: true), new Piece(RuleWords.UnderTheRules));
        _reason = AddBox(RuleWords.Reason, LongestReason, isProse: true);
        _problem = AddText(string.Empty, before: 6, colour: Look.Danger);
        _goesTo = AddText(string.Empty, before: 6, colour: Look.InkMuted);
        _forWork = AddButton(RuleWords.ForWork, primary: false, AskWhy);
        _closing = AddButton(RuleWords.Closing, primary: true, Close);
        _cancel = AddButton(RuleWords.Cancel, primary: false, Close);
        _send = AddButton(RuleWords.Send, primary: true, Send);
        Show(_reason, isWanted: false);
        Show(_cancel, isWanted: false);
        Show(_send, isWanted: false);
        ShowInTaskbar = false;
        Arrange();
    }

    /// <summary>The person is writing, so nothing else may take this window's place.</summary>
    public bool IsAsking { get; private set; }

    protected override bool ShowWithoutActivation => true;

    protected override void DrawHead(Graphics canvas, RectangleF place) => Look.DrawSign(canvas, place);

    protected override Point PlaceOn(Rectangle area) => new(area.Right - Width - Px(12), area.Bottom - Height - Px(12));

    protected override bool ProcessCmdKey(ref Message msg, Keys keyData)
    {
        if (keyData == Keys.Escape)
        {
            Close();
            return true;
        }

        return base.ProcessCmdKey(ref msg, keyData);
    }

    private void AskWhy()
    {
        IsAsking = true;
        Text = RuleWords.ReasonTitle;
        _text.Say();
        _goesTo.Text = RuleWords.ReasonGoesTo;
        Show(_reason, isWanted: true);
        Show(_forWork, isWanted: false);
        Show(_closing, isWanted: false);
        Show(_cancel, isWanted: true);
        Show(_send, isWanted: true);
        AcceptButton = _send;
        ArrangeUpwards();
        Activate();
        _reason.TakeKeyboard();
    }

    private void Send()
    {
        if (string.IsNullOrWhiteSpace(_reason.Typed))
        {
            _problem.Text = RuleWords.ReasonMissing;
            ArrangeUpwards();
            Announce(_problem);
            _reason.TakeKeyboard();
            return;
        }

        _isForWork(_reason.Typed.Trim());
        Close();
    }
}

/// <summary>Says that an app is blocked, and that DayDesk asked it to close.</summary>
internal sealed class AppBlockedWindow : Popup
{
    public AppBlockedWindow(string app, Look? look = null, float? scale = null)
        : base("DayDesk", width: 340, look, scale)
    {
        AddText(RuleWords.AppBlocked, before: 12, bold: true);
        AddText(RuleWords.AskedToClose(app), before: 6);
        AddText(RuleWords.AskManager, before: 6, colour: Look.InkMuted);
        AddButton(RuleWords.Ok, primary: true, Close);
        ShowInTaskbar = false;
        Arrange();
    }

    protected override bool ShowWithoutActivation => true;

    protected override void DrawHead(Graphics canvas, RectangleF place) => Look.DrawSign(canvas, place);

    protected override Point PlaceOn(Rectangle area) => new(area.Right - Width - Px(12), area.Bottom - Height - Px(12));
}

/// <summary>
/// "Not on your profile": what the productivity profile doesn't have on it, with "Ask for it" (03-screens.md section 12).
/// Like the warning it never takes the keyboard by itself.
/// </summary>
internal sealed class ProfileWindow : Popup
{
    private const int LongestReason = 200;

    private readonly Action<string?> _asks;
    private readonly Action _close;
    private readonly int _above;
    private readonly ConsoleBox _reason;

    /// <param name="asks">Gets what was typed, or null.</param>
    /// <param name="close">"Close it", or "OK" when it was closed already.</param>
    /// <param name="above">So many real pixels over its usual place, because another window of DayDesk stands there.</param>
    public ProfileWindow(AskOrder order, string? company, Action<string?> asks, Action close, Look? look = null, float? scale = null, int above = 0)
        : base(order.IsShared ? RuleWords.ProfileTitleHere : RuleWords.ProfileTitle, width: 340, look, scale)
    {
        (Order, _asks, _close, _above) = (order, asks, close, above);
        AddMixedText(before: 12).Say(new Piece(order.What.Name, Bold: true), new Piece(RuleWords.NotOnProfile(company, order.IsShared)));
        AddText(order.WasClosed ? RuleWords.ClosedByProfile : string.Empty, before: 6);
        _reason = AddBox(RuleWords.WhyNeeded, LongestReason, isProse: true);
        var ask = AddButton(RuleWords.AskForIt, primary: false, Ask);
        AddButton(order.WasClosed ? RuleWords.Ok : RuleWords.CloseIt, primary: true, CloseIt);
        AcceptButton = ask;
        ShowInTaskbar = false;
        Arrange();
    }

    public AskOrder Order { get; }

    /// <summary>The person has seen it, and what it is about is still open.</summary>
    public bool IsAnswered { get; private set; }

    /// <summary>The person is writing, so nothing else may take this window's place.</summary>
    public bool IsAsking => _reason.Typed.Length > 0 || _reason.Control.ContainsFocus;

    protected override bool ShowWithoutActivation => true;

    protected override void DrawHead(Graphics canvas, RectangleF place) => Look.DrawSign(canvas, place);

    protected override Point PlaceOn(Rectangle area) => new(area.Right - Width - Px(12), area.Bottom - Height - Px(12) - _above);

    protected override bool ProcessCmdKey(ref Message msg, Keys keyData)
    {
        if (keyData == Keys.Escape)
        {
            IsAnswered = !Order.WasClosed;
            Close();
            return true;
        }

        return base.ProcessCmdKey(ref msg, keyData);
    }

    private void Ask()
    {
        var typed = _reason.Typed.Trim();
        IsAnswered = !Order.WasClosed;
        Close();
        _asks(typed.Length > 0 ? typed : null);
    }

    private void CloseIt()
    {
        // An app can stay, with a question about unsaved work. A tab is gone, and the next visit is a new one.
        IsAnswered = !Order.WasClosed && !Order.What.IsSite;
        Close();
        _close();
    }
}

/// <summary>Shows what rules have to say, one window at a time, on the thread of the windows.</summary>
/// <param name="close">"Close it" was pressed for this app or site.</param>
internal sealed class RuleNotes(Action<WarnAnswer> answer, Action<ProfileName> close, AnsweredNames answered) : IDisposable
{
    private ProfileWindow? _profile;
    private (AskOrder Order, string? Company)? _nextAsk;
    private (Guid Fire, int Again)? _lastAsk;
    private WarnWindow? _warning;
    private WarnOrder? _next;
    private AppBlockedWindow? _blocked;
    private Guid? _last;

    /// <param name="mayShow">False in Background mode. What is still open goes then.</param>
    public void Follow(WarnOrder? order, bool mayShow)
    {
        if (!mayShow)
        {
            // The window about the profile is there on a shared computer too, so it follows orders of its own.
            _next = null;
            _warning?.Close();
            _blocked?.Close();
            return;
        }

        if (order is null || order.Fire == _last)
        {
            return;
        }

        _last = order.Fire;
        if (_warning is { IsAsking: true })
        {
            _next = order;
            return;
        }

        _warning?.Close();
        Show(order);
    }

    /// <param name="isInteractive">Otherwise only a shared computer has this window.</param>
    /// <param name="isPrivate">What is still open goes in Private time too.</param>
    public void Follow(AskOrder? order, string? company, bool isInteractive, bool isPrivate)
    {
        if (isPrivate || (!isInteractive && _profile is { Order.IsShared: false }))
        {
            _nextAsk = null;
            _profile?.Close();
        }

        if (order is null || (order.Fire, order.Again) == _lastAsk || isPrivate || !(isInteractive || order.IsShared))
        {
            return;
        }

        _lastAsk = (order.Fire, order.Again);
        if (_profile is not { } open)
        {
            Show(order, company);
        }
        else if (open.Order.What == order.What && open.Order.WasClosed == order.WasClosed)
        {
            // It says so already.
        }
        else if (open.IsAsking)
        {
            _nextAsk = (order, company);
        }
        else
        {
            _nextAsk = null;
            open.Close();
            Show(order, company);
        }
    }

    public void AppIsBlocked(string app)
    {
        _blocked?.Close();
        var window = _blocked = new AppBlockedWindow(app);
        window.FormClosed += (_, _) => _blocked = _blocked == window ? null : _blocked;
        window.Show();
    }

    public void Dispose()
    {
        (_next, _nextAsk) = (null, null);
        _warning?.Close();
        _blocked?.Close();
        _profile?.Close();
    }

    private void Show(AskOrder order, string? company)
    {
        if (!order.WasClosed && !answered.MayShow(order.What))
        {
            return;
        }

        var under = new Form?[] { _warning, _blocked }.Max(w => w is null ? 0 : w.Height + 8);
        var window = _profile = new ProfileWindow(
            order, company,
            asks: why => answer(new WarnAnswer(order.Fire, why, Ask: true)),
            close: () =>
            {
                if (!order.WasClosed)
                {
                    close(order.What);
                }
            },
            above: under);
        window.FormClosed += (_, _) =>
        {
            _profile = _profile == window ? null : _profile;
            if (window.IsAnswered)
            {
                answered.Answer(order.What);
            }

            if (_nextAsk is { } next)
            {
                _nextAsk = null;
                Show(next.Order, next.Company);
            }
        };
        window.Show();
    }

    private void Show(WarnOrder order)
    {
        var window = _warning = new WarnWindow(order.What, reason => answer(new WarnAnswer(order.Fire, reason)));
        window.FormClosed += (_, _) =>
        {
            _warning = _warning == window ? null : _warning;
            if (_next is { } next)
            {
                _next = null;
                Show(next);
            }
        };
        window.Show();
    }
}
