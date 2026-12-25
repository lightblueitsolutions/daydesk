namespace DayDesk.Agent.Helper;

/// <summary>Something in a window besides words. It says how high it is where it is so wide.</summary>
internal interface IField
{
    Control Control { get; }

    int HeightFor(int width);

    void Rescale(float zoom);
}

/// <summary>
/// The prototype's text field: 30 pixels high, a thin border, and a ring when the keyboard is in it. With several lines it
/// is the prototype's text area.
/// </summary>
internal sealed class ConsoleBox : Panel, IField
{
    private const int Side = 10;
    private const int LineHigh = 30;
    private const int AreaHigh = 72;
    private const int AreaTop = 8;

    /// <summary>What to write in it stands beside the place where writing begins, or nobody would see that place.</summary>
    private const int Beside = 2;
    private readonly Look _look;
    private readonly TextBox _box;
    private readonly bool _isProse;
    private readonly Label? _hint;
    private float _zoom = 1;

    /// <param name="isProse">For words. Without it the box is for a number or a code.</param>
    /// <param name="hint">Stands in it while it is empty.</param>
    public ConsoleBox(Look look, string name, int longest, bool isProse = false, bool isArea = false, string? hint = null)
    {
        (_look, _isProse) = (look, isProse);
        SetStyle(ControlStyles.UserPaint | ControlStyles.AllPaintingInWmPaint | ControlStyles.OptimizedDoubleBuffer | ControlStyles.ResizeRedraw, true);
        BackColor = look.Surface;
        Cursor = Cursors.IBeam;
        _box = new TextBox
        {
            AccessibleName = name,
            MaxLength = longest,
            Multiline = isArea,
            AcceptsReturn = isArea,
            BorderStyle = BorderStyle.None,
            BackColor = look.Surface,
            ForeColor = look.Ink,
            ImeMode = isProse ? ImeMode.NoControl : ImeMode.Disable,
        };
        _box.GotFocus += (_, _) => Invalidate();
        _box.LostFocus += (_, _) => Invalidate();
        Click += (_, _) => _box.Focus();
        Controls.Add(_box);
        if (hint is not null)
        {
            _hint = new Label { Text = hint, BackColor = look.Surface, ForeColor = look.InkSubtle, UseMnemonic = false, Cursor = Cursors.IBeam };
            _hint.Click += (_, _) => _box.Focus();
            _box.TextChanged += (_, _) => _hint.Visible = _box.TextLength == 0;
            Controls.Add(_hint);
            _hint.BringToFront();
        }
    }

    public Control Control => this;

    /// <summary>Called at each change.</summary>
    public event EventHandler Changed
    {
        add => _box.TextChanged += value;
        remove => _box.TextChanged -= value;
    }

    public string Typed => _box.Text;

    /// <summary>
    /// Also in a window that isn't in front yet, because Windows can take a moment for that. Focus alone does nothing then, and
    /// the window came to the front with the keyboard nowhere. What is selected gets it as soon as the window is there.
    /// </summary>
    public void TakeKeyboard()
    {
        _box.Select();
        _box.Focus();
        _box.SelectAll();
    }

    public void Clear() => _box.Clear();

    public int HeightFor(int width) => (int)Math.Round((_box.Multiline ? AreaHigh : LineHigh) * _zoom);

    public void Rescale(float zoom)
    {
        _zoom = zoom;
        _box.Font = _isProse ? Typeface.Regular(13 * zoom) : Typeface.Mono(13 * zoom);
        if (_hint is not null)
        {
            _hint.Font = _box.Font;
        }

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
        var top = _box.Multiline ? (int)(AreaTop * _zoom) : (Height - _box.PreferredHeight) / 2;
        _box.SetBounds(side, top, Math.Max(0, Width - (2 * side)), _box.Multiline ? Math.Max(0, Height - (2 * top)) : _box.PreferredHeight);
        var beside = (int)Math.Ceiling(Beside * _zoom);
        _hint?.SetBounds(side + beside, top, Math.Max(0, _box.Width - beside), _box.Height);
    }
}
