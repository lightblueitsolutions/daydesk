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
    Color ShellInk, Color Ink, Color InkMuted, Color Line, Color LineStrong, Color ControlBorder, Color Danger)
{
    public static readonly Look Light = new(
        Accent: Hex(0xB04F27), AccentHover: Hex(0x973F1B), OnAccent: Hex(0xFFFFFF), Surface: Hex(0xFFFFFF),
        SurfaceRaised: Hex(0xFFFFFF), SurfaceSunken: Hex(0xF4F5F6), Shell: Hex(0x15191C), ShellInk: Hex(0xE6EAED),
        Ink: Hex(0x121519), InkMuted: Hex(0x48525A), Line: Hex(0xDADEE1), LineStrong: Hex(0xC3CACF),
        ControlBorder: Hex(0xA7B0B6), Danger: Hex(0xBE2638));

    public static readonly Look Dark = new(
        Accent: Hex(0xE2804F), AccentHover: Hex(0xEC9468), OnAccent: Hex(0x1D1B19), Surface: Hex(0x121518),
        SurfaceRaised: Hex(0x191D21), SurfaceSunken: Hex(0x0E1113), Shell: Hex(0x050607), ShellInk: Hex(0xE6EAED),
        Ink: Hex(0xE7EBEE), InkMuted: Hex(0x9BA6AE), Line: Hex(0x22292E), LineStrong: Hex(0x2F383F),
        ControlBorder: Hex(0x46515A), Danger: Hex(0xF2707F));

    /// <summary>Light or dark, as this person chose for Windows' apps.</summary>
    public static Look OfWindows()
    {
        using var key = Registry.CurrentUser.OpenSubKey(@"Software\Microsoft\Windows\CurrentVersion\Themes\Personalize");
        return key?.GetValue("AppsUseLightTheme") is 0 ? Dark : Light;
    }

    /// <summary>The prototype's "shield" from its icon set, on its grid of 24 by 24.</summary>
    public static void DrawShield(Graphics canvas, Color colour, RectangleF place)
    {
        using var shape = new GraphicsPath();
        shape.AddBezier(12, 22, 12, 22, 20, 18, 20, 12);
        shape.AddLines([new PointF(20, 12), new PointF(20, 5), new PointF(12, 2), new PointF(4, 5), new PointF(4, 12)]);
        shape.AddBezier(4, 12, 4, 18, 12, 22, 12, 22);
        shape.CloseFigure();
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
    public static Font Mono(float pixels) => new("Consolas", pixels, FontStyle.Regular, GraphicsUnit.Pixel);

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
