namespace DayDesk.Agent.Helper;

/// <summary>The prototype's text field: 30 pixels high, a thin border, and a ring when the keyboard is in it.</summary>
internal sealed class ConsoleBox : Panel
{
    private const int Side = 10;
    private readonly Look _look;
    private readonly TextBox _box;
    private readonly bool _isProse;
    private float _zoom = 1;

    public ConsoleBox(Look look, string name, int longest, bool isProse = false)
    {
        (_look, _isProse) = (look, isProse);
        SetStyle(ControlStyles.UserPaint | ControlStyles.AllPaintingInWmPaint | ControlStyles.OptimizedDoubleBuffer | ControlStyles.ResizeRedraw, true);
        BackColor = look.Surface;
        Cursor = Cursors.IBeam;
        _box = new TextBox
        {
            AccessibleName = name,
            MaxLength = longest,
            BorderStyle = BorderStyle.None,
            BackColor = look.Surface,
            ForeColor = look.Ink,
            ImeMode = isProse ? ImeMode.NoControl : ImeMode.Disable,
        };
        _box.GotFocus += (_, _) => Invalidate();
        _box.LostFocus += (_, _) => Invalidate();
        Click += (_, _) => _box.Focus();
        Controls.Add(_box);
    }

    public string Typed => _box.Text;

    public void TakeKeyboard()
    {
        _box.Focus();
        _box.SelectAll();
    }

    public void Clear() => _box.Clear();

    public void Rescale(float zoom)
    {
        _zoom = zoom;
        _box.Font = _isProse ? Typeface.Regular(13 * zoom) : Typeface.Mono(13 * zoom);
        PlaceBox();
    }

    protected override void OnSizeChanged(EventArgs e)
    {
        base.OnSizeChanged(e);
        PlaceBox();
    }

    protected override void OnPaint(PaintEventArgs e)
    {
        base.OnPaint(e);
        var isIn = _box.Focused;
        using var border = new Pen(isIn ? _look.Accent : _look.ControlBorder, Math.Max(1, (int)((isIn ? 2 : 1) * _zoom)))
        {
            Alignment = System.Drawing.Drawing2D.PenAlignment.Inset,
        };
        e.Graphics.DrawRectangle(border, 0, 0, Width - 1, Height - 1);
    }

    private void PlaceBox()
    {
        var side = (int)(Side * _zoom);
        _box.SetBounds(side, (Height - _box.PreferredHeight) / 2, Math.Max(0, Width - (2 * side)), _box.PreferredHeight);
    }
}
