using System.Diagnostics;
using SkiaSharp;

namespace DayDesk.Agent.Helper;

/// <summary>One picture of the last half minute, still in memory only.</summary>
internal sealed record PastPicture(long TakenAt, int Screen, byte[] Jpeg);

/// <summary>
/// Holds the last half minute of the screen with the window in front, so that a clip about words can show how they came
/// there. Only while a rule that makes such a clip holds for that window. Nothing of it is written down, and it is
/// gone after half a minute unless the words were read.
/// </summary>
internal sealed class LastPictures : IDisposable
{
    private const int TakeEveryMs = 1000;
    private const int Quality = 70;

    /// <summary>Half a minute, and the time until a clip begins after its words were read.</summary>
    private static readonly TimeSpan HeldFor = TimeSpan.FromSeconds(35);

    private readonly Lock _gate = new();
    private readonly Queue<PastPicture> _held = new();
    private System.Threading.Timer? _timer;
    private int _isTaking;
    private int _round;

    /// <summary>What there is already stays for its half minute, because its clip may be about to begin.</summary>
    public void Take(bool isWanted)
    {
        lock (_gate)
        {
            if (isWanted)
            {
                _timer ??= new System.Threading.Timer(_ => TakeOne(), null, 0, TakeEveryMs);
            }
            else
            {
                Stop();
                DropOld();
            }
        }
    }

    /// <summary>At once, for example because Private time began.</summary>
    public void Forget()
    {
        lock (_gate)
        {
            Stop();
            _held.Clear();
            _round++;
        }
    }

    /// <summary>The oldest first.</summary>
    public IReadOnlyList<PastPicture> Of(int screen, TimeSpan longest)
    {
        lock (_gate)
        {
            return [.. _held.Where(p => p.Screen == screen && Stopwatch.GetElapsedTime(p.TakenAt) <= longest)];
        }
    }

    public void Dispose() => Forget();

    private void Stop()
    {
        _timer?.Dispose();
        _timer = null;
    }

    private void DropOld()
    {
        while (_held.TryPeek(out var oldest) && Stopwatch.GetElapsedTime(oldest.TakenAt) > HeldFor)
        {
            _held.Dequeue();
        }
    }

    private void TakeOne()
    {
        if (Interlocked.Exchange(ref _isTaking, 1) == 1)
        {
            return;
        }

        try
        {
            var round = Volatile.Read(ref _round);
            PictureLibrary.LoadFrom(AppContext.BaseDirectory);
            var screen = Screens.InFront();
            if (Screens.PlaceOf(screen) is not { } place)
            {
                return;
            }

            using var camera = new Camera(place);
            var at = Stopwatch.GetTimestamp();
            using var picture = camera.Take(withPointer: true);
            using var fitting = Pictures.Fit(picture, Pictures.LongestSide, blur: false);
            using var pixels = fitting.PeekPixels();
            using var written = pixels.Encode(new SKJpegEncoderOptions(Quality));
            lock (_gate)
            {
                if (written is not null && round == _round)
                {
                    _held.Enqueue(new PastPicture(at, screen, written.ToArray()));
                    DropOld();
                }
            }
        }
        catch (Exception)
        {
            // Windows shows a screen of its own, or a screen was unplugged. The next one comes in a second.
        }
        finally
        {
            Volatile.Write(ref _isTaking, 0);
        }
    }
}
