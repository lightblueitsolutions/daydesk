using System.Diagnostics;
using System.Runtime.InteropServices.WindowsRuntime;
using DayDesk.Agent.Core;
using SkiaSharp;
using Windows.Globalization;
using Windows.Graphics.Imaging;
using Windows.Media.Ocr;

namespace DayDesk.Agent.Helper;

/// <summary>Reads the text on a picture with Windows' own text reader. Nothing leaves the PC for that.</summary>
internal static class WordReader
{
    /// <summary>One at a time: two would each take twice as long on a small PC.</summary>
    private static readonly SemaphoreSlim Free = new(1);

    /// <summary>Windows takes an 8 for an S in letters of ordinary size. Drawn larger, it reads them right.</summary>
    private const double Larger = 2;

    private static readonly Lazy<OcrEngine?> Engine = new(() =>
        OcrEngine.TryCreateFromUserProfileLanguages() ?? OcrEngine.TryCreateFromLanguage(new Language("en")) ?? OcrEngine.TryCreateFromLanguage(new Language("en-US")));

    /// <summary>
    /// The lines from top to bottom. Null when it couldn't be read in that time, or not at all, for example because
    /// Windows has no reader for any language.
    /// </summary>
    public static IReadOnlyList<string>? LinesOf(SKBitmap picture, TimeSpan longest, double larger = Larger)
    {
        try
        {
            var watch = Stopwatch.StartNew();
            if (Engine.Value is not { } engine || longest <= TimeSpan.Zero || !Free.Wait(longest))
            {
                return null;
            }

            var reading = ReadAsync(engine, picture, larger);
            var left = longest - watch.Elapsed;
            return reading.Wait(left > TimeSpan.Zero ? left : TimeSpan.Zero) ? reading.Result : null;
        }
        catch (Exception)
        {
            // The picture itself is what matters. The site says that its text isn't available.
            return null;
        }
    }

    public static string? TextOf(SKBitmap picture, TimeSpan longest) => LinesOf(picture, longest) is { } lines ? Words.OfLines(lines) : null;

    /// <summary>It goes on by itself when nobody waits any more. The picture is copied before the first wait.</summary>
    private static async Task<IReadOnlyList<string>?> ReadAsync(OcrEngine engine, SKBitmap picture, double larger)
    {
        try
        {
            var scale = Math.Min(larger, (double)OcrEngine.MaxImageDimension / Math.Max(picture.Width, picture.Height));
            using var fitting = scale != 1 ? Pictures.Resize(picture, (int)(picture.Width * scale), (int)(picture.Height * scale)) : null;
            using var bitmap = ForWindows(fitting ?? picture);
            var read = await engine.RecognizeAsync(bitmap).AsTask().ConfigureAwait(false);
            return [.. read.Lines.Select(l => l.Text)];
        }
        catch (Exception)
        {
            return null;
        }
        finally
        {
            Free.Release();
        }
    }

    private static SoftwareBitmap ForWindows(SKBitmap picture)
    {
        using var pixels = picture.PeekPixels();
        var bytes = new byte[picture.Width * 4 * picture.Height];
        for (var row = 0; row < picture.Height; row++)
        {
            pixels.GetPixelSpan().Slice(row * picture.RowBytes, picture.Width * 4).CopyTo(bytes.AsSpan(row * picture.Width * 4));
        }

        return SoftwareBitmap.CreateCopyFromBuffer(bytes.AsBuffer(), BitmapPixelFormat.Bgra8, picture.Width, picture.Height, BitmapAlphaMode.Ignore);
    }
}
