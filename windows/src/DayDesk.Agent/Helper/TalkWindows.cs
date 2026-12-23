using DayDesk.Agent.Core;

namespace DayDesk.Agent.Helper;

/// <summary>
/// "Alert on your account": what the site says of the person's own day, with a box to say that it is wrong
/// (03-screens.md section 12). It never takes the keyboard by itself.
/// </summary>
internal sealed class AlertWindow : TalkWindow
{
    private readonly Action<string> _dispute;
    private readonly ConsoleBox _why;
    private readonly Button _close;
    private readonly Button _send;

    /// <param name="dispute">Gets what the person wrote.</param>
    public AlertWindow(AlertOrder alert, Action<string> dispute, Look? look = null, float? scale = null)
        : base(AlertWords.Title, look, scale)
    {
        (Alert, _dispute) = (alert.Id, dispute);
        What.Say(new Piece(alert.Title, Bold: true), new Piece(" · " + alert.Text));
        Note.Text = AlertWords.IfWrong;
        _why = AddField(new ConsoleBox(Look, AlertWords.IfWrong, AlertWords.LongestComment, isProse: true, isArea: true, AlertWords.Example), before: 10);
        AddProblem();
        _close = AddButton(AlertWords.Close, primary: false, Close);
        _send = AddButton(AlertWords.SendDispute, primary: true, Send);
        Arrange();
    }

    public Guid Alert { get; }

    public void Render(DisputeState state)
    {
        Show(_why, isWanted: false);
        Show(_close, isWanted: false);
        Show(_send, isWanted: false);
        End(
            state switch { DisputeState.Sent => AlertWords.IsSent, DisputeState.Refused => AlertWords.IsRefused, _ => AlertWords.Waits },
            goesAway: state == DisputeState.Sent);
    }

    protected override void DrawHead(Graphics canvas, RectangleF place) => Look.DrawBell(canvas, Look.ShellInk, place);

    private void Send()
    {
        if (Words.OfCopy(_why.Typed, AlertWords.LongestComment) is not { Length: >= AlertWords.LeastComment } why)
        {
            Say(AlertWords.WriteWhy, isProblem: true);
            _why.TakeKeyboard();
            return;
        }

        _why.Enabled = false;
        _send.Enabled = false;
        Say(AlertWords.Sending, isProblem: false);
        _dispute(why);
    }
}

/// <summary>"Welcome back": what the person was doing while nobody touched the PC. It never takes the keyboard by itself.</summary>
internal sealed class IdleWindow : TalkWindow
{
    private readonly Action<IdleNews> _said;
    private readonly ChipRow _answers;
    private readonly ConsoleBox _note;
    private readonly Button _skip;
    private readonly Button _save;
    private bool _isSaid;

    public IdleWindow(IdleOrder question, Action<IdleNews> said, Look? look = null, float? scale = null)
        : base(AlertWords.WelcomeBack, look, scale)
    {
        (Question, _said) = (question.Id, said);
        What.Say(
            new Piece(AlertWords.YouWereAway), new Piece(question.Took, Bold: true, Mono: true), new Piece(" ("), new Piece(question.Between, Mono: true),
            new Piece(AlertWords.WhatWereYouDoing));
        _answers = AddField(new ChipRow(Look, AlertWords.Answers.Select(a => a.Name)), before: 10);
        _answers.Picked += (_, _) =>
        {
            IsTouched = true;
            Say(string.Empty, isProblem: false);
        };
        _note = AddField(new ConsoleBox(Look, AlertWords.AddNote, AlertWords.LongestNote, isProse: true, hint: AlertWords.AddNote), before: 10);
        _note.Changed += (_, _) => IsTouched = true;
        AddProblem();
        _skip = AddButton(AlertWords.Skip, primary: false, Close);
        _save = AddButton(AlertWords.Save, primary: true, Save);
        AcceptButton = _save;
        FormClosed += (_, _) => Tell(new IdleNews(Question));
        Arrange();
    }

    public Guid Question { get; }

    /// <summary>Whether somebody is answering it, so that no newer one may take its place.</summary>
    public bool IsTouched { get; private set; }

    /// <summary>A newer question takes its place. That is no answer.</summary>
    public void GiveWay()
    {
        _isSaid = true;
        Close();
    }

    protected override void DrawHead(Graphics canvas, RectangleF place) => Look.DrawClock(canvas, Look.ShellInk, place);

    private void Save()
    {
        if (_answers.PickedNow is not { } picked)
        {
            Say(AlertWords.PickOne, isProblem: true);
            return;
        }

        var (answer, name) = AlertWords.Answers[picked];
        Tell(new IdleNews(Question, answer, _note.Typed.Trim() is { Length: > 0 } note ? note : null));
        Show(_answers, isWanted: false);
        Show(_note, isWanted: false);
        Show(_skip, isWanted: false);
        Show(_save, isWanted: false);
        End(AlertWords.SavedAs(name), goesAway: true);
    }

    private void Tell(IdleNews news)
    {
        if (!_isSaid)
        {
            _isSaid = true;
            _said(news);
        }
    }
}

/// <summary>What both have in common: they stand in the middle of the screen and end with one sentence.</summary>
internal abstract class TalkWindow : Popup
{
    /// <summary>As long as the prototype's own short messages stay.</summary>
    private const int GoesAwayAfterMs = 4000;

    private readonly System.Windows.Forms.Timer _goes = new() { Interval = GoesAwayAfterMs };
    private Label? _problem;

    protected TalkWindow(string title, Look? look, float? scale)
        : base(title, width: 340, look, scale)
    {
        What = AddMixedText(before: 12);
        Note = AddText(string.Empty, before: 6, colour: Look.InkMuted);
        ShowInTaskbar = false;
        _goes.Tick += (_, _) => Close();
    }

    protected MixedText What { get; }

    protected Label Note { get; }

    protected override bool ShowWithoutActivation => true;

    protected void AddProblem() => _problem = AddText(string.Empty, before: 6);

    protected void Say(string text, bool isProblem)
    {
        if (_problem is { } line && (line.Text != text || isProblem))
        {
            line.ForeColor = isProblem ? Look.Danger : Look.InkMuted;
            line.Text = text;
            Arrange();
            Announce(line);
        }
    }

    /// <summary>Only this sentence is left, with a button to close it.</summary>
    protected void End(string sentence, bool goesAway)
    {
        What.Say(new Piece(sentence));
        Note.Text = string.Empty;
        _problem?.Text = string.Empty;
        if (AcceptButton is not Button { Text: AlertWords.Ok })
        {
            AcceptButton = AddButton(AlertWords.Ok, primary: true, Close);
        }

        Arrange();
        Announce(What);
        _goes.Enabled = goesAway;
    }

    protected override bool ProcessCmdKey(ref Message msg, Keys keyData)
    {
        if (keyData == Keys.Escape)
        {
            Close();
            return true;
        }

        return base.ProcessCmdKey(ref msg, keyData);
    }

    protected override void Dispose(bool disposing)
    {
        if (disposing)
        {
            _goes.Dispose();
        }

        base.Dispose(disposing);
    }
}

/// <summary>Shows them one at a time, on the thread of the windows. Whoever comes back is asked first.</summary>
internal sealed class Talk(Action<AlertNews> alert, Action<IdleNews> idle) : IDisposable
{
    private TalkOrders? _orders;
    private AlertWindow? _alert;
    private IdleWindow? _idle;
    private Guid? _lastAlert;
    private Guid? _lastQuestion;
    private DisputeAnswer? _lastAnswer;

    /// <param name="orders">Null while there is nothing to say now, for example because the screen is locked.</param>
    /// <param name="mayTalk">False in Background mode, and where nothing is recorded.</param>
    public void Follow(TalkOrders? orders, bool mayTalk)
    {
        _orders = mayTalk ? orders : null;
        if (!mayTalk)
        {
            _alert?.Close();
            _idle?.GiveWay();
            return;
        }

        if (_alert is { } open && orders?.Answer is { } answer && answer.Alert == open.Alert && answer != _lastAnswer)
        {
            _lastAnswer = answer;
            open.Render(answer.State);
        }

        if (orders?.Alert is { } again && again.Id == _lastAlert)
        {
            // The service missed that it is on the screen, and would offer it for ever.
            alert(new AlertNews(again.Id));
        }

        if (_idle is { IsTouched: false } old && orders?.Idle is { } newer && newer.Id != old.Question)
        {
            old.GiveWay();
        }

        ShowNext();
    }

    public void Dispose()
    {
        _orders = null;
        _alert?.Close();
        _idle?.GiveWay();
    }

    private void ShowNext()
    {
        if (_alert is not null || _idle is not null)
        {
            return;
        }

        if (_orders?.Idle is { } question && question.Id != _lastQuestion)
        {
            _lastQuestion = question.Id;
            _idle = new IdleWindow(question, idle);
            _idle.FormClosed += (_, _) =>
            {
                _idle = null;
                ShowNext();
            };
            _idle.Show();
        }
        else if (_orders?.Alert is { } next && next.Id != _lastAlert)
        {
            _lastAlert = next.Id;
            _alert = new AlertWindow(next, why => alert(new AlertNews(next.Id, why)));
            _alert.FormClosed += (_, _) =>
            {
                _alert = null;
                ShowNext();
            };
            _alert.Show();
            alert(new AlertNews(next.Id));
        }
    }
}
