using DayDesk.Agent.Core;

namespace DayDesk.Agent.Helper;

/// <summary>
/// The one-time monitoring notice (06-build-plan.md DC-3). It stays in front until the person
/// confirms it, and nothing is captured before that.
/// </summary>
internal sealed class NoticeWindow : Popup
{
    /// <summary>Long enough that a key meant for another window can't confirm a notice that has just come up.</summary>
    public static readonly TimeSpan ReadFirst = TimeSpan.FromSeconds(3);

    private readonly Action _confirmed;
    private readonly System.Windows.Forms.Timer _wait = new();
    private bool _mayClose;

    public NoticeWindow(NoticeOrder notice, Action confirmed, Look? look = null, float? scale = null, int? tallest = null, TimeSpan? readFirst = null)
        : base(NoticeWords.Title, width: 480, look, scale, tallest)
    {
        Notice = notice;
        _confirmed = confirmed;
        TopMost = true;
        AddText(NoticeWords.Opening(notice), before: 12, bold: true);
        AddText(NoticeWords.ListOpening(notice), before: 10);
        foreach (var line in NoticeWords.Recorded(notice))
        {
            AddText("•  " + line, before: 4, indented: true);
        }

        AddText(NoticeWords.LiveView, before: 10);
        AddText(NoticeWords.Responsible(notice), before: 10);
        AddText(NoticeWords.Listed, before: 10, colour: Look.InkMuted);
        var button = AddButton(NoticeWords.Confirm, primary: true, Confirm);
        AcceptButton = button;
        Arrange();
        if ((readFirst ?? ReadFirst) is { Ticks: > 0 } time)
        {
            button.Enabled = false;
            _wait.Interval = (int)time.TotalMilliseconds;
            _wait.Tick += (_, _) =>
            {
                _wait.Stop();
                button.Enabled = true;
                button.Select();
            };
            Shown += (_, _) => _wait.Start();
        }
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
        // Alt+F4 doesn't confirm anything, nor does another program that asks it to close. Signing out goes on.
        e.Cancel = !_mayClose && e.CloseReason != CloseReason.WindowsShutDown;
        base.OnFormClosing(e);
    }

    protected override void Dispose(bool disposing)
    {
        if (disposing)
        {
            _wait.Dispose();
        }

        base.Dispose(disposing);
    }

    private void Confirm()
    {
        _confirmed();
        TakeAway();
    }
}
