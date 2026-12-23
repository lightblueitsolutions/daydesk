using DayDesk.Agent.Core;

namespace DayDesk.Agent.Helper;

/// <summary>One line of the menu. Draw is its small picture.</summary>
internal sealed record TrayLine(string Name, string What, Action<Graphics, Color, RectangleF> Draw, Action Pressed);

/// <summary>The menu of the DayDesk sign in the taskbar, in the look of the prototype. It goes when the person looks elsewhere.</summary>
internal sealed class TrayMenu : Form
{
    private const int Edge = 1;
    private const int HeadHeight = 38;
    private const int LineHeight = 56;
    private const int Wide = 280;

    private readonly Look _look;
    private readonly float _zoom;

    public TrayMenu(IReadOnlyList<TrayLine> lines, Look? look = null, float? scale = null)
    {
        _look = look ?? Look.OfWindows();
        AutoScaleMode = AutoScaleMode.None;
        _zoom = scale ?? DeviceDpi / 96f;
        DoubleBuffered = true;
        Text = "DayDesk";
        BackColor = _look.SurfaceRaised;
        FormBorderStyle = FormBorderStyle.None;
        StartPosition = FormStartPosition.Manual;
        ShowInTaskbar = false;
        TopMost = true;
        KeyPreview = true;
        AccessibleRole = AccessibleRole.MenuPopup;
        ClientSize = new Size(Px(Wide), Px(Edge + HeadHeight + Edge) + (lines.Count * Px(LineHeight)));
        for (var i = 0; i < lines.Count; i++)
        {
            var line = new Line(lines[i], _look, _zoom, isLast: i == lines.Count - 1);
            line.SetBounds(Px(Edge), Px(Edge + HeadHeight) + (i * Px(LineHeight)), ClientSize.Width - (2 * Px(Edge)), Px(LineHeight));
            line.Click += (_, _) =>
            {
                Close();
                line.What.Pressed();
            };
            Controls.Add(line);
        }

        Shown += (_, _) => Activate();
        Deactivate += (_, _) => Close();
    }

    /// <summary>Beside the pointer, and wholly on that screen.</summary>
    public void OpenAt(Point pointer)
    {
        var area = Screen.FromPoint(pointer).WorkingArea;
        Location = new Point(
            Math.Clamp(pointer.X - (Width / 2), area.Left + Px(6), Math.Max(area.Left + Px(6), area.Right - Width - Px(6))),
            Math.Clamp(pointer.Y - Height, area.Top + Px(6), Math.Max(area.Top + Px(6), area.Bottom - Height - Px(6))));
        Show();
    }

    protected override bool ProcessCmdKey(ref Message msg, Keys keyData)
    {
        switch (keyData)
        {
            case Keys.Escape:
                Close();
                return true;
            case Keys.Down or Keys.Up:
                SelectNextControl(ActiveControl, forward: keyData == Keys.Down, tabStopOnly: true, nested: false, wrap: true);
                return true;
            default:
                return base.ProcessCmdKey(ref msg, keyData);
        }
    }

    protected override void OnPaint(PaintEventArgs e)
    {
        base.OnPaint(e);
        using var shell = new SolidBrush(_look.Shell);
        e.Graphics.FillRectangle(shell, 0, 0, Width, Px(Edge + HeadHeight));
        Look.DrawSign(e.Graphics, new RectangleF(Px(Edge + 12), Px(Edge + 11), Px(16), Px(16)));
        using var bold = Typeface.Bold(13 * _zoom);
        TextRenderer.DrawText(
            e.Graphics, Text, bold, new Rectangle(Px(Edge + 12 + 16 + 8), 0, Width, Px(Edge + HeadHeight)), _look.ShellInk,
            TextFormatFlags.VerticalCenter | TextFormatFlags.NoPrefix);
        using var border = new Pen(_look.LineStrong, Px(1)) { Alignment = System.Drawing.Drawing2D.PenAlignment.Inset };
        e.Graphics.DrawRectangle(border, 0, 0, Width - 1, Height - 1);
    }

    private int Px(float pixels) => (int)Math.Round(pixels * _zoom);

    private sealed class Line : Button
    {
        private readonly Look _look;
        private readonly float _zoom;
        private readonly bool _isLast;
        private bool _over;

        public Line(TrayLine what, Look look, float zoom, bool isLast)
        {
            (What, _look, _zoom, _isLast) = (what, look, zoom, isLast);
            SetStyle(ControlStyles.UserPaint | ControlStyles.AllPaintingInWmPaint | ControlStyles.OptimizedDoubleBuffer, true);
            Text = what.Name;
            AccessibleRole = AccessibleRole.MenuItem;
            AccessibleDescription = what.What;
            UseMnemonic = false;
            Cursor = Cursors.Hand;
        }

        public TrayLine What { get; }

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
            const TextFormatFlags flags = TextFormatFlags.NoPadding | TextFormatFlags.NoPrefix | TextFormatFlags.EndEllipsis;
            var canvas = pevent.Graphics;
            using var back = new SolidBrush(_over ? _look.SurfaceSunken : _look.SurfaceRaised);
            canvas.FillRectangle(back, ClientRectangle);
            What.Draw(canvas, _look.Ink, new RectangleF(Px(12), Px(10), Px(14), Px(14)));
            using var name = Typeface.SemiBold(13 * _zoom);
            using var what = Typeface.Regular(12 * _zoom);
            var (left, room) = (Px(12 + 14 + 12), Width - Px(12 + 14 + 12 + 12));
            TextRenderer.DrawText(canvas, What.Name, name, new Rectangle(left, Px(9), room, Px(20)), _look.Ink, flags | TextFormatFlags.VerticalCenter);
            TextRenderer.DrawText(canvas, What.What, what, new Rectangle(left, Px(30), room, Px(16)), _look.InkMuted, flags | TextFormatFlags.VerticalCenter);
            if (!_isLast)
            {
                using var line = new Pen(_look.Line, Px(1));
                canvas.DrawLine(line, 0, Height - 1, Width, Height - 1);
            }

            if (Focused && ShowFocusCues)
            {
                using var ring = new Pen(_look.Ink, Math.Max(1, (int)_zoom));
                canvas.DrawRectangle(ring, 2, 2, Width - 5, Height - 5);
            }
        }

        private int Px(float pixels) => (int)Math.Round(pixels * _zoom);
    }
}
