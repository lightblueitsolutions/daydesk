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
        TopMost = true;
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
        TopMost = true;
        ShowInTaskbar = false;
        Arrange();
    }

    protected override bool ShowWithoutActivation => true;

    protected override void DrawHead(Graphics canvas, RectangleF place) => Look.DrawSign(canvas, place);

    protected override Point PlaceOn(Rectangle area) => new(area.Right - Width - Px(12), area.Bottom - Height - Px(12));
}

/// <summary>Shows what rules have to say, one window at a time, on the thread of the windows.</summary>
internal sealed class RuleNotes(Action<WarnAnswer> answer) : IDisposable
{
    private WarnWindow? _warning;
    private WarnOrder? _next;
    private AppBlockedWindow? _blocked;
    private Guid? _last;

    /// <param name="mayShow">False in Background mode. What is still open goes then.</param>
    public void Follow(WarnOrder? order, bool mayShow)
    {
        if (!mayShow)
        {
            Dispose();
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

    public void AppIsBlocked(string app)
    {
        _blocked?.Close();
        var window = _blocked = new AppBlockedWindow(app);
        window.FormClosed += (_, _) => _blocked = _blocked == window ? null : _blocked;
        window.Show();
    }

    public void Dispose()
    {
        _next = null;
        _warning?.Close();
        _blocked?.Close();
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
