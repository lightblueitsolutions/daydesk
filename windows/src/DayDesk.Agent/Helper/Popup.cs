namespace DayDesk.Agent.Helper;

/// <summary>
/// One small window in the look of the prototype's "On the PC" page: a dark head with the shield,
/// the text, and a foot with the buttons. Its measures are the prototype's, in pixels at 100%.
/// </summary>
internal class Popup : Form
{
    private const int Edge = 1;
    private const int Side = 12;
    private const int HeadHeight = 38;
    private const int FootHeight = 48;
    private const int UnderItsName = 6;

    private readonly int _width;
    private readonly int? _tallest;
    private readonly List<Paragraph> _texts = [];
    private readonly List<ConsoleButton> _buttons = [];
    private readonly HashSet<Control> _away = [];
    private readonly Panel _body = new();

    /// <param name="title">Stands in the head, and is the window's name.</param>
    /// <param name="width">In pixels at 100%.</param>
    /// <param name="look">Light or dark, as Windows is set, when left out.</param>
    /// <param name="scale">As the screen is set when left out.</param>
    /// <param name="tallest">In real pixels. The height of the screen without the taskbar when left out.</param>
    protected Popup(string title, int width, Look? look = null, float? scale = null, int? tallest = null)
    {
        _width = width;
        _tallest = tallest;
        Look = look ?? Look.OfWindows();
        Zoom = scale ?? DeviceDpi / 96f;
        AutoScaleMode = AutoScaleMode.None;
        DoubleBuffered = true;
        Text = title;
        BackColor = Look.SurfaceRaised;
        ForeColor = Look.Ink;
        FormBorderStyle = FormBorderStyle.None;
        StartPosition = FormStartPosition.Manual;
        MaximizeBox = MinimizeBox = false;
        KeyPreview = true;
        AccessibleRole = AccessibleRole.Dialog;
        _body.BackColor = Look.SurfaceRaised;
        Controls.Add(_body);
    }

    protected Look Look { get; }

    protected override CreateParams CreateParams
    {
        get
        {
            const int onTop = 0x00000008; // WS_EX_TOPMOST
            var made = base.CreateParams;
            if (ShowWithoutActivation || TopMost)
            {
                // From the first moment. Windows Forms' own TopMost asks for it later. That takes the keyboard also where it
                // shouldn't, and Windows refuses it to a program that nobody has just clicked on, so the window came up behind others.
                made.ExStyle |= onTop;
            }

            return made;
        }
    }

    protected float Zoom { get; private set; }

    protected Label AddText(string text, int before = 8, bool bold = false, Color? colour = null, bool isPoint = false)
    {
        var label = NewLabel(text, bold, colour);
        _texts.Add(new Paragraph(label, before, bold, isPoint ? NewLabel("•", bold, colour) : null, Field: null));
        return label;
    }

    /// <summary>A text of which some words stand out. Its words come with Say.</summary>
    protected MixedText AddMixedText(int before = 8, Color? colour = null)
    {
        var text = new MixedText();
        Take(text, bold: false, colour);
        _texts.Add(new Paragraph(text, before, Bold: false, Point: null, Field: null));
        text.Rescale(Zoom);
        return text;
    }

    private Label NewLabel(string text, bool bold, Color? colour)
    {
        var label = new Label { Text = text };
        Take(label, bold, colour);
        return label;
    }

    private void Take(Label label, bool bold, Color? colour)
    {
        label.Font = FontOf(bold);
        label.ForeColor = colour ?? Look.Ink;
        label.BackColor = Look.SurfaceRaised;
        label.UseMnemonic = false;
        label.UseCompatibleTextRendering = false;
        label.Padding = Padding.Empty;
        _body.Controls.Add(label);
    }

    /// <summary>The prototype's field: a small label, and a box of 30 pixels under it.</summary>
    /// <param name="isProse">For words. Without it the box is for a number or a code.</param>
    protected ConsoleBox AddBox(string name, int longest, bool isProse = false)
    {
        var label = NewLabel(name, bold: false, Look.InkMuted);
        label.Font = NameFont();
        return AddField(new ConsoleBox(Look, name, longest, isProse), before: 12, label);
    }

    /// <param name="name">A small label above it, or null.</param>
    protected T AddField<T>(T field, int before, Label? name = null)
        where T : IField
    {
        field.Rescale(Zoom);
        _body.Controls.Add(field.Control);
        _texts.Add(new Paragraph(name, before, Bold: false, Point: null, field));
        return field;
    }

    protected Button AddButton(string text, bool primary, Action pressed)
    {
        var button = new ConsoleButton(Look, primary, Zoom) { Text = text };
        button.Click += (_, _) => pressed();
        _buttons.Add(button);
        Controls.Add(button);
        return button;
    }

    /// <summary>A box or a button that this window needs only at times. Call Arrange after it.</summary>
    protected void Show(Control what, bool isWanted)
    {
        // Windows Forms says of everything that it isn't visible until the window is.
        _ = isWanted ? _away.Remove(what) : _away.Add(what);
        what.Visible = isWanted;
    }

    /// <summary>A screen reader says this text now.</summary>
    protected static void Announce(Label text)
    {
        if (text.Text.Length > 0 && text.IsHandleCreated)
        {
            text.LiveSetting = System.Windows.Forms.Automation.AutomationLiveSetting.Assertive;
            text.AccessibilityObject.RaiseLiveRegionChanged();
        }
    }

    /// <summary>Puts everything in its place. Call it again after a text changed.</summary>
    protected void Arrange()
    {
        SuspendLayout();
        _body.SuspendLayout();
        _body.AutoScroll = false;
        _body.AutoScrollPosition = Point.Empty;
        var (width, edge, head, foot) = (Px(_width), Px(Edge), Px(Edge + HeadHeight), Px(FootHeight + Edge));
        var room = (_tallest ?? Screen.FromControl(this).WorkingArea.Height) - head - foot;
        var inside = width - (2 * edge);
        var needed = PlaceTexts(inside);
        if (needed > room)
        {
            needed = PlaceTexts(inside - SystemInformation.VerticalScrollBarWidth);
        }

        var height = Math.Min(needed, room);
        _body.SetBounds(edge, head, inside, height);
        _body.AutoScrollMinSize = new Size(0, needed);
        _body.AutoScroll = needed > room;
        _body.ResumeLayout();

        ClientSize = new Size(width, head + height + foot);
        var right = width - Px(Edge + Side);
        foreach (var button in Enumerable.Reverse(_buttons).Where(b => !_away.Contains(b)))
        {
            right -= button.Width;
            button.Location = new Point(right, head + height + ((Px(FootHeight) - button.Height) / 2));
            right -= Px(8);
        }

        AccessibleDescription = string.Join('\n', _texts.Where(IsWanted).Select(t => t.Label?.Text).OfType<string>());
        ResumeLayout();
        Invalidate();
    }

    /// <summary>For a window that stands on the taskbar: its foot stays where it is.</summary>
    protected void ArrangeUpwards()
    {
        var foot = Bottom;
        Arrange();
        if (IsHandleCreated && Visible)
        {
            Top += foot - Bottom;
        }
    }

    /// <summary>The window came to a screen with another scale, or the scale of this one was changed.</summary>
    internal void Rescale(float scale)
    {
        Zoom = scale;
        foreach (var text in _texts)
        {
            if (text.Label is { } label)
            {
                label.Font = text.Field is null ? FontOf(text.Bold) : NameFont();
                (label as MixedText)?.Rescale(scale);
            }

            if (text.Point is { } point)
            {
                point.Font = FontOf(text.Bold);
            }

            text.Field?.Rescale(scale);
        }

        foreach (var button in _buttons)
        {
            button.Rescale(scale);
        }

        Arrange();
    }

    /// <summary>Windows Forms would place it by the size that it had before its texts were in it.</summary>
    protected override void OnLoad(EventArgs e)
    {
        base.OnLoad(e);
        Location = PlaceOn(Screen.PrimaryScreen!.WorkingArea);
        StayOnScreen();
    }

    /// <summary>In the middle of the screen, when nothing else is said.</summary>
    protected virtual Point PlaceOn(Rectangle area) => new(area.Left + ((area.Width - Width) / 2), area.Top + ((area.Height - Height) / 2));

    /// <summary>The shield, when nothing else is said.</summary>
    protected virtual void DrawHead(Graphics canvas, RectangleF place) => Look.DrawShield(canvas, Look.ShellInk, place);

    protected override void OnDpiChanged(DpiChangedEventArgs e)
    {
        // Windows Forms would only stretch the window and its fonts.
        e.Cancel = true;
        base.OnDpiChanged(e);
        Location = e.SuggestedRectangle.Location;
        Rescale(e.DeviceDpiNew / 96f);
        StayOnScreen();
    }

    /// <summary>The arrows and the page keys move the text when it is longer than the screen.</summary>
    protected override bool ProcessCmdKey(ref Message msg, Keys keyData)
    {
        var step = keyData switch
        {
            Keys.Down => Px(40),
            Keys.Up => -Px(40),
            Keys.PageDown => _body.Height - Px(40),
            Keys.PageUp => Px(40) - _body.Height,
            _ => 0,
        };
        return (step != 0 && ScrollBy(step)) || base.ProcessCmdKey(ref msg, keyData);
    }

    protected override void OnMouseWheel(MouseEventArgs e)
    {
        base.OnMouseWheel(e);
        ScrollBy(-e.Delta);
    }

    private bool ScrollBy(int pixels)
    {
        if (!_body.AutoScroll)
        {
            return false;
        }

        _body.AutoScrollPosition = new Point(0, Math.Max(0, pixels - _body.AutoScrollPosition.Y));
        return true;
    }

    private void StayOnScreen()
    {
        var area = Screen.FromControl(this).WorkingArea;
        Location = new Point(
            Math.Max(area.Left, Math.Min(Left, area.Right - Width)), Math.Max(area.Top, Math.Min(Top, area.Bottom - Height)));
    }

    private Font NameFont() => Typeface.SemiBold(12 * Zoom);

    private Font FontOf(bool bold) => bold ? Typeface.SemiBold(13 * Zoom) : Typeface.Regular(13 * Zoom);

    /// <summary>Answers with the height that the texts take, with the space under them.</summary>
    private int PlaceTexts(int inside)
    {
        var y = 0;
        foreach (var text in _texts)
        {
            var (label, before, _, point, field) = text;
            var isWanted = IsWanted(text);
            label?.Visible = isWanted;
            if (!isWanted)
            {
                continue;
            }

            var left = Px(Side + (point is null ? 0 : 24));
            var room = inside - left - Px(Side);
            y += Px(before);
            if (label is not null)
            {
                var height = (label as MixedText)?.HeightFor(room) ?? TextRenderer.MeasureText(
                    label.Text, label.Font, new Size(room, 0), TextFormatFlags.WordBreak | TextFormatFlags.NoPrefix).Height;
                label.SetBounds(left, y, room, height);
                point?.SetBounds(left - Px(10), y, Px(10), height);
                y += height + (field is null ? 0 : Px(UnderItsName));
            }

            if (field is not null)
            {
                var height = field.HeightFor(room);
                field.Control.SetBounds(left, y, room, height);
                y += height;
            }
        }

        return y + Px(Side);
    }

    /// <summary>A text without words takes no place, and neither does a field that isn't needed now.</summary>
    private bool IsWanted(Paragraph text) => text.Field is { } field ? !_away.Contains(field.Control) : text.Label?.Text.Length > 0;

    protected int Px(float pixels) => (int)Math.Round(pixels * Zoom);

    protected override void OnPaint(PaintEventArgs e)
    {
        base.OnPaint(e);
        var canvas = e.Graphics;
        var (width, height) = (ClientSize.Width, ClientSize.Height);
        using var shell = new SolidBrush(Look.Shell);
        using var sunken = new SolidBrush(Look.SurfaceSunken);
        using var line = new Pen(Look.Line, Px(1));
        using var border = new Pen(Look.LineStrong, Px(1)) { Alignment = System.Drawing.Drawing2D.PenAlignment.Inset };

        canvas.FillRectangle(shell, 0, 0, width, Px(Edge + HeadHeight));
        DrawHead(canvas, new RectangleF(Px(Edge + Side), Px(Edge + 12), Px(14), Px(14)));
        using var bold = Typeface.Bold(13 * Zoom);
        TextRenderer.DrawText(
            canvas, Text, bold, new Rectangle(Px(Edge + Side + 14 + 8), 0, width, Px(Edge + HeadHeight)), Look.ShellInk,
            TextFormatFlags.VerticalCenter | TextFormatFlags.NoPrefix | TextFormatFlags.EndEllipsis);

        var foot = height - Px(FootHeight + Edge);
        canvas.FillRectangle(sunken, 0, foot, width, height - foot);
        canvas.DrawLine(line, 0, foot, width, foot);
        canvas.DrawRectangle(border, 0, 0, width - 1, height - 1);
    }

    /// <summary>The window has no Windows title bar, so its head moves it.</summary>
    protected override void WndProc(ref Message m)
    {
        const int screenChanged = 0x7E;
        const int hitTest = 0x84;
        const int onContents = 1;
        const int onTitle = 2;
        base.WndProc(ref m);
        if (m.Msg == hitTest && m.Result == onContents
            && PointToClient(new Point(unchecked((int)(long)m.LParam))).Y < Px(Edge + HeadHeight))
        {
            m.Result = onTitle;
        }
        else if (m.Msg == screenChanged)
        {
            BeginInvoke(() =>
            {
                Arrange();
                StayOnScreen();
            });
        }
    }

    private sealed record Paragraph(Label? Label, int Before, bool Bold, Label? Point, IField? Field);
}

/// <summary>The prototype's button: square corners, a thin border, and a ring when the keyboard is on it.</summary>
internal sealed class ConsoleButton : Button
{
    private readonly Look _look;
    private readonly bool _primary;
    private float _zoom;
    private bool _over;

    public ConsoleButton(Look look, bool primary, float zoom)
    {
        (_look, _primary) = (look, primary);
        SetStyle(ControlStyles.UserPaint | ControlStyles.AllPaintingInWmPaint | ControlStyles.OptimizedDoubleBuffer, true);
        UseMnemonic = false;
        BackColor = look.SurfaceSunken;
        Cursor = Cursors.Hand;
        Rescale(zoom);
    }

    public void Rescale(float zoom)
    {
        _zoom = zoom;
        Font = _primary ? Typeface.Bold(12 * zoom) : Typeface.SemiBold(12 * zoom);
        FitText();
    }

    protected override void OnTextChanged(EventArgs e)
    {
        base.OnTextChanged(e);
        FitText();
    }

    private void FitText()
    {
        var text = TextRenderer.MeasureText(Text, Font, Size.Empty, TextFormatFlags.NoPadding | TextFormatFlags.NoPrefix);
        Size = new Size(text.Width + (int)(20 * _zoom), (int)Math.Round(26 * _zoom));
    }

    protected override void OnMouseEnter(EventArgs e)
    {
        _over = true;
        Invalidate();
        base.OnMouseEnter(e);
    }

    protected override void OnMouseLeave(EventArgs e)
    {
        _over = false;
        Invalidate();
        base.OnMouseLeave(e);
    }

    protected override void OnPaint(PaintEventArgs pevent)
    {
        var canvas = pevent.Graphics;
        var back = (_primary, _over) switch
        {
            (true, true) => _look.AccentHover,
            (true, false) => _look.Accent,
            (false, true) => _look.SurfaceSunken,
            _ => _look.Surface,
        };
        using var fill = new SolidBrush(Shown(back));
        using var border = new Pen(Shown(_primary ? _look.Accent : _look.LineStrong), Math.Max(1, (int)_zoom));
        canvas.FillRectangle(fill, ClientRectangle);
        canvas.DrawRectangle(border, 0, 0, Width - 1, Height - 1);
        var ink = _primary ? _look.OnAccent : _look.Ink;
        TextRenderer.DrawText(
            canvas, Text, Font, ClientRectangle, Shown(ink),
            TextFormatFlags.HorizontalCenter | TextFormatFlags.VerticalCenter | TextFormatFlags.NoPrefix);
        if (Focused && ShowFocusCues)
        {
            using var ring = new Pen(ink, Math.Max(1, (int)_zoom));
            canvas.DrawRectangle(ring, 2, 2, Width - 5, Height - 5);
        }
    }

    /// <summary>The prototype shows a button that can't be pressed at 45%.</summary>
    private Color Shown(Color colour)
    {
        return Enabled ? colour : Color.FromArgb(Mix(colour.R, BackColor.R), Mix(colour.G, BackColor.G), Mix(colour.B, BackColor.B));

        static int Mix(byte front, byte behind) => (int)Math.Round((front * 0.45) + (behind * 0.55));
    }
}
