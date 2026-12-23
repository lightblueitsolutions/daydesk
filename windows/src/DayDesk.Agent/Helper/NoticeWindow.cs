using DayDesk.Agent.Core;

namespace DayDesk.Agent.Helper;

/// <summary>
/// The one-time monitoring notice (06-build-plan.md DC-3). It stays in front until the person
/// confirms it, and nothing is captured before that.
/// </summary>
internal sealed class NoticeWindow : Popup
{
    private readonly Action _confirmed;
    private bool _mayClose;

    public NoticeWindow(NoticeOrder notice, Action confirmed, Look? look = null, float? scale = null)
        : base(NoticeWords.Title, width: 480, look, scale)
    {
        Notice = notice;
        _confirmed = confirmed;
        TopMost = true;
        AddText(NoticeWords.Opening(notice), before: 12, bold: true);
        AddText(NoticeWords.ListOpening(notice), before: 10);
        foreach (var line in NoticeWords.Recorded)
        {
            AddText("•  " + line, before: 4, indented: true);
        }

        AddText(NoticeWords.LiveView, before: 10);
        AddText(NoticeWords.Responsible(notice), before: 10);
        AddText(NoticeWords.Listed, before: 10, colour: Look.InkMuted);
        AcceptButton = AddButton(NoticeWords.Confirm, primary: true, Confirm);
        Arrange();
    }

    public NoticeOrder Notice { get; }

    /// <summary>Takes the window away when the notice isn't asked for any more.</summary>
    public void TakeAway()
    {
        _mayClose = true;
        Close();
    }

    protected override void OnFormClosing(FormClosingEventArgs e)
    {
        // Alt+F4 doesn't confirm anything. Signing out and shutting down go on.
        e.Cancel = !_mayClose && e.CloseReason == CloseReason.UserClosing;
        base.OnFormClosing(e);
    }

    private void Confirm()
    {
        TakeAway();
        _confirmed();
    }
}
