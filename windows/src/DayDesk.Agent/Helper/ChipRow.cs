using System.ComponentModel;

namespace DayDesk.Agent.Helper;

/// <summary>The prototype's chips, of which one is on. They go on in a new line where the next one doesn't fit.</summary>
internal sealed class ChipRow : Panel, IField
{
    private const int Between = 8;

    private readonly List<ConsoleChip> _chips;
    private float _zoom = 1;

    public ChipRow(Look look, IEnumerable<string> names)
    {
        BackColor = look.SurfaceRaised;
        _chips = [.. names.Select(name => new ConsoleChip(look) { Text = name })];
        foreach (var chip in _chips)
        {
            chip.Click += (_, _) =>
            {
                _chips.ForEach(c => c.IsPicked = c == chip);
                Picked?.Invoke(this, EventArgs.Empty);
            };
            Controls.Add(chip);
        }
    }

    public event EventHandler? Picked;

    /// <summary>Its place in the row, or null.</summary>
    public int? PickedNow => _chips.FindIndex(c => c.IsPicked) is >= 0 and var at ? at : null;

    public Control Control => this;

    public int HeightFor(int width) => Lay(width, isPlacing: false);

    public void Rescale(float zoom)
    {
        _zoom = zoom;
        _chips.ForEach(c => c.Rescale(zoom));
    }

    protected override void OnSizeChanged(EventArgs e)
    {
        base.OnSizeChanged(e);
        Lay(Width, isPlacing: true);
    }

    private int Lay(int width, bool isPlacing)
    {
        var (x, y, between, high) = (0, 0, (int)Math.Round(Between * _zoom), 0);
        foreach (var chip in _chips)
        {
            if (x > 0 && x + chip.Width > width)
            {
                (x, y) = (0, y + chip.Height + between);
            }

            if (isPlacing)
            {
                chip.Location = new Point(x, y);
            }

            x += chip.Width + between;
            high = y + chip.Height;
        }

        return high;
    }
}

/// <summary>A thin border and small words. The one that is on has the accent's border and its wash.</summary>
internal sealed class ConsoleChip : Button
{
    private readonly Look _look;
    private float _zoom = 1;

    public ConsoleChip(Look look)
    {
        _look = look;
        SetStyle(ControlStyles.UserPaint | ControlStyles.AllPaintingInWmPaint | ControlStyles.OptimizedDoubleBuffer, true);
        UseMnemonic = false;
        BackColor = look.SurfaceRaised;
        Cursor = Cursors.Hand;
    }

    [DesignerSerializationVisibility(DesignerSerializationVisibility.Hidden)]
    public bool IsPicked
    {
        get;
        set
        {
            if (field != value)
            {
                field = value;
                Invalidate();
                AccessibilityNotifyClients(AccessibleEvents.StateChange, -1);
            }
        }
    }

    public void Rescale(float zoom)
    {
        _zoom = zoom;
        Font = Typeface.SemiBold(12 * zoom);
        var text = TextRenderer.MeasureText(Text, Font, Size.Empty, TextFormatFlags.NoPadding | TextFormatFlags.NoPrefix);
        Size = new Size(text.Width + (int)Math.Round(22 * zoom), (int)Math.Round(26 * zoom));
    }

    protected override AccessibleObject CreateAccessibilityInstance() => new Spoken(this);

    protected override void OnPaint(PaintEventArgs pevent)
    {
        var canvas = pevent.Graphics;
        using var fill = new SolidBrush(IsPicked ? _look.AccentWash : _look.Surface);
        using var border = new Pen(IsPicked ? _look.Accent : _look.LineStrong, Math.Max(1, (int)_zoom));
        canvas.FillRectangle(fill, ClientRectangle);
        canvas.DrawRectangle(border, 0, 0, Width - 1, Height - 1);
        TextRenderer.DrawText(
            canvas, Text, Font, ClientRectangle, _look.Ink, TextFormatFlags.HorizontalCenter | TextFormatFlags.VerticalCenter | TextFormatFlags.NoPrefix);
        if (Focused && ShowFocusCues)
        {
            using var ring = new Pen(_look.Ink, Math.Max(1, (int)_zoom));
            canvas.DrawRectangle(ring, 2, 2, Width - 5, Height - 5);
        }
    }

    /// <summary>A screen reader says which one is on.</summary>
    private sealed class Spoken(ConsoleChip chip) : ButtonBaseAccessibleObject(chip)
    {
        public override AccessibleRole Role => AccessibleRole.RadioButton;

        public override string DefaultAction => "Check";

        public override AccessibleStates State => base.State | (chip.IsPicked ? AccessibleStates.Checked : AccessibleStates.None);
    }
}
