using System.Diagnostics;
using DayDesk.Agent.Core;
using SkiaSharp;

namespace DayDesk.Agent.Helper;

/// <summary>Makes one clip at a time of one screen, for as long as the service has it on order.</summary>
/// <param name="last">What a clip about words opens with.</param>
internal sealed class ClipMaker(Func<ClipNews, Task> tell, LastPictures last)
{
    /// <summary>What fits in one message to the service.</summary>
    private const int PieceSize = 500_000;

    private readonly Lock _gate = new();
    private ClipOrder? _order;
    private Task _work = Task.CompletedTask;
    private volatile bool _isLeaving;

    /// <summary>A new order begins a clip, the same one with another length changes it, and null ends it.</summary>
    public void Follow(ClipOrder? order)
    {
        lock (_gate)
        {
            var isNew = order is not null && order.Id != _order?.Id;
            _order = order;
            if (isNew)
            {
                _work = _work.ContinueWith(_ => MakeAsync(order!), TaskScheduler.Default).Unwrap();
            }
        }
    }

    public void EndNow(TimeSpan longest)
    {
        _isLeaving = true;
        Follow(null);
        _work.Wait(longest);
    }

    private int WantedSeconds(ClipOrder order)
    {
        lock (_gate)
        {
            return _order?.Id == order.Id ? _order.Seconds : 0;
        }
    }

    private async Task MakeAsync(ClipOrder order)
    {
        try
        {
            PictureLibrary.LoadFrom(AppContext.BaseDirectory);
            var (clip, seconds, text) = Record(order);
            for (int number = 0, at = 0; at < clip.Length; number++, at += PieceSize)
            {
                var end = Math.Min(clip.Length, at + PieceSize);
                await tell(new ClipNews(order.Id, Number: number, Bytes: clip[at..end], IsLast: end == clip.Length, Seconds: seconds, Text: end == clip.Length ? text : null)).ConfigureAwait(false);
            }
        }
        catch (Exception problem)
        {
            // For example a Windows without H.264, or a screen that was unplugged.
            await tell(new ClipNews(order.Id, Failed: true, Problem: $"{problem.GetType().Name} {problem.HResult:X8} {problem.Message}")).ConfigureAwait(false);
        }
    }

    private (byte[] Clip, int Seconds, string? Text) Record(ClipOrder order)
    {
        var words = new ClipText(order.Blur);
        var which = order.Screen > 0 ? order.Screen : Screens.InFront();
        var place = Screens.PlaceOf(which) ?? throw new InvalidOperationException("There is no such screen.");
        var camera = new Camera(place);
        try
        {
            using var first = camera.Take(withPointer: true);
            using var sample = Pictures.Fit(first, Pictures.LongestSide, order.Blur);
            var (width, height) = (sample.Width, sample.Height);
            using var film = new Film(width, height);
            var opens = order.Before > 0 ? last.Of(which, TimeSpan.FromSeconds(order.Before)) : [];
            var (clock, began) = (Stopwatch.StartNew(), Stopwatch.GetTimestamp());
            var before = opens.Count > 0 ? Math.Min(order.Before, (int)Math.Ceiling(Stopwatch.GetElapsedTime(opens[0].TakenAt, began).TotalSeconds)) : 0;
            tell(new ClipNews(order.Id, Began: true, Screen: which, Before: before)).Wait();
            foreach (var past in opens)
            {
                // The first one stands for all of that second.
                var at = past == opens[0] ? TimeSpan.Zero : TimeSpan.FromSeconds(before) - Stopwatch.GetElapsedTime(past.TakenAt, began);
                using var picture = SKBitmap.Decode(past.Jpeg);
                Add(picture, at);
            }

            var length = TimeSpan.FromSeconds(-1);
            for (var number = 0; ; number++)
            {
                Pace.Until(TimeSpan.FromSeconds((double)number / Film.PicturesASecond), clock);

                var now = clock.Elapsed;
                if (now.TotalSeconds >= WantedSeconds(order))
                {
                    break;
                }

                try
                {
                    if (Screens.PlaceOf(which) is { } newPlace && newPlace != place)
                    {
                        // The screen got another size. The film keeps its own.
                        var other = new Camera(newPlace);
                        camera.Dispose();
                        (camera, place) = (other, newPlace);
                    }

                    using var screen = camera.Take(withPointer: true);
                    length = now + TimeSpan.FromSeconds(before);
                    Add(screen, length);
                }
                catch (System.ComponentModel.Win32Exception)
                {
                    // Windows shows a screen of its own for a moment. The last picture stays.
                }

                // A slow PC makes fewer pictures, never falls behind, and always has a moment for its other work.
                number = Math.Max(number, (int)(clock.Elapsed.TotalSeconds * Film.PicturesASecond));
            }

            if (length < TimeSpan.Zero)
            {
                film.Add(sample, length = TimeSpan.FromSeconds(before));
            }

            // Up to the last picture: a PC that slept meanwhile filmed nothing.
            return (film.Finish(), Math.Max(1, (int)Math.Round(length.TotalSeconds + (1.0 / Film.PicturesASecond))), words.Finish(atOnce: _isLeaving));

            void Add(SKBitmap screen, TimeSpan at)
            {
                using var fitting = Pictures.Fit(screen, Pictures.LongestSide, order.Blur);
                using var picture = fitting.Width == width && fitting.Height == height ? null : Pictures.Resize(fitting, width, height);
                film.Add(picture ?? fitting, at);
                words.See(screen, at);
            }
        }
        finally
        {
            camera.Dispose();
        }
    }
}
