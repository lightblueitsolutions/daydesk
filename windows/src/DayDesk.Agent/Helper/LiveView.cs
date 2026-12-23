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
    private const int LongestSide = 1920;
    private const int LongestFresh = 1280;
    private static readonly TimeSpan FreshEvery = TimeSpan.FromSeconds(2.5);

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
            tell(new HelperReport(Live: new LiveNews(order.Id, order.OfferNo, answer, NoVideo: answer is null, Problem: answer is null ? "the browser takes no H.264" : null)));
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

            film.NeedsWholePicture = true;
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
        try
        {
            for (var number = 0L; ; number++)
            {
                var due = TimeSpan.FromSeconds((double)number / LiveEncoder.PicturesASecond);
                if (due > clock.Elapsed)
                {
                    Thread.Sleep(due - clock.Elapsed);
                }

                // A slow PC shows fewer pictures and doesn't fall behind.
                number = Math.Max(number, (long)(clock.Elapsed.TotalSeconds * LiveEncoder.PicturesASecond));
                if (!GoesOn(film, out var viewers))
                {
                    return;
                }

                try
                {
                    if (PlaceOf(film.Screen) is not { } now)
                    {
                        // It was unplugged. It may come back, or the viewer chooses another.
                        continue;
                    }

                    if (now != place)
                    {
                        camera?.Dispose();
                        camera = null;
                        camera = new Camera(now);
                        place = now;
                    }

                    using var screen = camera!.Take(withPointer: true);
                    using var picture = Pictures.Fit(screen, LongestSide, blur: false);
                    if (encoder is null || encoder.Width != picture.Width || encoder.Height != picture.Height)
                    {
                        encoder?.Dispose();
                        encoder = null;
                        encoder = new LiveEncoder(picture.Width, picture.Height);
                        film.NeedsWholePicture = true;
                    }

                    var at = clock.Elapsed;
                    var written = encoder.Write(picture, at, film.TakeNeed());
                    if (written.Length > 0)
                    {
                        viewers.ForEach(v => v.Call.Show(written, at - last));
                        last = at;
                    }
                }
                catch (Win32Exception)
                {
                    // Windows shows a screen of its own for a moment, and that one isn't shown to anyone.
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

    /// <summary>In one step with the end of the film, so that whoever comes at that moment gets a new one.</summary>
    private bool GoesOn(ScreenFilm film, out List<Viewer> viewers)
    {
        lock (_gate)
        {
            viewers = ViewersOf(v => v.Order.Screen == film.Screen);
            return viewers.Count > 0 || !_films.Remove(film.Screen);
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
            tell(new HelperReport(LiveShot: new LiveShot(number, blur, Pictures.Write(screen, blur, LongestFresh).Picture)));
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

        public LiveOrder Order { get; set; } = order;

        /// <summary>The newest offer that is being answered or was.</summary>
        public int OfferNo { get; set; }

        public Task Answering { get; set; } = Task.CompletedTask;
    }

    private sealed class ScreenFilm(int screen)
    {
        private int _needs = 1;

        public int Screen => screen;

        public bool NeedsWholePicture
        {
            set => Interlocked.Exchange(ref _needs, value ? 1 : 0);
        }

        public bool TakeNeed() => Interlocked.Exchange(ref _needs, 0) == 1;
    }
}
