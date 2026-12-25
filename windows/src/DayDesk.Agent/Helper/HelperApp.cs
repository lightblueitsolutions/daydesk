using System.Diagnostics;
using System.IO.Pipes;
using System.Runtime.InteropServices;
using DayDesk.Agent.Core;

namespace DayDesk.Agent.Helper;

/// <summary>Runs in one Windows account, does what the service says, and ends when the service does.</summary>
internal sealed partial class HelperApp : ApplicationContext
{
    private readonly NamedPipeClientStream _pipe;
    private readonly Frames _frames;
    private readonly Control _onScreenThread = new();
    private readonly System.Windows.Forms.Timer _stillHere = new() { Interval = 10_000 };
    private readonly Watcher _watcher;
    private readonly ClipMaker _clips;

    /// <summary>The service waits 8 seconds for one picture and 20 for all screens. One that takes longer to read goes without its text.</summary>
    private static readonly TimeSpan LongestRead = TimeSpan.FromSeconds(4);
    private static readonly TimeSpan LongestReads = TimeSpan.FromSeconds(10);

    private readonly LiveView _live;
    private readonly Printing _printing;
    private readonly SpoolAnswers _copies;
    private readonly ClipboardWatch _clipboard;
    private readonly ScanWatch _scans;
    private readonly Tray _tray;
    private readonly Blocker _blocker;
    private readonly WordWatch _words;
    private readonly RuleNotes _notes;
    private readonly Talk _talk;
    private Guid? _lastLock;
    private volatile HelperOrders _orders = new(Capture: false, Notice: null);
    private Guid _lastShot;
    private NoticeOrder? _toShow;
    private NoticeWindow? _notice;

    private HelperApp(string pipeName)
    {
        _ = _onScreenThread.Handle;
        _pipe = new NamedPipeClientStream(".", pipeName, PipeDirection.InOut, PipeOptions.Asynchronous);
        _frames = new Frames(_pipe);
        var front = new Front();
        var answered = new AnsweredNames(TimeProvider.System, Front.IsOpen);
        _watcher = new Watcher(front, answered, Tell);
        var last = new LastPictures();
        _clips = new ClipMaker(news => TellAsync(new HelperReport(Clip: news)), last);
        _live = new LiveView(Tell);
        _copies = new SpoolAnswers(TellAsync);
        _printing = new Printing(_watcher.AppInFront, TellAsync, _copies.AskAsync, _watcher.PrintedAs);
        _clipboard = new ClipboardWatch(Tell);
        _scans = new ScanWatch(Tell);
        _tray = new Tray(isOn => Tell(new HelperReport(Private: isOn)), () => Follow(_orders));
        _talk = new Talk(news => Tell(new HelperReport(Alert: news)), news => Tell(new HelperReport(Idle: news)));
        _blocker = new Blocker(front, news => Tell(new HelperReport(Block: news)), app => _onScreenThread.BeginInvoke(() => _notes!.AppIsBlocked(app)), answered);
        _notes = new RuleNotes(answer => Tell(new HelperReport(Warned: answer)), _blocker.CloseOnce, answered);
        _words = new WordWatch(front, news => Tell(new HelperReport(Word: news)), last);
        _ = Task.Run(ListenAsync);
        Microsoft.Win32.SystemEvents.DisplaySettingsChanged += (_, _) => TellDisplays();
        Microsoft.Win32.SystemEvents.SessionEnding += (_, _) =>
        {
            Tell(new HelperReport(SigningOut: true));
            _live.Follow(null);

            // Windows gives a program 5 seconds here. What there is of a clip still counts.
            _clips.EndNow(TimeSpan.FromSeconds(4));
        };

        // From the thread of the windows, so the service also notices when that one hangs.
        _stillHere.Tick += (_, _) =>
        {
            _watcher.KeepListening();
            Tell(new HelperReport());
        };
        _stillHere.Start();
    }

    public static void Run(string pipeName)
    {
        Application.SetHighDpiMode(HighDpiMode.PerMonitorV2);
        Application.EnableVisualStyles();
        Application.Run(new HelperApp(pipeName));
    }

    private async Task ListenAsync()
    {
        try
        {
            await _pipe.ConnectAsync(TimeSpan.FromSeconds(30), CancellationToken.None).ConfigureAwait(false);
            TellDisplays();
            while (await _frames.ReadAsync<ServiceNews>(CancellationToken.None).ConfigureAwait(false) is { } news)
            {
                if (news.Spool is { } answer)
                {
                    _copies.Take(answer);
                }

                if (news.Orders is not { } orders)
                {
                    continue;
                }

                // Not by way of the windows' thread: the end of a live view must not wait for one that is busy.
                _orders = orders;
                _live.Follow(orders.Capture && !_tray.IsPausing ? orders.Live : null);
                _onScreenThread.BeginInvoke(() => Follow(orders));
            }
        }
        catch (Exception problem)
        {
            // Without the service there is nothing to do here, however it went. A new one starts a new helper.
            Trace.WriteLine($"The pipe to the service ended: {problem.GetType().Name}");
        }

        EndSoon();
        _live.Dispose();
        _onScreenThread.BeginInvoke(() =>
        {
            _watcher.Dispose();
            _clips.Follow(null);
            _printing.Dispose();
            _clipboard.Dispose();
            _scans.Dispose();
            _tray.Dispose();
            _blocker.Dispose();
            _words.Dispose();
            _notes.Dispose();
            _talk.Dispose();
            _toShow = null;
            _notice?.TakeAway();
            ExitThread();
        });
    }

    /// <summary>
    /// A helper that stays without its service keeps the program's file open, and the program can't be removed then. So it
    /// ends even when one of its parts hangs. The service itself waits 3 seconds at most.
    /// </summary>
    private static void EndSoon() => new Thread(() =>
    {
        Thread.Sleep(TimeSpan.FromSeconds(10));
        Process.GetCurrentProcess().Kill();
    }) { IsBackground = true, Name = "The end" }.Start();

    private void Follow(HelperOrders orders)
    {
        _tray.Follow(orders);
        if (_tray.IsPausing)
        {
            // Private time begins at the click, not when the service has heard of it.
            orders = orders with { Capture = false };
            _live.Follow(null);
        }

        _watcher.IsOn = orders.Capture;
        _clipboard.IsOn = orders is { Capture: true, Clipboard: true };
        _scans.IsOn = orders is { Capture: true, Scans: true };
        _printing.IsOn = orders is { Capture: true, Prints: true };
        _clips.Follow(orders.Capture ? orders.Clip : null);
        if (orders is { Capture: true, Shot: { } shot } && shot.Id != _lastShot)
        {
            _lastShot = shot.Id;
            _ = Task.Run(() => TakePictures(shot));
        }

        _blocker.Follow(orders.Rules, tells: orders.Capture);
        _words.Follow(orders.Capture ? orders.Rules?.Words : null);
        _notes.Follow(orders.Rules?.Warn, mayShow: orders.Tray);
        _notes.Follow(orders.Rules?.Ask, orders.Rules?.Company, isInteractive: orders.Tray, isPrivate: _tray.IsPausing || orders.Private?.IsOn == true);
        _talk.Follow(orders.Talk, mayTalk: orders.Tray);
        if (orders.Rules?.Lock is { } fire && fire != _lastLock)
        {
            _lastLock = fire;
            LockWorkStation();
        }

        _toShow = orders.Notice;
        if (_notice is not null && _notice.Notice != _toShow)
        {
            _notice.TakeAway();
        }

        ShowNotice();
    }

    private void TakePictures(ShotOrder order)
    {
        var places = Screens.InOrder().Select(s => s.Bounds).ToList();
        if (order.Screen > places.Count)
        {
            Tell(new HelperReport(PictureProblem: "there is no such screen"));
        }

        var readFor = LongestReads;
        for (var number = 1; number <= places.Count; number++)
        {
            if (order.Screen != 0 && order.Screen != number)
            {
                continue;
            }

            if (!MayTake())
            {
                return;
            }

            try
            {
                PictureLibrary.LoadFrom(AppContext.BaseDirectory);
                using var camera = new Camera(places[number - 1]);
                using var screen = camera.Take();
                var (picture, small) = Pictures.Write(screen, order.Blur);
                var watch = Stopwatch.StartNew();
                var text = order.Blur ? null : WordReader.TextOf(screen, readFor < LongestRead ? readFor : LongestRead);
                readFor -= watch.Elapsed;
                if (!MayTake())
                {
                    return;
                }

                Tell(new HelperReport(Picture: new TakenPicture(order.Id, number, order.Blur, picture, small, text)));
            }
            catch (Exception problem)
            {
                // Windows shows a screen of its own just now, or this one was unplugged. The service asks again.
                Tell(new HelperReport(PictureProblem: $"{problem.GetType().Name} {problem.HResult:X8} {problem.Message}"));
            }
        }
    }

    /// <summary>Private time can begin, and the screen can lock, while the pictures of several screens are taken.</summary>
    private bool MayTake() => _orders.Capture && !_tray.IsPausing;

    private void ShowNotice()
    {
        if (_toShow is not { } notice || _notice is not null)
        {
            return;
        }

        _notice = new NoticeWindow(notice, () =>
        {
            _toShow = null;
            Tell(new HelperReport(NoticeConfirmed: notice));
        });

        // However it went away: while the notice isn't confirmed, it comes back.
        _notice.FormClosed += (_, _) =>
        {
            _notice = null;
            _onScreenThread.BeginInvoke(ShowNotice);
        };
        _notice.Show();
        _notice.Activate();
    }

    [LibraryImport("user32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static partial bool LockWorkStation();

    private void TellDisplays() => Tell(new HelperReport(Displays: Screens.Now()));

    private void Tell(HelperReport report) => _ = TellAsync(report);

    private async Task TellAsync(HelperReport report)
    {
        try
        {
            await _frames.WriteAsync(report, CancellationToken.None).ConfigureAwait(false);
        }
        catch (Exception problem) when (problem is IOException or InvalidOperationException or ObjectDisposedException)
        {
            // The service has gone. Listening finds that out too, and ends the helper.
        }
    }
}
