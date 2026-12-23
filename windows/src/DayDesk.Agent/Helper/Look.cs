using System.Drawing.Drawing2D;
using System.Drawing.Text;
using System.Runtime.InteropServices;
using Microsoft.Win32;

namespace DayDesk.Agent.Helper;

/// <summary>
/// The Console colours that the windows on the PC use, copied from prototype/src/tokens.css.
/// A test compares them with that file.
/// </summary>
internal sealed record Look(
    Color Accent, Color AccentHover, Color OnAccent, Color Surface, Color SurfaceRaised, Color SurfaceSunken, Color Shell,
    Color ShellInk, Color Ink, Color InkMuted, Color InkSubtle, Color Line, Color LineStrong, Color ControlBorder, Color Danger, Color AccentWash)
{
    public static readonly Look Light = new(
        Accent: Hex(0xB04F27), AccentHover: Hex(0x973F1B), OnAccent: Hex(0xFFFFFF), Surface: Hex(0xFFFFFF),
        SurfaceRaised: Hex(0xFFFFFF), SurfaceSunken: Hex(0xF4F5F6), Shell: Hex(0x15191C), ShellInk: Hex(0xE6EAED),
        Ink: Hex(0x121519), InkMuted: Hex(0x48525A), InkSubtle: Hex(0x5F6A73), Line: Hex(0xDADEE1), LineStrong: Hex(0xC3CACF),
        ControlBorder: Hex(0xA7B0B6), Danger: Hex(0xBE2638), AccentWash: Hex(0xFBEFE7));

    public static readonly Look Dark = new(
        Accent: Hex(0xE2804F), AccentHover: Hex(0xEC9468), OnAccent: Hex(0x1D1B19), Surface: Hex(0x121518),
        SurfaceRaised: Hex(0x191D21), SurfaceSunken: Hex(0x0E1113), Shell: Hex(0x050607), ShellInk: Hex(0xE6EAED),
        Ink: Hex(0xE7EBEE), InkMuted: Hex(0x9BA6AE), InkSubtle: Hex(0x7E8991), Line: Hex(0x22292E), LineStrong: Hex(0x2F383F),
        ControlBorder: Hex(0x46515A), Danger: Hex(0xF2707F), AccentWash: Hex(0x3A2418));

    /// <summary>Light or dark, as this person chose for Windows' apps.</summary>
    public static Look OfWindows()
    {
        using var key = Registry.CurrentUser.OpenSubKey(@"Software\Microsoft\Windows\CurrentVersion\Themes\Personalize");
        return key?.GetValue("AppsUseLightTheme") is 0 ? Dark : Light;
    }

    /// <summary>The prototype's "shield" from its icon set, on its grid of 24 by 24.</summary>
    public static void DrawShield(Graphics canvas, Color colour, RectangleF place) => Draw(canvas, colour, place, shape =>
    {
        shape.AddBezier(12, 22, 12, 22, 20, 18, 20, 12);
        shape.AddLines([new PointF(20, 12), new PointF(20, 5), new PointF(12, 2), new PointF(4, 5), new PointF(4, 12)]);
        shape.AddBezier(4, 12, 4, 18, 12, 22, 12, 22);
        shape.CloseFigure();
    });

    /// <summary>The prototype's "eye-off".</summary>
    public static void DrawEyeOff(Graphics canvas, Color colour, RectangleF place) => Draw(canvas, colour, place, shape =>
    {
        shape.AddBezier(2, 12, 2, 12, 5, 5, 12, 5);
        shape.AddArc(2.2f, 5, 19.6f, 19.6f, -90, 30.7f);
        shape.StartFigure();
        shape.AddBezier(22, 12, 22, 12, 19, 19, 12, 19);
        shape.AddArc(2.2f, -0.6f, 19.6f, 19.6f, 90, 30.7f);
        shape.StartFigure();
        shape.AddLine(2, 2, 22, 22);
    });

    /// <summary>The prototype's "board".</summary>
    public static void DrawBoard(Graphics canvas, Color colour, RectangleF place) => Draw(canvas, colour, place, shape =>
    {
        AddBox(shape, 3, 3, 18, 2);
        foreach (var (x, to) in new[] { (8, 14), (12, 11), (16, 16) })
        {
            shape.StartFigure();
            shape.AddLine(x, 7, x, to);
        }
    });

    /// <summary>The prototype's "clock".</summary>
    public static void DrawClock(Graphics canvas, Color colour, RectangleF place) => Draw(canvas, colour, place, shape =>
    {
        shape.AddEllipse(2, 2, 20, 20);
        shape.StartFigure();
        shape.AddLines([new PointF(12, 6), new PointF(12, 12), new PointF(16, 14)]);
    });

    /// <summary>The prototype's "bell".</summary>
    public static void DrawBell(Graphics canvas, Color colour, RectangleF place) => Draw(canvas, colour, place, shape =>
    {
        shape.AddBezier(3, 17, 3, 17, 6, 15, 6, 8);
        shape.AddArc(6, 2, 12, 12, 180, 180);
        shape.AddBezier(18, 8, 18, 15, 21, 17, 21, 17);
        shape.CloseFigure();
        shape.AddArc(10.05f, 18.1f, 3.9f, 3.9f, 150, -120);
    });

    /// <summary>DayDesk's own sign, on its grid of 64 by 64. It has the same colours in light and dark.</summary>
    public static void DrawSign(Graphics canvas, RectangleF place)
    {
        var before = canvas.Save();
        canvas.SmoothingMode = SmoothingMode.AntiAlias;
        canvas.TranslateTransform(place.X, place.Y);
        canvas.ScaleTransform(place.Width / 64, place.Height / 64);
        using var paper = new SolidBrush(Hex(0xF6F4F0));
        using var ink = new SolidBrush(Hex(0x24211E));
        using var sun = new SolidBrush(Hex(0xB04F27));
        Fill(paper, 0, 0, 64, 15);
        Fill(ink, 14, 14, 16, 3.5f);
        Fill(ink, 14, 34, 16, 3.5f);
        Fill(ink, 34, 34, 16, 3.5f);
        using var quarter = new GraphicsPath();
        quarter.AddLine(34, 30, 34, 14);
        quarter.AddArc(18, 14, 32, 32, -90, 90);
        quarter.CloseFigure();
        canvas.FillPath(sun, quarter);
        canvas.Restore(before);

        void Fill(Brush brush, float x, float y, float size, float round)
        {
            using var box = new GraphicsPath();
            AddBox(box, x, y, size, round);
            canvas.FillPath(brush, box);
        }
    }

    private static void AddBox(GraphicsPath shape, float x, float y, float size, float round)
    {
        var (across, end) = (round * 2, size - (round * 2));
        shape.AddArc(x, y, across, across, 180, 90);
        shape.AddArc(x + end, y, across, across, 270, 90);
        shape.AddArc(x + end, y + end, across, across, 0, 90);
        shape.AddArc(x, y + end, across, across, 90, 90);
        shape.CloseFigure();
    }

    private static void Draw(Graphics canvas, Color colour, RectangleF place, Action<GraphicsPath> make)
    {
        using var shape = new GraphicsPath();
        make(shape);
        var before = canvas.Save();
        canvas.SmoothingMode = SmoothingMode.AntiAlias;
        canvas.TranslateTransform(place.X, place.Y);
        canvas.ScaleTransform(place.Width / 24, place.Height / 24);
        using var pen = new Pen(colour, 2) { LineJoin = LineJoin.Round };
        canvas.DrawPath(pen, shape);
        canvas.Restore(before);
    }

    private static Color Hex(int value) => Color.FromArgb(0xFF, Color.FromArgb(value));
}

/// <summary>Source Sans 3, which the product uses everywhere. It travels inside the program.</summary>
internal static partial class Typeface
{
    private static readonly PrivateFontCollection Families = Load();

    /// <summary>Sizes are pixels of the prototype, times the scale of the screen.</summary>
    public static Font Regular(float pixels) => new(Family("Source Sans 3"), pixels, FontStyle.Regular, GraphicsUnit.Pixel);

    public static Font SemiBold(float pixels) => new(Family("Source Sans 3 Semibold"), pixels, FontStyle.Regular, GraphicsUnit.Pixel);

    public static Font Bold(float pixels) => new(Family("Source Sans 3"), pixels, FontStyle.Bold, GraphicsUnit.Pixel);

    /// <summary>For numbers and codes: the one of the prototype's list that every Windows has.</summary>
    public static Font Mono(float pixels, bool bold = false) => new("Consolas", pixels, bold ? FontStyle.Bold : FontStyle.Regular, GraphicsUnit.Pixel);

    private static FontFamily Family(string name) =>
        Array.Find(Families.Families, f => string.Equals(f.Name, name, StringComparison.OrdinalIgnoreCase)) ?? SystemFonts.MessageBoxFont!.FontFamily;

    private static PrivateFontCollection Load()
    {
        var collection = new PrivateFontCollection();
        foreach (var file in new[] { "Regular", "Semibold", "Bold" })
        {
            using var font = typeof(Typeface).Assembly.GetManifestResourceStream($"SourceSans3-{file}.ttf")!;

            // Windows reads from this memory for as long as the program runs, so it is never freed.
            var size = (int)font.Length;
            var memory = Marshal.AllocHGlobal(size);
            var bytes = new byte[size];
            font.ReadExactly(bytes);
            Marshal.Copy(bytes, 0, memory, size);
            collection.AddMemoryFont(memory, size);

            // Windows' text drawing keeps a list of its own.
            _ = AddFontMemResourceEx(memory, size, 0, out _);
        }

        return collection;
    }

    [LibraryImport("gdi32.dll")]
    private static partial nint AddFontMemResourceEx(nint font, int size, nint reserved, out int count);
}
