using System.Diagnostics;
using DayDesk.Agent.Core;

namespace DayDesk.Agent.Helper;

internal enum UninstallEnd
{
    /// <summary>The person closed the window, or the removal was not approved.</summary>
    Closed,
    Removed,

    /// <summary>The PC belongs to no company, so nobody has to approve.</summary>
    Free,
}

/// <summary>
/// The uninstall window, the same in both modes (03-screens.md section 12). It only shows what the service says.
/// </summary>
internal sealed class UninstallWindow : Popup
{
    private static readonly TimeSpan AskEvery = TimeSpan.FromSeconds(1.5);

    /// <summary>From the end of the service until its files have gone. It takes seconds.</summary>
    private static readonly TimeSpan LongestEnd = TimeSpan.FromMinutes(3);

    private readonly Func<RemovalAsk, Task<RemovalNews?>> _ask;
    private readonly Func<bool> _isGone;
    private readonly System.Windows.Forms.Timer _again = new() { Interval = (int)AskEvery.TotalMilliseconds };
    private readonly Label _text;
    private readonly ConsoleBox _approver;
    private readonly ConsoleBox _code;
    private readonly Label _problem;
    private readonly Label _note;
    private readonly Button _cancel;
    private readonly Button _send;
    private readonly Button _uninstall;
    private RemovalNews _now = new(RemovalStep.Approver);
    private bool _isAsking;
    private RemovalAsk? _next;
    private long? _silentSince;

    /// <param name="ask">Answers with null when the service doesn't answer any more.</param>
    /// <param name="isGone">Whether the program has gone from the PC.</param>
    public UninstallWindow(Func<RemovalAsk, Task<RemovalNews?>> ask, Func<bool> isGone, Look? look = null, float? scale = null)
        : base(RemovalWords.Title, width: 380, look, scale)
    {
        (_ask, _isGone) = (ask, isGone);
        _text = AddText(string.Empty, before: 12);
        _approver = AddBox(RemovalWords.ApproverBox, longest: 8);
        _code = AddBox(RemovalWords.CodeBox, longest: 6);
        _problem = AddText(string.Empty, before: 8, colour: Look.Danger);
        _note = AddText(string.Empty, before: 6, colour: Look.InkMuted);
        _cancel = AddButton(RemovalWords.Cancel, primary: false, Close);
        _send = AddButton(RemovalWords.SendCode, primary: true, () => _ = AskAsync(new RemovalAsk(Approver: _approver.Typed)));
        _uninstall = AddButton(RemovalWords.Uninstall, primary: true, () => _ = AskAsync(new RemovalAsk(Code: _code.Typed)));
        CancelButton = _cancel;
        _again.Tick += (_, _) => _ = AskAsync(new RemovalAsk());
        Shown += (_, _) =>
        {
            Activate();
            _again.Start();
        };
        ShowInTaskbar = true;
        Render(_now);
    }

    public UninstallEnd End { get; private set; }

    /// <summary>Opens the window and comes back when it has closed. Null when the service doesn't answer.</summary>
    public static UninstallEnd? Ask(Func<bool> isGone)
    {
        using var pipe = Task.Run(() => RemovalPipe.ConnectAsync(TimeSpan.FromSeconds(10))).GetAwaiter().GetResult();
        if (pipe is null)
        {
            return null;
        }

        // A folder in which a program works can't be deleted.
        Environment.CurrentDirectory = Environment.SystemDirectory;
        var frames = new Frames(pipe);
        ApplicationConfiguration.Initialize();
        using var window = new UninstallWindow(
            ask => RemovalPipe.AskAsync(frames, ask), isGone);
        Application.Run(window);
        return window.End;
    }

    protected override void Dispose(bool disposing)
    {
        if (disposing)
        {
            _again.Dispose();
        }

        base.Dispose(disposing);
    }

    /// <summary>One question at a time. A press while one is on its way comes right after it.</summary>
    internal async Task AskAsync(RemovalAsk ask)
    {
        if (_isAsking)
        {
            _next = ask == new RemovalAsk() ? _next : ask;
            return;
        }

        _isAsking = true;
        try
        {
            var byPerson = ask != new RemovalAsk();
            _send.Enabled = _uninstall.Enabled = !byPerson;
            var news = await _ask(ask);
            _send.Enabled = _uninstall.Enabled = true;
            if (IsDisposed)
            {
                return;
            }

            if (_now.Step == RemovalStep.Removing || news?.Step == RemovalStep.Free)
            {
                Follow(news);
            }
            else if (news is null)
            {
                SayThatItDoesNotRun();
            }
            else if (news != _now || byPerson)
            {
                Render(news);
            }
        }
        finally
        {
            _isAsking = false;
        }

        if (_next is { } next && !IsDisposed)
        {
            _next = null;
            await AskAsync(next);
        }
    }

    private void SayThatItDoesNotRun()
    {
        _problem.Text = RemovalWords.NotRunning;
        Arrange();
        Announce(_problem);
    }

    private void Follow(RemovalNews? news)
    {
        if (news?.Step == RemovalStep.Free)
        {
            End = UninstallEnd.Free;
            Close();
        }
        else if (_isGone())
        {
            End = UninstallEnd.Removed;
            Close();
        }
        else if (news is not null)
        {
            _silentSince = null;
        }
        else if (Stopwatch.GetElapsedTime(_silentSince ??= Stopwatch.GetTimestamp()) > LongestEnd && _problem.Text.Length == 0)
        {
            SayThatItDoesNotRun();
        }
    }

    private void Render(RemovalNews news)
    {
        var isNewStep = news.Step != _now.Step;
        var before = _text.Text;
        _now = news;
        _text.Text = news.Step switch
        {
            RemovalStep.Code => RemovalWords.AskCode,
            RemovalStep.TooMany => RemovalWords.Refused,
            RemovalStep.Removing => RemovalWords.Removing,
            _ => RemovalWords.AskApprover,
        };
        if (news is { Step: RemovalStep.Code, Word: RemovalWord.NotSent })
        {
            _text.Text = RemovalWords.NotSent;
        }

        Show(_approver, news.Step is RemovalStep.Approver);
        Show(_send, news.Step is RemovalStep.Approver);
        Show(_code, news.Step is RemovalStep.Code);
        Show(_uninstall, news.Step is RemovalStep.Code);
        _problem.Text = news.Step is RemovalStep.TooMany || news.Word is RemovalWord.NotSent ? string.Empty : RemovalWords.For(news);
        _note.Text = news.Step is RemovalStep.TooMany ? RemovalWords.TooMany : string.Empty;
        _cancel.Text = news.Step is RemovalStep.TooMany or RemovalStep.Removing ? RemovalWords.Close : RemovalWords.Cancel;
        AcceptButton = news.Step switch
        {
            RemovalStep.Approver => _send,
            RemovalStep.Code => _uninstall,
            _ => _cancel,
        };
        var box = news.Step is RemovalStep.Code ? _code : _approver;
        if (isNewStep)
        {
            box.Clear();
        }

        Arrange();
        if (news.Step is RemovalStep.Approver or RemovalStep.Code)
        {
            box.TakeKeyboard();
        }

        // The keyboard may stay where it was, so nothing else would tell someone who can't see the window.
        if (_text.Text != before)
        {
            Announce(_text);
        }

        Announce(_problem);
        Announce(_note);
    }
}
