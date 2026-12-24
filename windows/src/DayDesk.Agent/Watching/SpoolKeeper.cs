using System.ComponentModel;
using System.Diagnostics;
using System.Runtime.InteropServices;
using DayDesk.Agent.Core;
using Microsoft.Win32;
using Microsoft.Win32.SafeHandles;

namespace DayDesk.Agent.Watching;

/// <summary>
/// Copies what Windows keeps of a print job, for the helper that draws its pages. Only Windows itself may read these
/// files, so this runs in the service. It looks at them only while something is printed, and many times a second then: a
/// quick printer is done with a page in a blink. Nothing of it is written anywhere.
/// It also knows whose each job is, and doesn't take a helper's word for it.
/// </summary>
/// <param name="isAlone">Whether nobody else can be printing on this PC. The tests say it themselves.</param>
internal sealed partial class SpoolKeeper : IDisposable
{
    /// <summary>A longer one is told without its pages: this PC may have 4 GB of memory in all.</summary>
    private const int LongestFile = 150_000_000;
    private const int OftenMs = 2;
    private const int SeldomMs = 100;
    private const int LookAnywayMs = 60_000;
    private static readonly TimeSpan OftenFor = TimeSpan.FromSeconds(1);
    private static readonly TimeSpan QuietFor = TimeSpan.FromSeconds(3);
    private static readonly TimeSpan LongestJob = TimeSpan.FromMinutes(30);

    private static readonly TimeSpan MostRest = TimeSpan.FromMinutes(1);
    private static readonly TimeSpan JobsEvery = TimeSpan.FromMilliseconds(100);
    private static readonly TimeSpan JobsKeptFor = TimeSpan.FromMinutes(5);
    private const int MostTries = 20;
    private const int MostAtOnce = 50;

    private readonly Func<bool> _isAlone;
    private readonly SpoolCopies _copies = new(TimeProvider.System);
    private readonly Dictionary<string, PrintQueue.Printer> _printers = [];
    private readonly List<SeenJob> _jobs = [];

    /// <summary>For the copies and the jobs. Whoever sets For doesn't wait for it: files are read under it.</summary>
    private readonly Lock _gate = new();
    private readonly AutoResetEvent _changed = new(false);
    private string? _folder;
    private volatile WindowsAccount? _for;
    private WindowsAccount? _watchedFor;
    private int _asking;
    private volatile bool _isOver;

    public SpoolKeeper(Func<bool>? isAlone = null)
    {
        _isAlone = isAlone ?? (() => Sessions.Now().Count <= 1 && PrintQueue.IsAnyShared() == false);
        new Thread(Watch) { IsBackground = true, Name = "Print files", Priority = ThreadPriority.AboveNormal }.Start();
    }

    /// <summary>For the program's own log.</summary>
    public string? Problem { get; private set; }

    /// <summary>
    /// Whose jobs may be noted now: the person who is at the PC, or nobody. What was printed before that, in Private
    /// time or by someone else, is never given.
    /// </summary>
    public WindowsAccount? For
    {
        set
        {
            if (_for != value)
            {
                _for = value;
                _changed.Set();
            }
        }
    }

    public void Dispose()
    {
        _isOver = true;
        _changed.Set();
    }

    /// <summary>What Windows kept of that job, or null. Waits a little: Windows may not have said everything of it yet.</summary>
    public async Task<byte[]?> FindAsync(WindowsAccount account, SpoolWish wish)
    {
        try
        {
            if (Interlocked.Increment(ref _asking) > MostAtOnce)
            {
                return null;
            }

            var watch = Stopwatch.StartNew();
            for (var time = 0; time < MostTries && _for == account; time++)
            {
                if (await Task.Run(() => Find(account, wish with { Before = wish.Before + watch.Elapsed })).ConfigureAwait(false) is { } file)
                {
                    return file;
                }

                await Task.Delay(100).ConfigureAwait(false);
            }

            return null;
        }
        finally
        {
            Interlocked.Decrement(ref _asking);
        }
    }

    private static readonly bool Raise = Environment.GetEnvironmentVariable("LOOK_RAISE") == "1";
    public static readonly System.Collections.Concurrent.ConcurrentQueue<string> Gaps = [];
    private volatile string _holder = "";

    private byte[]? Find(WindowsAccount account, SpoolWish wish)
    {
        if (Raise)
        {
            Thread.CurrentThread.Priority = ThreadPriority.AboveNormal;
        }

        lock (_gate)
        {
            var heldSince = Stopwatch.GetTimestamp();
            _holder = "find";
            try
            {
                return FindHeld(account, wish);
            }
            finally
            {
                _holder = "";
                if (Stopwatch.GetElapsedTime(heldSince).TotalMilliseconds > 15)
                {
                    Gaps.Enqueue($"find held {Stopwatch.GetElapsedTime(heldSince).TotalMilliseconds:0} for {wish.Document}");
                }
            }
        }
    }

    private byte[]? FindHeld(WindowsAccount account, SpoolWish wish)
    {
        lock (_gate)
        {
            if (_watchedFor != account || _for != account)
            {
                return null;
            }

            try
            {
                TakeJobs();
                Look(isLast: true);
            }
            catch (Exception problem) when (problem is IOException or UnauthorizedAccessException or Win32Exception)
            {
                Problem = Name(problem);
                return null;
            }

            var own = OwnJob(account, wish);
            if ((own is null && !_isAlone()) || _copies.Find(wish) is not { } file)
            {
                return null;
            }

            if (own is not null)
            {
                own.IsGiven = true;
            }

            return file;
        }
    }

    /// <summary>
    /// That job as Windows told the service of it, not as the helper says. Null when it isn't this person's, or when someone
    /// else's of the same name could be meant. Its size can't help: Windows gives any number while the job comes in.
    /// </summary>
    private SeenJob? OwnJob(WindowsAccount account, SpoolWish wish)
    {
        var user = account.Name[(account.Name.LastIndexOf('\\') + 1)..];
        var possible = _jobs.Where(j => !j.IsGiven && j.Info.Document == wish.Document).ToList();
        return possible.TrueForAll(j => j.Info.IsOf(user)) ? possible.FirstOrDefault() : null;
    }

    internal IReadOnlyList<string> Describe()
    {
        lock (_gate)
        {
            return [.. _copies.Describe(), .. _jobs.Select(j => $"job {j.Info.Number} {j.Info.Document}{(j.IsGiven ? " given" : "")}")];
        }
    }

    private void Watch()
    {
        var rest = TimeSpan.FromSeconds(1);
        while (!_isOver)
        {
            var watched = Stopwatch.StartNew();
            try
            {
                if (_for is { } account)
                {
                    WatchFor(account);
                }
            }
            catch (Exception problem)
            {
                // Most often the part of Windows that prints was started again.
                Problem = Name(problem);
                rest = watched.Elapsed > MostRest ? TimeSpan.FromSeconds(1) : rest;
                _changed.WaitOne(rest);
                rest = rest * 2 < MostRest ? rest * 2 : MostRest;
            }

            if (_for is null && !_isOver)
            {
                _changed.WaitOne();
            }
        }
    }

    /// <summary>Until it is someone else's turn.</summary>
    private void WatchFor(WindowsAccount account)
    {
        const uint jobsAndPrinters = 0x0000_0F05;
        const nint none = -1;
        if (!OpenPrinter(null, out var server, 0))
        {
            throw new Win32Exception(Marshal.GetLastPInvokeError());
        }

        var news = FindFirstPrinterChangeNotification(server, jobsAndPrinters, 0, 0);
        try
        {
            if (news is 0 or none)
            {
                throw new Win32Exception(Marshal.GetLastPInvokeError());
            }

            using var signal = new Signal(news);
            lock (_gate)
            {
                _folder = Folder();
                OpenPrinters();
                Look();
                _copies.MarkOld();
                _watchedFor = account;
            }

            Problem = null;
            while (_for == account && !_isOver)
            {
                if (WaitHandle.WaitAny([_changed, signal], LookAnywayMs) == 1)
                {
                    Follow(account, news, signal);
                }
                else
                {
                    lock (_gate)
                    {
                        _folder = Folder();
                        OpenPrinters();
                        TakeJobs();
                    }
                }
            }
        }
        finally
        {
            lock (_gate)
            {
                _watchedFor = null;
                _copies.Clear();
                _jobs.Clear();
                foreach (var printer in _printers.Values)
                {
                    printer.Dispose();
                }

                _printers.Clear();
            }

            if (news is not (0 or none))
            {
                FindClosePrinterChangeNotification(news);
            }

            ClosePrinter(server);
        }
    }

    /// <summary>While something is printed.</summary>
    private void Follow(WindowsAccount account, nint news, Signal signal)
    {
        const uint printers = 0x5;
        _ = TimeBeginPeriod(1);
        try
        {
            var (began, heardAt, jobsAt) = (Stopwatch.GetTimestamp(), Stopwatch.GetTimestamp(), Stopwatch.GetTimestamp());
            var (lastLook, pause) = (Stopwatch.GetTimestamp(), GC.GetTotalPauseDuration());
            for (var first = true; first || (_for == account && !_isOver && Stopwatch.GetElapsedTime(heardAt) < QuietFor && Stopwatch.GetElapsedTime(began) < LongestJob); first = false)
            {
                var what = 0u;
                if (first || signal.WaitOne(Stopwatch.GetElapsedTime(heardAt) < OftenFor ? OftenMs : SeldomMs))
                {
                    heardAt = Stopwatch.GetTimestamp();
                    if (!FindNextPrinterChangeNotification(news, out what, 0, 0))
                    {
                        // The part of Windows that prints was started again.
                        throw new Win32Exception(Marshal.GetLastPInvokeError());
                    }
                }

                var (asks, holder) = (Stopwatch.GetTimestamp(), _holder);
                lock (_gate)
                {
                    var has = Stopwatch.GetTimestamp();
                    Look();
                    var (looked, paused) = (Stopwatch.GetTimestamp(), GC.GetTotalPauseDuration());
                    if (Stopwatch.GetElapsedTime(lastLook, looked).TotalMilliseconds > 15)
                    {
                        Gaps.Enqueue($"gap {Stopwatch.GetElapsedTime(lastLook, looked).TotalMilliseconds:0}: before the lock {Stopwatch.GetElapsedTime(lastLook, asks).TotalMilliseconds:0}, lock {Stopwatch.GetElapsedTime(asks, has).TotalMilliseconds:0} {holder}, look {Stopwatch.GetElapsedTime(has, looked).TotalMilliseconds:0}, GC {(paused - pause).TotalMilliseconds:0}");
                    }

                    (lastLook, pause) = (looked, paused);
                    if ((what & printers) != 0)
                    {
                        OpenPrinters();
                    }

                    if (Stopwatch.GetElapsedTime(jobsAt) > JobsEvery)
                    {
                        jobsAt = Stopwatch.GetTimestamp();
                        TakeJobs();
                    }
                }
            }
        }
        finally
        {
            _ = TimeEndPeriod(1);
        }
    }

    private void Look(bool isLast = false)
    {
        var paths = Directory.GetFiles(_folder!, "*.SPL");
        _copies.OnlyThere(paths);
        foreach (var path in paths)
        {
            try
            {
                // Whoever has it open, or wants to delete it, isn't in the way, and neither is this. It is closed at once.
                using var file = File.OpenHandle(path, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete);
                var length = RandomAccess.GetLength(file);
                if (length <= LongestFile && _copies.Wants(path, length, isLast))
                {
                    var bytes = new byte[length];
                    var got = 0;
                    for (var more = 1; more > 0 && got < bytes.Length; got += more)
                    {
                        more = RandomAccess.Read(file, bytes.AsSpan(got), got);
                    }

                    _copies.Take(path, got == bytes.Length ? bytes : bytes[..got]);
                }
            }
            catch (Exception problem) when (problem is IOException or UnauthorizedAccessException)
            {
                // It went away just now, or nobody may read it.
            }
        }
    }

    /// <summary>What Windows has to say of the jobs since the last time. It keeps that until it is asked.</summary>
    private void TakeJobs()
    {
        foreach (var printer in _printers.Values.Where(p => p.News?.WaitOne(0) == true))
        {
            foreach (var info in printer.TakeNews() ?? throw new IOException("The printer went away."))
            {
                var seen = _jobs.FindLast(j => j.Printer == printer.Name && j.Info.Number == info.Number);
                if (seen is null || (info.SentAt is { } sentAt && seen.Info.SentAt is { } before && sentAt != before))
                {
                    _jobs.Add(seen = new SeenJob(printer.Name, info));
                }
                else
                {
                    // News of a job that was seen before has only what changed.
                    seen.Info = seen.Info with
                    {
                        User = info.User ?? seen.Info.User, Machine = info.Machine ?? seen.Info.Machine, Document = info.Document ?? seen.Info.Document,
                        SentAt = info.SentAt ?? seen.Info.SentAt,
                    };
                }
            }
        }

        _jobs.RemoveAll(j => Stopwatch.GetElapsedTime(j.Since) > JobsKeptFor);
    }

    private void OpenPrinters()
    {
        if (PrintQueue.Names() is not { } names)
        {
            return;
        }

        foreach (var gone in _printers.Keys.Except(names).ToList())
        {
            _printers.Remove(gone, out var printer);
            printer!.Dispose();
        }

        foreach (var name in names.Where(n => !_printers.ContainsKey(n)))
        {
            if (PrintQueue.Printer.Open(name) is { } printer)
            {
                _printers[name] = printer;
            }
        }
    }

    /// <summary>
    /// Where Windows keeps them. A printer can have a folder of its own, but whoever added the printer may choose that one,
    /// so it isn't read: this runs with more rights than they have.
    /// </summary>
    private static string Folder()
    {
        using var all = Registry.LocalMachine.OpenSubKey(@"SYSTEM\CurrentControlSet\Control\Print\Printers");
        return all?.GetValue("DefaultSpoolDirectory") as string is { Length: > 3 } folder ? folder.TrimEnd('\\') : Path.Combine(Environment.SystemDirectory, "spool", "PRINTERS");
    }

    private static string Name(Exception problem) => $"{problem.GetType().Name} {problem.HResult:X8}";

    private sealed class SeenJob(string printer, PrintQueue.JobInfo info)
    {
        public string Printer => printer;

        public long Since { get; } = Stopwatch.GetTimestamp();

        public PrintQueue.JobInfo Info { get; set; } = info;

        public bool IsGiven { get; set; }
    }

    private sealed class Signal : WaitHandle
    {
        public Signal(nint handle) => SafeWaitHandle = new SafeWaitHandle(handle, ownsHandle: false);
    }

    [LibraryImport("winspool.drv", EntryPoint = "OpenPrinterW", StringMarshalling = StringMarshalling.Utf16, SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static partial bool OpenPrinter(string? name, out nint printer, nint how);

    [LibraryImport("winspool.drv")]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static partial bool ClosePrinter(nint printer);

    [LibraryImport("winspool.drv", SetLastError = true)]
    private static partial nint FindFirstPrinterChangeNotification(nint printer, uint what, uint options, nint wanted);

    [LibraryImport("winspool.drv", SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static partial bool FindNextPrinterChangeNotification(nint news, out uint what, nint options, nint info);

    [LibraryImport("winspool.drv")]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static partial bool FindClosePrinterChangeNotification(nint news);

    [LibraryImport("winmm.dll", EntryPoint = "timeBeginPeriod")]
    private static partial uint TimeBeginPeriod(uint ms);

    [LibraryImport("winmm.dll", EntryPoint = "timeEndPeriod")]
    private static partial uint TimeEndPeriod(uint ms);
}
