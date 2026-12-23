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
    /// <summary>A picture that takes longer than this holds up the next one, so it goes without its text.</summary>
    private static readonly TimeSpan LongestRead = TimeSpan.FromSeconds(10);

    private static readonly Lazy<OcrEngine?> Engine = new(() =>
        OcrEngine.TryCreateFromUserProfileLanguages() ?? OcrEngine.TryCreateFromLanguage(new Language("en")) ?? OcrEngine.TryCreateFromLanguage(new Language("en-US")));

    /// <summary>The lines from top to bottom. Null when it couldn't be read, for example because Windows has no reader for any language.</summary>
    public static IReadOnlyList<string>? LinesOf(SKBitmap picture)
    {
        try
        {
            if (Engine.Value is not { } engine)
            {
                return null;
            }

            var longest = Math.Max(picture.Width, picture.Height);
            var scale = Math.Min(1, (double)OcrEngine.MaxImageDimension / longest);
            using var fitting = scale < 1 ? Pictures.Resize(picture, (int)(picture.Width * scale), (int)(picture.Height * scale)) : null;
            using var bitmap = ForWindows(fitting ?? picture);
            var reading = engine.RecognizeAsync(bitmap).AsTask();
            return reading.Wait(LongestRead) ? [.. reading.Result.Lines.Select(l => l.Text)] : null;
        }
        catch (Exception)
        {
            // The picture itself is what matters. The site says that its text isn't available.
            return null;
        }
    }

    public static string? TextOf(SKBitmap picture) => LinesOf(picture) is { } lines ? Words.OfLines(lines) : null;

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
