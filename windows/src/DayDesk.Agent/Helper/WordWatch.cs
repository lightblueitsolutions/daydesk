using System.Runtime.InteropServices;
using DayDesk.Agent.Core;
using SkiaSharp;

namespace DayDesk.Agent.Helper;

/// <summary>
/// Reads the window in front every few seconds, only while a rule about words holds there, and says only that the
/// words are in it. The picture and what was read are never kept or sent.
/// </summary>
/// <param name="last">Holds the half minute before the words, for a rule that makes a clip of them.</param>
internal sealed partial class WordWatch(Front front, Action<WordNews> tell, LastPictures last) : IDisposable
{
    private const int LookEveryMs = 5000;

    /// <summary>A slow PC reads a window for seconds, and has to have most of its time for other work.</summary>
    private const int RestsTimes = 3;
    private const int SmallestSide = 40;
    private static readonly TimeSpan LongestRead = TimeSpan.FromSeconds(10);

    private readonly Lock _gate = new();
    private System.Threading.Timer? _timer;
    private volatile IReadOnlyList<WordOrder>? _orders;
    private int _isLooking;
    private int _lastPicture;
    private IReadOnlyList<string> _lastLines = [];
    private long _restsUntil;

    public void Follow(IReadOnlyList<WordOrder>? orders)
    {
        lock (_gate)
        {
            _orders = orders;
            if (orders is null)
            {
                _timer?.Dispose();
                _timer = null;
                last.Forget();
                if (Volatile.Read(ref _isLooking) == 0)
                {
                    (_lastPicture, _lastLines) = (0, []);
                }
            }
            else
            {
                _timer ??= new System.Threading.Timer(_ => Look(), null, 500, LookEveryMs);
            }
        }
    }

    public void Dispose() => Follow(null);

    private void Look()
    {
        // Reading can take longer than the time to the next look on a slow PC.
        if (Interlocked.Exchange(ref _isLooking, 1) == 1)
        {
            return;
        }

        try
        {
            if (_orders is null)
            {
                return;
            }

            var here = front.Now();
            var wanted = _orders.Where(o => here is not null && (o.In is null || o.In.Any(i => i.Find(here.App, here.Address) is not null))).ToList();
            lock (_gate)
            {
                if (_orders is not null)
                {
                    last.Take(wanted.Exists(o => o.HoldsPictures));
                }
            }

            if (wanted.Count == 0 || Front.ProcessInFront() == Environment.ProcessId || Read() is not { } lines)
            {
                return;
            }

            foreach (var order in wanted.Where(o => _orders?.Any(n => n.Rule == o.Rule && n.Words == o.Words) == true && Words.AreIn(lines, o.Words)))
            {
                tell(new WordNews(order.Rule, IsThere: true));
            }
        }
        catch (Exception)
        {
            // The window closed, or Windows shows a screen of its own. The next look tries again.
        }
        finally
        {
            if (_orders is null)
            {
                // Nothing of what was read stays in memory either.
                (_lastPicture, _lastLines) = (0, []);
            }

            Volatile.Write(ref _isLooking, 0);
        }
    }

    private IReadOnlyList<string>? Read()
    {
        PictureLibrary.LoadFrom(AppContext.BaseDirectory);
        var place = Rectangle.Intersect(PlaceOf(Front.GetForegroundWindow()), SystemInformation.VirtualScreen);
        if (place.Width < SmallestSide || place.Height < SmallestSide)
        {
            return null;
        }

        using var camera = new Camera(place);
        using var picture = camera.Take();
        var now = MarkOf(picture);
        if (now != _lastPicture)
        {
            if (Environment.TickCount64 < _restsUntil)
            {
                return null;
            }

            var began = Environment.TickCount64;
            var read = WordReader.LinesOf(picture, LongestRead);
            _restsUntil = Environment.TickCount64 + (RestsTimes * (Environment.TickCount64 - began));
            if (read is not { } lines)
            {
                return null;
            }

            (_lastPicture, _lastLines) = (now, lines);
        }

        return _lastLines;
    }

    /// <summary>Most of the time nothing changed since the last look, and then it isn't read again.</summary>
    private static int MarkOf(SKBitmap picture)
    {
        var mark = new HashCode();
        mark.Add(picture.Width);
        mark.AddBytes(picture.GetPixelSpan());
        return mark.ToHashCode();
    }

    /// <summary>What is seen of the window, without the invisible edge that Windows draws around it.</summary>
    private static Rectangle PlaceOf(nint window)
    {
        const int seen = 9;
        return DwmGetWindowAttribute(window, seen, out var place, Marshal.SizeOf<Edges>()) == 0
            ? Rectangle.FromLTRB(place.Left, place.Top, place.Right, place.Bottom) : Rectangle.Empty;
    }

    [LibraryImport("dwmapi.dll")]
    private static partial int DwmGetWindowAttribute(nint window, int what, out Edges value, int size);

    [StructLayout(LayoutKind.Sequential)]
    private struct Edges
    {
        public int Left;
        public int Top;
        public int Right;
        public int Bottom;
    }
}
