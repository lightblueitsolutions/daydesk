using SkiaSharp;

namespace DayDesk.Agent.Helper;

/// <summary>Makes a picture smaller, blurs it, and writes it as WebP. Sizes: docs/04-architecture.md section 21.</summary>
internal static class Pictures
{
    public const int LongestSide = 1920;

    /// <summary>What the service takes from a helper.</summary>
    private const int MostBytes = 700_000;
    private const int SmallWidth = 320;

    /// <summary>As on the site: 40 times smaller and stretched again. What was on it is gone.</summary>
    private const int BlurredBy = 40;

    private static readonly SKSamplingOptions Smooth = new(SKFilterMode.Linear, SKMipmapMode.Linear);

    /// <summary>About 150 KB. A picture with much on it gets a lower quality, not more bytes.</summary>
    public static (byte[] Picture, byte[] Small) Write(SKBitmap screen, bool blur, int longest = LongestSide)
    {
        using var whole = Fit(screen, longest, blur);
        using var small = Resize(whole, SmallWidth, Math.Max(1, (int)Math.Round((double)whole.Height * SmallWidth / whole.Width)));
        var picture = WebP(whole, 250_000, 75, 55, 35, 15);
        if (picture.Length > MostBytes)
        {
            // Something like snow on a television. Half the size says as much about it.
            return Write(screen, blur, longest / 2);
        }

        return (picture, WebP(small, 100_000, 70, 40, 10));
    }

    /// <summary>A printed page: black letters on white, so it takes little room.</summary>
    public static byte[] WritePage(SKBitmap page) => WebP(page, 300_000, 80, 55, 30, 10);

    public static SKBitmap Fit(SKBitmap screen, int longest, bool blur)
    {
        var scale = Math.Min(1.0, (double)longest / Math.Max(screen.Width, screen.Height));

        // Even numbers, because a film can't have others.
        var (width, height) = (Even(screen.Width * scale), Even(screen.Height * scale));
        if (!blur)
        {
            return Resize(screen, width, height);
        }

        using var tiny = Average(screen, Math.Max(1, width / BlurredBy), Math.Max(1, height / BlurredBy));
        return Resize(tiny, width, height);

        static int Even(double size) => Math.Max(2, (int)size / 2 * 2);
    }

    /// <summary>Each point is the average of its whole square, so no letter shines through.</summary>
    private static unsafe SKBitmap Average(SKBitmap from, int width, int height)
    {
        var to = new SKBitmap(new SKImageInfo(width, height, SKColorType.Bgra8888, SKAlphaType.Opaque));
        var source = (byte*)from.GetPixels();
        var target = (byte*)to.GetPixels();
        for (var y = 0; y < height; y++)
        {
            var (top, bottom) = (y * from.Height / height, Math.Max((y * from.Height / height) + 1, (y + 1) * from.Height / height));
            for (var x = 0; x < width; x++)
            {
                var (left, right) = (x * from.Width / width, Math.Max((x * from.Width / width) + 1, (x + 1) * from.Width / width));
                long blue = 0, green = 0, red = 0;
                for (var row = top; row < bottom; row++)
                {
                    var point = source + ((long)row * from.RowBytes) + (left * 4L);
                    for (var column = left; column < right; column++, point += 4)
                    {
                        blue += point[0];
                        green += point[1];
                        red += point[2];
                    }
                }

                var count = (long)(bottom - top) * (right - left);
                var place = target + ((long)y * to.RowBytes) + (x * 4L);
                (place[0], place[1], place[2], place[3]) = ((byte)(blue / count), (byte)(green / count), (byte)(red / count), 255);
            }
        }

        return to;
    }

    public static SKBitmap Resize(SKBitmap from, int width, int height) =>
        from.Resize(new SKImageInfo(width, height, SKColorType.Bgra8888, SKAlphaType.Opaque), Smooth)
        ?? throw new InvalidOperationException("The picture could not be made smaller.");

    private static byte[] WebP(SKBitmap picture, int most, params int[] qualities)
    {
        using var pixels = picture.PeekPixels();
        byte[] file = [];
        foreach (var quality in qualities)
        {
            using var written = pixels.Encode(new SKWebpEncoderOptions(SKWebpEncoderCompression.Lossy, quality))
                ?? throw new InvalidOperationException("The picture could not be written.");
            file = written.ToArray();
            if (file.Length <= most)
            {
                break;
            }
        }

        return file;
    }
}
