using System.ComponentModel;
using System.Diagnostics;
using DayDesk.Agent.Core;
using DayDesk.Agent.Video;
using SkiaSharp;

namespace DayDesk.Agent.Helper;

/// <summary>
/// Shows this account's screens to those who may watch them, for as long as the service has it on order. Each
/// viewer has a connection of their own. Whoever watches the same screen sees the same film, so two viewers cost
/// this PC hardly more than one.
/// </summary>
internal sealed class LiveView(Action<HelperReport> tell) : IDisposable
{
    private const int LongestSide = 1280;
    private static readonly TimeSpan FreshEvery = TimeSpan.FromSeconds(2.5);

    /// <summary>A whole picture is large. On a line that loses much, one after another would only make it lose more.</summary>
    private static readonly TimeSpan WholeAtMostEvery = TimeSpan.FromSeconds(1);

    private readonly Lock _gate = new();
    private readonly Dictionary<Guid, Viewer> _viewers = [];
    private readonly Dictionary<int, ScreenFilm> _films = [];
    private readonly AutoResetEvent _somethingNew = new(false);
    private IReadOnlyList<LiveOrder>? _orders;
    private bool _takesPictures;
    private bool _listens;

    /// <summary>Whether any film runs now.</summary>
    public bool IsFilming
    {
        get
        {
            lock (_gate)
            {
                return _films.Count > 0;
            }
        }
    }

    /// <summary>What isn't in the list ends at once.</summary>
    public void Follow(IReadOnlyList<LiveOrder>? orders)
    {
        List<VideoCall> over = [];
        lock (_gate)
        {
            if (ReferenceEquals(orders, _orders))
            {
                return;
            }

            _orders = orders;
            var wanted = (orders ?? []).ToDictionary(o => o.Id);
            foreach (var (id, viewer) in _viewers.ToList())
            {
                if (wanted.GetValueOrDefault(id) is not { Video: true })
                {
                    _viewers.Remove(id);
                    over.Add(viewer.Call);
                }
            }

            foreach (var order in wanted.Values.Where(o => o.Video))
            {
                if (!_viewers.TryGetValue(order.Id, out var viewer))
                {
                    _viewers[order.Id] = viewer = new Viewer(order, new VideoCall(order.Sound));
                    viewer.Call.NeedsKeyPicture += () => Film(viewer);
                    viewer.Call.LossHeard += viewer.Line.Heard;
                }

                var (old, isNew) = (viewer.Order, viewer.Answering.IsCompleted && viewer.OfferNo == 0);
                viewer.Order = order;
                if (isNew || order.OfferNo != viewer.OfferNo)
                {
                    viewer.OfferNo = order.OfferNo;
                    viewer.Answering = viewer.Answering.ContinueWith(_ => AnswerAsync(viewer, order), TaskScheduler.Default).Unwrap();
                }
                else if (old.Screen != order.Screen)
                {
                    Film(viewer);
                }
            }

            if (wanted.Values.Any(o => !o.Video) && !_takesPictures)
            {
                _takesPictures = true;
                Start(TakeFreshPictures);
            }
        }

        _somethingNew.Set();

        // Saying goodbye to a browser can take a moment, and the notice must not wait for that.
        over.ForEach(call => Task.Run(call.Dispose));
    }

    public void Dispose() => Follow(null);

    private static void Start(Action work) => new Thread(() => work()) { IsBackground = true, Priority = ThreadPriority.BelowNormal, Name = "Live view" }.Start();

    private async Task AnswerAsync(Viewer viewer, LiveOrder order)
    {
        try
        {
            PictureLibrary.LoadFrom(AppContext.BaseDirectory);
            using (new LiveEncoder(640, 480))
            {
                // Now it is known that this Windows can make video. The one that is used has the size of the screen.
            }

            var answer = await viewer.Call.AnswerAsync(order.Offer!, order.Servers ?? [], CancellationToken.None).ConfigureAwait(false);
            tell(new HelperReport(Live: new LiveNews(order.Id, order.OfferNo, answer, NoVideo: answer is null, Problem: answer is not null ? null
                : order.Offer!.Contains("H264/", StringComparison.OrdinalIgnoreCase) ? "the browser's offer can't be read" : "the browser takes no H.264")));
        }
        catch (ObjectDisposedException)
        {
            // It ended in the meantime.
        }
        catch (Exception problem)
        {
            NoVideo(order, problem);
        }
    }

    private void NoVideo(LiveOrder order, Exception problem) => tell(new HelperReport(
        Live: new LiveNews(order.Id, order.OfferNo, NoVideo: true, Problem: $"{problem.GetType().Name} {problem.HResult:X8} {problem.Message}")));

    /// <summary>A viewer needs a whole picture of their screen: they just came, moved to it, or lost their thread.</summary>
    private void Film(Viewer viewer)
    {
        lock (_gate)
        {
            if (!_viewers.ContainsValue(viewer) || !viewer.Call.IsConnected)
            {
                return;
            }

            var number = viewer.Order.Screen;
            if (!_films.TryGetValue(number, out var film))
            {
                _films[number] = film = new ScreenFilm(number);
                Start(() => Run(film));
            }

            film.NeedsWhole = true;
            if (viewer.Order.Sound && !_listens)
            {
                _listens = true;
                Start(ListenToSpeakers);
            }
        }
    }

    private List<Viewer> ViewersOf(Func<Viewer, bool> which)
    {
        lock (_gate)
        {
            return [.. _viewers.Values.Where(v => v.Call.IsConnected && which(v))];
        }
    }

    private void Run(ScreenFilm film)
    {
        Camera? camera = null;
        LiveEncoder? encoder = null;
        var place = Rectangle.Empty;
        var clock = Stopwatch.StartNew();
        var last = TimeSpan.Zero;
        var lastWhole = -WholeAtMostEvery;
        try
        {
            for (var number = 0L; ; number++)
            {
                Pace.Until(TimeSpan.FromSeconds((double)number / LiveEncoder.PicturesASecond), clock);

                // A slow PC shows fewer pictures and doesn't fall behind.
                number = Math.Max(number, (long)(clock.Elapsed.TotalSeconds * LiveEncoder.PicturesASecond));
                if (!GoesOn(film, clock.Elapsed - lastWhole >= WholeAtMostEvery, out var viewers, out var whole))
                {
                    return;
                }

                var isSent = false;
                try
                {
                    if (PlaceOf(film.Screen) is not { } now)
                    {
                        // It was unplugged. It may come back, or the viewer chooses another.
                        continue;
                    }

                    if (camera is null || now != place)
                    {
                        camera?.Dispose();
                        camera = null;
                        camera = new Camera(now);
                        place = now;
                    }

                    using var screen = camera.Take(withPointer: true);
                    using var picture = Pictures.Fit(screen, LongestSide, blur: false);
                    // They share one film, so the slowest line decides.
                    var bits = viewers.Min(v => v.Line.BitsASecond);
                    if (encoder is null || (encoder.Width, encoder.Height, encoder.BitsASecond) != (picture.Width, picture.Height, bits))
                    {
                        encoder?.Dispose();
                        encoder = null;
                        encoder = new LiveEncoder(picture.Width, picture.Height, bits);
                        whole = true;
                    }

                    var at = clock.Elapsed;
                    var written = encoder.Write(picture, at, whole);
                    if (written.Length > 0)
                    {
                        // Someone who moved to another screen in the meantime gets nothing of this one any more.
                        viewers.FindAll(v => v.Order.Screen == film.Screen).ForEach(v => v.Call.Show(written, at - last));
                        last = at;
                        lastWhole = whole ? at : lastWhole;
                        isSent = true;
                    }
                }
                catch (Win32Exception)
                {
                    // Windows shows a screen of its own for a moment, and that one isn't shown to anyone.
                }
                finally
                {
                    if (whole && !isSent)
                    {
                        lock (_gate)
                        {
                            film.NeedsWhole = true;
                        }
                    }
                }
            }
        }
        catch (Exception problem)
        {
            lock (_gate)
            {
                _films.Remove(film.Screen);
            }

            ViewersOf(v => v.Order.Screen == film.Screen).ForEach(v => NoVideo(v.Order, problem));
        }
        finally
        {
            encoder?.Dispose();
            camera?.Dispose();
        }
    }

    /// <summary>
    /// All in one step: whoever comes when the film ends gets a new one, and whoever comes while a picture is made
    /// gets a whole one next.
    /// </summary>
    private bool GoesOn(ScreenFilm film, bool mayBeWhole, out List<Viewer> viewers, out bool whole)
    {
        lock (_gate)
        {
            viewers = ViewersOf(v => v.Order.Screen == film.Screen);
            whole = film.NeedsWhole && mayBeWhole;
            film.NeedsWhole &= !whole;
            if (viewers.Count == 0)
            {
                _films.Remove(film.Screen);
            }

            return viewers.Count > 0;
        }
    }

    private void ListenToSpeakers()
    {
        var writer = new SoundWriter();
        while (true)
        {
            using var stop = new CancellationTokenSource();
            Speakers.Listen(
                sound =>
                {
                    var hearers = ViewersOf(v => v.Order.Sound);
                    if (hearers.Count == 0)
                    {
                        stop.Cancel();
                        return;
                    }

                    var piece = writer.Write(sound);
                    hearers.ForEach(v => v.Call.Play(piece));
                },
                stop.Token);
            lock (_gate)
            {
                if (ViewersOf(v => v.Order.Sound).Count == 0)
                {
                    _listens = false;
                    return;
                }
            }

            // There are no speakers, or others were chosen just now.
            Thread.Sleep(2000);
        }
    }

    private void TakeFreshPictures()
    {
        while (true)
        {
            List<LiveOrder> orders;
            lock (_gate)
            {
                orders = [.. (_orders ?? []).Where(o => !o.Video)];
                if (orders.Count == 0)
                {
                    _takesPictures = false;
                    return;
                }
            }

            var began = Stopwatch.GetTimestamp();
            var places = Screens.InOrder().Select(s => s.Bounds).ToList();
            for (var number = 1; number <= places.Count; number++)
            {
                if (orders.Find(o => o.Screen == 0 || o.Screen == number) is { } order)
                {
                    TakeFresh(number, places[number - 1], order.Blur);
                }
            }

            var left = FreshEvery - Stopwatch.GetElapsedTime(began);
            _somethingNew.WaitOne(left > TimeSpan.Zero ? left : TimeSpan.Zero);
        }
    }

    private void TakeFresh(int number, Rectangle place, bool blur)
    {
        try
        {
            PictureLibrary.LoadFrom(AppContext.BaseDirectory);
            using var camera = new Camera(place);
            using var screen = camera.Take(withPointer: true);
            tell(new HelperReport(LiveShot: new LiveShot(number, blur, Pictures.Write(screen, blur, LongestSide).Picture)));
        }
        catch (Exception problem)
        {
            // The next one comes in a moment.
            tell(new HelperReport(PictureProblem: $"live {problem.GetType().Name} {problem.HResult:X8} {problem.Message}"));
        }
    }

    private static Rectangle? PlaceOf(int screen) => Screens.InOrder().ElementAtOrDefault(screen - 1)?.Bounds;

    private sealed class Viewer(LiveOrder order, VideoCall call)
    {
        public VideoCall Call => call;

        public LineQuality Line { get; } = new(TimeProvider.System);

        public LiveOrder Order { get; set; } = order;

        /// <summary>The newest offer that is being answered or was.</summary>
        public int OfferNo { get; set; }

        public Task Answering { get; set; } = Task.CompletedTask;
    }

    private sealed class ScreenFilm(int screen)
    {
        public int Screen => screen;

        /// <summary>Read and written under the lock.</summary>
        public bool NeedsWhole { get; set; } = true;
    }
}

internal static class Pace
{
    public static void Until(TimeSpan due, Stopwatch clock)
    {
        var left = due - clock.Elapsed;
        if (left > TimeSpan.Zero)
        {
            Thread.Sleep(left);
        }
    }
}
