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

    private readonly int _width;
    private readonly List<(Control Control, int Before)> _parts = [];
    private readonly List<Button> _buttons = [];

    protected Popup(string title, int width, Look? look = null, float? scale = null)
    {
        _width = width;
        Look = look ?? Look.OfWindows();
        Zoom = scale ?? DeviceDpi / 96f;
        AutoScaleMode = AutoScaleMode.None;
        DoubleBuffered = true;
        Text = title;
        BackColor = Look.SurfaceRaised;
        ForeColor = Look.Ink;
        FormBorderStyle = FormBorderStyle.None;
        StartPosition = FormStartPosition.CenterScreen;
        MaximizeBox = MinimizeBox = false;
        KeyPreview = true;
        Font = Typeface.Regular(13 * Zoom);
    }

    protected Look Look { get; }

    protected float Zoom { get; }

    protected Label AddText(string text, int before = 8, bool bold = false, Color? colour = null, bool indented = false)
    {
        var label = new Label
        {
            Text = text,
            Font = bold ? Typeface.SemiBold(13 * Zoom) : Font,
            ForeColor = colour ?? Look.Ink,
            BackColor = Look.SurfaceRaised,
            UseMnemonic = false,
            UseCompatibleTextRendering = false,
            Padding = Padding.Empty,
            Tag = indented,
        };
        Add(label, before);
        return label;
    }

    protected void Add(Control control, int before)
    {
        _parts.Add((control, before));
        Controls.Add(control);
    }

    protected Button AddButton(string text, bool primary, Action pressed)
    {
        var button = new ConsoleButton(Look, primary, Zoom) { Text = text };
        button.Click += (_, _) => pressed();
        _buttons.Add(button);
        Controls.Add(button);
        return button;
    }

    /// <summary>Puts everything in its place. Call it again after a text changed.</summary>
    protected void Arrange()
    {
        SuspendLayout();
        var width = Px(_width);
        var y = Px(Edge + HeadHeight);
        foreach (var (control, before) in _parts)
        {
            if (control is Label { Text.Length: 0 })
            {
                control.Visible = false;
                continue;
            }

            control.Visible = true;
            var left = Px(Edge + Side + (control is Label { Tag: true } ? 14 : 0));
            var room = width - left - Px(Edge + Side);
            y += Px(before);
            var height = control is Label label
                ? TextRenderer.MeasureText(label.Text, label.Font, new Size(room, 0), TextFormatFlags.WordBreak | TextFormatFlags.NoPrefix).Height
                : control.Height;
            control.SetBounds(left, y, room, height);
            y += height;
        }

        y += Px(Side);
        ClientSize = new Size(width, y + Px(FootHeight + Edge));
        var right = width - Px(Edge + Side);
        foreach (var button in Enumerable.Reverse(_buttons))
        {
            right -= button.Width;
            button.Location = new Point(right, y + ((Px(FootHeight) - button.Height) / 2));
            right -= Px(8);
        }

        ResumeLayout();
        Invalidate();
    }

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
        Look.DrawShield(canvas, Look.ShellInk, new RectangleF(Px(Edge + Side), Px(Edge + 12), Px(14), Px(14)));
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
        const int hitTest = 0x84;
        const int onContents = 1;
        const int onTitle = 2;
        base.WndProc(ref m);
        if (m.Msg == hitTest && m.Result == onContents
            && PointToClient(new Point(unchecked((int)(long)m.LParam))).Y < Px(Edge + HeadHeight))
        {
            m.Result = onTitle;
        }
    }
}

/// <summary>The prototype's button: square corners, a thin border, and a ring when the keyboard is on it.</summary>
internal sealed class ConsoleButton : Button
{
    private readonly Look _look;
    private readonly bool _primary;
    private readonly float _zoom;
    private bool _over;

    public ConsoleButton(Look look, bool primary, float zoom)
    {
        (_look, _primary, _zoom) = (look, primary, zoom);
        SetStyle(ControlStyles.UserPaint | ControlStyles.AllPaintingInWmPaint | ControlStyles.OptimizedDoubleBuffer, true);
        Font = primary ? Typeface.Bold(12 * zoom) : Typeface.SemiBold(12 * zoom);
        UseMnemonic = false;
        BackColor = look.SurfaceSunken;
        Cursor = Cursors.Hand;
    }

    protected override void OnTextChanged(EventArgs e)
    {
        base.OnTextChanged(e);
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
        using var fill = new SolidBrush(back);
        using var border = new Pen(_primary ? _look.Accent : _look.LineStrong, Math.Max(1, (int)_zoom));
        canvas.FillRectangle(fill, ClientRectangle);
        canvas.DrawRectangle(border, 0, 0, Width - 1, Height - 1);
        var ink = _primary ? _look.OnAccent : _look.Ink;
        TextRenderer.DrawText(
            canvas, Text, Font, ClientRectangle, Enabled ? ink : _look.InkMuted,
            TextFormatFlags.HorizontalCenter | TextFormatFlags.VerticalCenter | TextFormatFlags.NoPrefix);
        if (Focused && ShowFocusCues)
        {
            using var ring = new Pen(ink, Math.Max(1, (int)_zoom));
            canvas.DrawRectangle(ring, 2, 2, Width - 5, Height - 5);
        }
    }
}
