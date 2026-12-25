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
/// Two threads do this. The one that looks never asks Windows' printing part anything: on a busy PC that answers after
/// a tenth of a second or more, and a receipt is gone by then. The other one asks.
/// It also knows whose each job is, and doesn't take a helper's word for it.
/// </summary>
/// <param name="isAlone">Whether nobody else can be printing on this PC. The tests say it themselves.</param>
internal sealed partial class SpoolKeeper : IDisposable
{
    private const int OftenMs = 2;
    private const int SeldomMs = 100;
    private const int LookAnywayMs = 60_000;

    /// <summary>A job's file is there up to 37 ms before Windows lists the job, as measured.</summary>
    private const int ListedAfterMs = 300;
    private static readonly TimeSpan SurelyListed = TimeSpan.FromMilliseconds(250);
    private static readonly TimeSpan ToldOfAll = TimeSpan.FromSeconds(1);
    private const int NewsMs = 100;
    private static readonly TimeSpan OftenFor = TimeSpan.FromSeconds(1);
    private static readonly TimeSpan QuietFor = TimeSpan.FromSeconds(3);
    private static readonly TimeSpan LongestJob = TimeSpan.FromMinutes(30);

    private static readonly TimeSpan MostRest = TimeSpan.FromMinutes(1);
    private static readonly TimeSpan JobsKeptFor = TimeSpan.FromMinutes(5);
    private const int MostTries = 20;
    private const int MostAtOnce = 50;

    private readonly Func<bool> _isAlone;
    private readonly SpoolCopies _copies = new(TimeProvider.System);
    private readonly Dictionary<string, PrintQueue.Printer> _printers = [];
    private readonly List<SeenJob> _jobs = [];

    /// <summary>For the jobs and the printers. Windows is asked under it, so it can take long. Taken before the other one, never after it.</summary>
    private readonly Lock _asks = new();

    /// <summary>For the copies. Only files are read under it, and whoever has it hurries: a page is lost if the one that looks waits.</summary>
    private readonly Lock _gate = new();
    private readonly AutoResetEvent _changed = new(false);
    private readonly AutoResetEvent _printing = new(false);
    private long _heardAt;
    private SpoolFolder? _folder;
    private volatile Turn? _for;
    private Turn? _watchedFor;
    private int _asking;
    private bool _isReady;
    private volatile bool _isOver;

    public SpoolKeeper(Func<bool>? isAlone = null)
    {
        _isAlone = isAlone ?? (() => Sessions.Now().Count <= 1 && PrintQueue.IsAnyShared() == false);
        new Thread(Watch) { IsBackground = true, Name = "Print news", Priority = ThreadPriority.AboveNormal }.Start();
        new Thread(LookAtFiles) { IsBackground = true, Name = "Print files", Priority = ThreadPriority.AboveNormal }.Start();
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
            if (_for?.Account != value)
            {
                _for = value is null ? null : new Turn(value);
                _changed.Set();
            }
        }
    }

    public void Dispose()
    {
        _isOver = true;
        _changed.Set();
        _printing.Set();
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
            var turn = _for;
            for (var time = 0; time < MostTries && turn?.Account == account && _for == turn; time++)
            {
                if (await Task.Run(() => Find(turn, wish with { Before = wish.Before + watch.Elapsed })).ConfigureAwait(false) is { } file)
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

    private byte[]? Find(Turn turn, SpoolWish wish)
    {
        lock (_asks)
        {
            if (_for != turn)
            {
                return null;
            }

            try
            {
                // First the files, then the jobs: Windows has told of a job before it has written all of its file.
                if (WithCopies(turn, () => LookNow()) is not { } until)
                {
                    return null;
                }

                TakeJobs();
                var own = OwnJob(turn.Account, wish);
                if (own is null && (!_isAlone() || _jobs.Exists(j => j.Info.Document == wish.Document)))
                {
                    return null;
                }

                // A printer of another PC has the time of that PC's clock.
                JobTime? when = null;
                if (own is { Info.SentAt: { } sentAt } && !own.Printer.StartsWith('\\')
                    && (when = JobTime.Of(sentAt, _jobs.Where(j => j != own && j.Info.Document == wish.Document).Select(j => j.Info.SentAt))) is null)
                {
                    return null;
                }

                var file = WithCopies(turn, () => _copies.Find(wish, when, until));

                // The helper may have asked before Windows said the right size. With two jobs of one name it could be the other one's.
                if (file is null && own is { Info.Bytes: > 0 and var size } && size != wish.Bytes && _jobs.Count(j => !j.IsGiven && j.Info.Document == wish.Document) == 1)
                {
                    file = WithCopies(turn, () => _copies.Find(wish with { Bytes = size }, when, until));
                }

                // On a PC that is busy all over, Windows may have made the file seconds before it says that the job came. It could be
                // another job's then, so each job has to be known, also those that came just before the file was seen.
                if (file is null && when is not null)
                {
                    var toldOf = until - (long)(ToldOfAll.TotalSeconds * Stopwatch.Frequency);
                    byte[]? Late(bool isCertain) => WithCopies(turn, () => _copies.FindLate(wish, when, toldOf, isCertain));
                    file = Late(isCertain: false) is not null && IsEachJobKnown(wish.Document) ? Late(isCertain: true) : null;

                    // Windows may never say the right size of a job that has no name in its file.
                    if (file is null)
                    {
                        JobTime[] others = [.. _jobs.Where(j => j != own).Select(j => j.Info.SentAt).OfType<DateTime>().Select(at => new JobTime(at))];
                        byte[]? Unnamed(bool isCertain) => WithCopies(turn, () => _copies.FindUnnamed(wish, when, others, toldOf, isCertain));
                        file = Unnamed(isCertain: false) is not null && IsEachJobKnown(wish.Document) ? Unnamed(isCertain: true) : null;
                    }
                }

                if (file is not null && own is not null)
                {
                    own.IsGiven = true;
                }

                return file;
            }
            catch (Exception problem) when (problem is IOException or UnauthorizedAccessException or Win32Exception)
            {
                Problem = Name(problem);
                return null;
            }
        }
    }

    /// <summary>Null when it is another turn by now.</summary>
    private T? WithCopies<T>(Turn turn, Func<T> act)
    {
        // On a busy PC a thread of the usual kind can lose its turn for long, and it would have the lock all that time.
        var before = Thread.CurrentThread.Priority;
        Thread.CurrentThread.Priority = ThreadPriority.AboveNormal;
        try
        {
            lock (_gate)
            {
                return _watchedFor == turn && _for == turn ? act() : default;
            }
        }
        finally
        {
            Thread.CurrentThread.Priority = before;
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
        return !possible.TrueForAll(j => j.Info.IsOf(user)) ? null
            : wish.Printer is null ? possible.FirstOrDefault() : possible.FindLast(j => j.Printer == wish.Printer && j.Info.Number == wish.Number);
    }

    internal IReadOnlyList<string> Describe()
    {
        lock (_asks)
        {
            lock (_gate)
            {
                return [.. _copies.Describe(), .. _jobs.Select(j => $"job {j.Info.Number} {j.Info.Document}{(j.IsGiven ? " given" : "")} sent {j.Info.SentAt:ss.fff}")];
            }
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
                if (_for is { } turn)
                {
                    WatchFor(turn);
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
    private void WatchFor(Turn turn)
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
            GetReady();
            var folder = Folder();
            lock (_asks)
            {
                OpenPrinters();
            }

            lock (_gate)
            {
                _folder = new SpoolFolder(folder, _copies, IsSameFile);
                _folder.Look();
                _copies.MarkOld();
                _watchedFor = turn;
            }

            var began = Stopwatch.GetTimestamp();
            Hear();

            Problem = null;
            var (isClear, wait) = (false, ListedAfterMs);
            while (_for == turn && !_isOver)
            {
                if (WaitHandle.WaitAny([_changed, signal], isClear ? LookAnywayMs : wait) == 1)
                {
                    Follow(turn, news, signal);
                    wait = ListedAfterMs;
                }
                else
                {
                    lock (_asks)
                    {
                        OpenPrinters();
                        TakeJobs();
                        isClear = isClear || (_for == turn && Stopwatch.GetElapsedTime(began) > SurelyListed && IsNoJobLeft());
                    }

                    wait = Math.Min(wait * 2, LookAnywayMs);
                    if (Folder() != folder)
                    {
                        // What is there already is from before, so this begins anew.
                        return;
                    }
                }
            }
        }
        finally
        {
            lock (_gate)
            {
                _watchedFor = null;
                _folder?.Dispose();
                _copies.Clear();
            }

            lock (_asks)
            {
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

    /// <summary>
    /// Windows keeps some files for the next jobs, empty. When a turn begins, one of them can be a job's of before that has
    /// only begun, and what comes in it isn't given. Once no job at all is left there is no doubt any more.
    /// </summary>
    private bool IsNoJobLeft()
    {
        if (!IsEachJobListed() || !_printers.Values.All(p => p.Jobs() is { Count: 0 }))
        {
            return false;
        }

        lock (_gate)
        {
            // One that has just ended can still have its page there.
            LookNow();
            return _copies.NoJobIsLeft();
        }
    }

    /// <summary>Whether there can be no job of that name of which nothing, or not when it came, is known.</summary>
    private bool IsEachJobKnown(string? document) =>
        !_jobs.Exists(j => j.Info.Document is null || j.Info.SentAt is null || (j.Info.Document == document && j.Printer.StartsWith('\\')))
        && _printers.Values.All(p => p.ToldOfEachJob) && IsEachJobListed();

    /// <summary>
    /// The jobs of a printer in the network aren't all listed here, and a person's own ones of that kind not at all. Neither
    /// are those of the printers that somebody brings along from another PC.
    /// </summary>
    private bool IsEachJobListed() =>
        PrintQueue.Names() is { } names && names.Count == _printers.Count && !names.Any(n => n.StartsWith('\\'))
        && !HasAnyoneNetworkPrinters() && !Sessions.IsAnyoneElsewhere();

    private static bool HasAnyoneNetworkPrinters() => Registry.Users.GetSubKeyNames().Any(who =>
    {
        try
        {
            using var printers = Registry.Users.OpenSubKey($@"{who}\Printers\Connections");
            return printers?.SubKeyCount > 0;
        }
        catch (Exception problem) when (problem is System.Security.SecurityException or UnauthorizedAccessException or IOException)
        {
            return true;
        }
    });

    /// <summary>
    /// .NET makes ready what runs for the first time, which can take longer than a receipt is there. So all of it is done
    /// once with a file of its own, that has a name and no page.
    /// </summary>
    private void GetReady()
    {
        if (_isReady)
        {
            return;
        }

        _isReady = true;
        try
        {
            var folder = Directory.CreateTempSubdirectory("daydesk-");
            try
            {
                var path = Path.Combine(folder.FullName, "FP00000.SPL");
                var copies = new SpoolCopies(TimeProvider.System);
                using var files = new SpoolFolder(folder.FullName, copies, IsSameFile);
                byte[] file = [0, 0, 1, 0, 20, 0, 0, 0, 16, 0, 0, 0, 0, 0, 0, 0, (byte)'a', 0, 0, 0, 2, 0, 0, 0, 4, 0, 0, 0, 0, 0, 0, 0];
                foreach (var bytes in new[] { [], [.. file, .. new byte[65_536 - file.Length]], file })
                {
                    File.WriteAllBytes(path, bytes);
                    files.Look();
                    files.Look(isLast: true);
                }

                _ = copies.Find(new SpoolWish(Guid.Empty, "a", file.Length, TimeSpan.Zero), new JobTime(DateTime.UtcNow));
            }
            finally
            {
                folder.Delete(recursive: true);
            }
        }
        catch (Exception problem) when (problem is IOException or UnauthorizedAccessException)
        {
            Problem = Name(problem);
        }
    }

    /// <summary>While something is printed: what Windows says of the printers and the jobs.</summary>
    private void Follow(Turn turn, nint news, Signal signal)
    {
        const uint printers = 0x5;
        var (began, jobsAt) = (Stopwatch.GetTimestamp(), 0L);
        for (var hasNews = true; hasNews || (_for == turn && !_isOver && HeardAgo() < QuietFor && Stopwatch.GetElapsedTime(began) < LongestJob); hasNews = signal.WaitOne(NewsMs))
        {
            var what = 0u;
            if (hasNews)
            {
                Hear();
                if (!FindNextPrinterChangeNotification(news, out what, 0, 0))
                {
                    // The part of Windows that prints was started again.
                    throw new Win32Exception(Marshal.GetLastPInvokeError());
                }
            }

            lock (_asks)
            {
                if ((what & printers) != 0)
                {
                    OpenPrinters();
                }

                if (Stopwatch.GetElapsedTime(jobsAt).TotalMilliseconds >= NewsMs)
                {
                    TakeJobs();
                    jobsAt = Stopwatch.GetTimestamp();
                }
            }
        }
    }

    private void Hear()
    {
        Volatile.Write(ref _heardAt, Stopwatch.GetTimestamp());
        _printing.Set();
    }

    private TimeSpan HeardAgo() => Stopwatch.GetElapsedTime(Volatile.Read(ref _heardAt));

    /// <summary>
    /// Looks at the files while something is printed. Windows itself says at once that there is a new file, without its
    /// printing part.
    /// </summary>
    private void LookAtFiles()
    {
        while (!_isOver)
        {
            string? folder;
            lock (_gate)
            {
                folder = _watchedFor is null ? null : _folder?.Path;
            }

            if (folder is null)
            {
                _printing.WaitOne();
                continue;
            }

            // Windows also uses a file again, which changes no name.
            const uint nameOrSizeOrTime = 0x1 | 0x8 | 0x10;
            const nint none = -1;
            var files = FindFirstChangeNotification(folder, watchesBelow: false, nameOrSizeOrTime);
            try
            {
                if (files is 0 or none)
                {
                    throw new Win32Exception(Marshal.GetLastPInvokeError());
                }

                using var signal = new Signal(files);
                LookWhile(folder, files, signal);
            }
            catch (Exception problem)
            {
                Problem = Name(problem);
                _printing.WaitOne(SeldomMs);
            }
            finally
            {
                if (files is not (0 or none))
                {
                    FindCloseChangeNotification(files);
                }
            }
        }
    }

    /// <summary>Until that folder isn't looked at any more.</summary>
    private void LookWhile(string folder, nint files, Signal signal)
    {
        var isQuick = false;
        try
        {
            while (!_isOver)
            {
                var ago = HeardAgo();
                var isBusy = ago < QuietFor;
                if (isBusy != isQuick)
                {
                    _ = isBusy ? TimeBeginPeriod(1) : TimeEndPeriod(1);
                    isQuick = isBusy;
                }

                if (!isBusy)
                {
                    lock (_gate)
                    {
                        _folder?.Dispose();
                    }
                }

                if (WaitHandle.WaitAny([signal, _printing], ago < OftenFor ? OftenMs : isBusy ? SeldomMs : Timeout.Infinite) == 0)
                {
                    Volatile.Write(ref _heardAt, Stopwatch.GetTimestamp());
                    if (!FindNextChangeNotification(files))
                    {
                        return;
                    }
                }

                lock (_gate)
                {
                    if (_watchedFor is null || _folder?.Path != folder)
                    {
                        return;
                    }

                    if (_for == _watchedFor)
                    {
                        _folder.Look();
                    }
                }
            }
        }
        finally
        {
            if (isQuick)
            {
                _ = TimeEndPeriod(1);
            }
        }
    }

    /// <summary>Gives back until when it has looked.</summary>
    private long? LookNow()
    {
        _folder!.Look(isLast: true);
        if (HeardAgo() >= QuietFor)
        {
            _folder.Dispose();
        }

        return Stopwatch.GetTimestamp();
    }

    private static bool IsSameFile(SafeFileHandle one, SafeFileHandle other) =>
        GetFileInformationByHandle(one, out var first) && GetFileInformationByHandle(other, out var second)
        && (first.Volume, first.IndexHigh, first.IndexLow) == (second.Volume, second.IndexHigh, second.IndexLow);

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
                        SentAt = info.SentAt ?? seen.Info.SentAt, Bytes = info.Bytes > 0 ? info.Bytes : seen.Info.Bytes,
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

    /// <summary>Two of the same person are not the same: between them was Private time, or someone else.</summary>
    private sealed class Turn(WindowsAccount account)
    {
        public WindowsAccount Account => account;
    }

    private sealed class Signal : WaitHandle
    {
        public Signal(nint handle) => SafeWaitHandle = new SafeWaitHandle(handle, ownsHandle: false);
    }

    /// <summary>What Windows knows of an open file, BY_HANDLE_FILE_INFORMATION.</summary>
    [StructLayout(LayoutKind.Sequential, Pack = 4)]
    private struct FileFacts
    {
        public uint Attributes;
        public long MadeAt;
        public long ReadAt;
        public long WrittenAt;
        public uint Volume;
        public uint SizeHigh;
        public uint SizeLow;
        public uint Links;
        public uint IndexHigh;
        public uint IndexLow;
    }

    [LibraryImport("kernel32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static partial bool GetFileInformationByHandle(SafeFileHandle file, out FileFacts facts);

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

    [LibraryImport("kernel32.dll", EntryPoint = "FindFirstChangeNotificationW", StringMarshalling = StringMarshalling.Utf16, SetLastError = true)]
    private static partial nint FindFirstChangeNotification(string folder, [MarshalAs(UnmanagedType.Bool)] bool watchesBelow, uint what);

    [LibraryImport("kernel32.dll", SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static partial bool FindNextChangeNotification(nint news);

    [LibraryImport("kernel32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static partial bool FindCloseChangeNotification(nint news);

    [LibraryImport("winmm.dll", EntryPoint = "timeBeginPeriod")]
    private static partial uint TimeBeginPeriod(uint ms);

    [LibraryImport("winmm.dll", EntryPoint = "timeEndPeriod")]
    private static partial uint TimeEndPeriod(uint ms);
}
