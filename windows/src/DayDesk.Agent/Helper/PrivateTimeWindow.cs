using DayDesk.Agent.Core;

namespace DayDesk.Agent.Helper;

/// <summary>
/// Where the person begins and ends Private time (03-screens.md section 12). It shows what the service says. Once
/// Private time has ended it only says so and goes: a button to begin again in the same place would be pressed by accident.
/// </summary>
internal sealed class PrivateTimeWindow : Popup
{
    /// <summary>Start and End take each other's place. The second click of a double-click must not undo the first.</summary>
    private const int NoPressMs = 1000;

    private readonly Action<bool> _want;
    private readonly System.Windows.Forms.Timer _going = new();
    private readonly MixedText _text;
    private readonly Label _note;
    private readonly MixedText _used;
    private readonly Button _close;
    private readonly Button _start;
    private readonly Button _end;
    private readonly Button _ok;
    private bool? _isOn;
    private bool _hasEnded;
    private long _changedAt;

    /// <param name="now">Null when the person may not have Private time.</param>
    /// <param name="want">What the person pressed: begin, or end.</param>
    /// <param name="endedForMs">How long it says that Private time has ended.</param>
    public PrivateTimeWindow(PrivateOrder? now, Action<bool> want, Look? look = null, float? scale = null, int endedForMs = 6000)
        : base(PrivateWords.Title, width: 340, look, scale)
    {
        _want = want;
        _text = AddMixedText(before: 12);
        _note = AddText(string.Empty, before: 6, colour: Look.InkMuted);
        _used = AddMixedText(before: 8);
        _close = AddButton(PrivateWords.Close, primary: false, Close);
        _start = AddButton(PrivateWords.Start, primary: true, () => Press(isOn: true));
        _end = AddButton(PrivateWords.End, primary: true, () => Press(isOn: false));
        _ok = AddButton(PrivateWords.Ok, primary: true, Close);
        _going.Interval = endedForMs;
        _going.Tick += (_, _) => Close();
        TopMost = true;
        ShowInTaskbar = false;
        Render(now);
        Shown += (_, _) => Activate();
    }

    public void Render(PrivateOrder? now)
    {
        if (_isOn is { } was && was != now?.IsOn)
        {
            _changedAt = Environment.TickCount64;
        }

        var endsNow = _isOn == true && now is { IsOn: false };
        _hasEnded = endsNow || (_hasEnded && now is { IsOn: false });
        _going.Enabled = _hasEnded;
        _isOn = now?.IsOn;
        if (now is null)
        {
            _text.Say(new Piece(PrivateWords.NotAvailable));
            _note.Text = PrivateWords.SwitchedOff;
            _used.Say();
        }
        else
        {
            if (now.IsOn)
            {
                _text.Say(new Piece(PrivateWords.IsOn + " ", Bold: true), new Piece(PrivateWords.Nothing));
            }
            else if (_hasEnded)
            {
                _text.Say(new Piece(PrivateWords.HasEnded));
            }
            else
            {
                _text.Say(new Piece(PrivateWords.Off));
            }

            _note.Text = now.IsOn ? PrivateWords.Stays : string.Empty;
            List<Piece> used = [new(PrivateWords.UsedToday), new($"{now.Minutes}m", Bold: true, Mono: true)];
            if (now.Most is { } most)
            {
                used.AddRange([new Piece(PrivateWords.Of), new Piece($"{most}m", Mono: true)]);
                if (now.Minutes > most)
                {
                    used.Add(new Piece(PrivateWords.OverLimit, Colour: Look.Danger));
                }
            }

            _used.Say([.. used]);
        }

        Show(_close, now is not null);
        Show(_start, now is { IsOn: false } && !_hasEnded);
        Show(_end, now is { IsOn: true });
        Show(_ok, now is null);
        AcceptButton = now is null ? _ok : now.IsOn ? _end : _hasEnded ? _close : _start;
        ArrangeUpwards();
        if (endsNow)
        {
            Announce(_text);
        }
    }

    protected override void Dispose(bool disposing)
    {
        if (disposing)
        {
            _going.Dispose();
        }

        base.Dispose(disposing);
    }

    protected override void DrawHead(Graphics canvas, RectangleF place) => Look.DrawEyeOff(canvas, Look.ShellInk, place);

    /// <summary>As in the prototype: above the taskbar, on the right.</summary>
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

    private void Press(bool isOn)
    {
        if (_changedAt == 0 || Environment.TickCount64 - _changedAt >= NoPressMs)
        {
            _want(isOn);
        }
    }
}
