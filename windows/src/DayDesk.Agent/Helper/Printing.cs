using System.Collections.Concurrent;
using System.ComponentModel;
using System.Diagnostics;
using System.Runtime.InteropServices;
using DayDesk.Agent.Core;

namespace DayDesk.Agent.Helper;

/// <summary>
/// Notices what this person prints, on printers of this PC and of the network. Windows lets everyone see their own
/// jobs. A job is told once Windows has all of it, and then the images of its pages follow. Some printers are done with
/// a small job in a blink. Windows says what such a job was together with the news of it, also when it is gone already.
/// A job is never opened or read here: that can take its content away from the printer, and an empty page comes out.
/// The service has a copy of what Windows keeps of it.
/// </summary>
internal sealed partial class Printing : IDisposable
{
    private static readonly TimeSpan LookForPrintersEvery = TimeSpan.FromSeconds(30);

    /// <summary>Windows says at once when something is printed. This is for printers that don't.</summary>
    private const int LookEveryMs = 1000;
    private static readonly TimeSpan LookAnywayEvery = TimeSpan.FromSeconds(10);

    /// <summary>The service answers at once. A job is told without its pages when it doesn't.</summary>
    private static readonly TimeSpan AnswerTakes = TimeSpan.FromSeconds(10);

    private readonly Func<string?> _appInFront;
    private readonly Func<HelperReport, Task> _tell;
    private readonly Func<SpoolWish, Task<byte[]?>> _copyOf;
    private readonly BlockingCollection<Job> _toDraw = [];
    private readonly Dictionary<string, Printer> _printers = [];
    private readonly Dictionary<(string Printer, int Number), Job> _jobs = [];

    /// <summary>
    /// The jobs that were seen before, by printer, and when each was sent: Windows gives a number again after a while.
    /// It outlasts a printer that is away for a moment.
    /// </summary>
    private readonly Dictionary<string, Dictionary<int, DateTime>> _known = [];
    private const int MostKnown = 1000;
    private readonly AutoResetEvent _changed = new(false);
    private readonly Thread _watching;
    private readonly Thread _drawing;
    private volatile bool _isOn;
    private volatile bool _isOver;
    private bool _wasOn;

    /// <param name="copyOf">Asks the service for what Windows kept of a job.</param>
    public Printing(Func<string?> appInFront, Func<HelperReport, Task> tell, Func<SpoolWish, Task<byte[]?>> copyOf)
    {
        (_appInFront, _tell, _copyOf) = (appInFront, tell, copyOf);
        _watching = new Thread(Watch) { IsBackground = true, Name = "Printing", Priority = ThreadPriority.AboveNormal };
        _drawing = new Thread(Draw) { IsBackground = true, Name = "Printed pages", Priority = ThreadPriority.BelowNormal };

        _watching.Start();
        _drawing.Start();
    }

    /// <summary>Off, no new job is noted. What was noted before is still finished.</summary>
    public bool IsOn
    {
        set
        {
            if (_isOn != value)
            {
                _isOn = value;
                _changed.Set();
            }
        }
    }

    public void Dispose()
    {
        _isOver = true;
        _changed.Set();
        _toDraw.CompleteAdding();
    }

    private void Watch()
    {
        long? lookedForPrintersAt = null;
        DateTime? foundPrintersAt = null;
        while (!_isOver)
        {
            try
            {
                if (_isOn && (!_wasOn || lookedForPrintersAt is not { } at || Stopwatch.GetElapsedTime(at) > LookForPrintersEvery))
                {
                    var now = DateTime.UtcNow;
                    FindPrinters(_wasOn ? foundPrintersAt : null);
                    (lookedForPrintersAt, foundPrintersAt) = (Stopwatch.GetTimestamp(), now);
                }

                foreach (var printer in _printers.Values.Where(p => p.IsDue || _isOn != _wasOn || _jobs.Keys.Any(j => j.Printer == p.Name)).ToList())
                {
                    // What was there before nobody was watching is no news.
                    Look(printer, isNews: _isOn && _wasOn);
                }

                _wasOn = _isOn;
                if (!_wasOn && _jobs.Count == 0)
                {
                    CloseAll();
                    _changed.WaitOne();
                    continue;
                }
            }
            catch (Exception)
            {
                // One look that fails must not end the watching.
                Thread.Sleep(LookEveryMs);
            }

            WaitForNews();
        }

        CloseAll();
    }

    private void WaitForNews()
    {
        // Windows waits for 64 things at most, and one of them is our own.
        const int most = 63;
        var news = _printers.Values.Where(p => p.News is not null).Take(most).ToList();
        var which = WaitHandle.WaitAny([_changed, .. news.Select(p => p.News!)], _jobs.Count > 0 ? LookEveryMs / 4 : LookEveryMs);
        if (which <= 0 || which > news.Count)
        {
            return;
        }

        var printer = news[which - 1];
        if (printer.TakeNews() is not { } told)
        {
            // The part of Windows that prints was started again. Its printers have to be opened again too.
            Lose(printer);
        }
        else if (_known.TryGetValue(printer.Name, out var known))
        {
            // At once, before the next look: the printer may be done with it by then.
            See(printer, told, known, isNews: _isOn && _wasOn, since: null);
        }
    }

    /// <param name="lastTime">When they were looked for before. What was sent since then to a printer that is new here is news.</param>
    private void FindPrinters(DateTime? lastTime)
    {
        if (Names() is not { } names)
        {
            return;
        }

        foreach (var gone in _printers.Values.Where(p => !names.Contains(p.Name)).ToList())
        {
            Lose(gone);
        }

        foreach (var name in names.Where(n => !_printers.ContainsKey(n)))
        {
            if (Printer.Open(name) is { } printer)
            {
                _printers[name] = printer;
                Look(printer, isNews: _isOn && lastTime is not null, lastTime);
            }
        }
    }

    private void Lose(Printer printer)
    {
        _printers.Remove(printer.Name);
        printer.Dispose();
        foreach (var (key, job) in _jobs.Where(j => j.Key.Printer == printer.Name).ToList())
        {
            _jobs.Remove(key);
            Finished(job);
        }
    }

    private void CloseAll()
    {
        foreach (var printer in _printers.Values.ToList())
        {
            Lose(printer);
        }

        _known.Clear();
    }

    private void Look(Printer printer, bool isNews, DateTime? since = null)
    {
        if (printer.Jobs() is not { } there)
        {
            // Nothing is known now. That isn't the same as an empty list.
            return;
        }

        if (!_known.TryGetValue(printer.Name, out var known))
        {
            // The first look that worked. What is there may be from before, unless its time says that it isn't.
            _known[printer.Name] = known = [];
            isNews &= since is not null;
        }

        See(printer, there, known, isNews, since);
        if (known.Count > MostKnown)
        {
            foreach (var gone in known.Keys.Except(there.Select(i => i.Number)).ToList())
            {
                known.Remove(gone);
            }
        }

        foreach (var (key, job) in _jobs.Where(j => j.Key.Printer == printer.Name).ToList())
        {
            var isGone = !there.Any(i => i.Number == key.Number);
            if (job.IsWhole || isGone)
            {
                job.IsWhole = true;
                _jobs.Remove(key);
                Finished(job);
            }
        }
    }

    private void See(Printer printer, List<JobInfo> infos, Dictionary<int, DateTime> known, bool isNews, DateTime? since)
    {
        foreach (var info in infos)
        {
            var key = (printer.Name, info.Number);
            var isKnown = info.SentAt is not { } sentAt || (known.TryGetValue(info.Number, out var before) && before == sentAt);
            if (isKnown || !info.IsOurs)
            {
                // News of a job that was seen before has only what changed.
                if (isKnown && _jobs.TryGetValue(key, out var seen))
                {
                    seen.See(info);
                }

                continue;
            }

            if (_jobs.Remove(key, out var older))
            {
                // Its number was given again, so the printer is done with it.
                older.IsWhole = true;
                Finished(older);
            }

            if (isNews && !(info.SentAt < since))
            {
                _jobs[key] = new Job(printer.Name, info, _appInFront() ?? "Unknown program");
            }

            known[info.Number] = info.SentAt!.Value;
        }
    }

    /// <summary>The copy is asked for now, not when its turn to be drawn comes: many pages may be waiting.</summary>
    private void Finished(Job job)
    {
        job.File = job.IsWhole ? _copyOf(new SpoolWish(job.Id, job.Document, job.Bytes, Stopwatch.GetElapsedTime(job.Since))) : Task.FromResult<byte[]?>(null);
        _toDraw.Add(job);
    }

    private void Draw()
    {
        foreach (var job in _toDraw.GetConsumingEnumerable())
        {
            try
            {
                Finish(job);
            }
            catch (Exception problem)
            {
                Trace.WriteLine($"A print job was lost: {problem.GetType().Name}");
            }
        }
    }

    private void Finish(Job job)
    {
        // That something was printed is told soon, also while the PC is busy. Its other pages can wait.
        Thread.CurrentThread.Priority = ThreadPriority.Normal;
        PrintedPages? pages = null;
        var first = Array.Empty<byte>();
        try
        {
            PictureLibrary.LoadFrom(AppContext.BaseDirectory);
            pages = job.File is { } asked && asked.Wait(AnswerTakes) && asked.Result is { } file ? PrintedPages.Of(file) : null;
            first = pages is { Count: > 0 } ? pages.Draw(0) : [];
        }
        catch (Exception problem)
        {
            // This printer's driver doesn't let its pages be drawn. The job is told all the same.
            Tell(new HelperReport(PictureProblem: $"a printed page: {problem.GetType().Name} {problem.HResult:X8} {problem.Message}"));
        }

        using (pages)
        {
            var count = Math.Max(job.Pages, pages?.Count ?? 0);
            Tell(new HelperReport(Print: new PrintNews(
                job.Id, Stopwatch.GetElapsedTime(job.Since), job.Document, job.Printer, count, job.Copies, job.IsColour, job.App, first.Length > 0)));
            Thread.CurrentThread.Priority = ThreadPriority.BelowNormal;
            for (var page = 0; first.Length > 0 && page < Math.Min(pages!.Count, PrintDesk.MostPages) && !_isOver; page++)
            {
                try
                {
                    Tell(new HelperReport(Page: new PrintedPage(job.Id, page + 1, page == 0 ? first : pages.Draw(page))));
                }
                catch (Exception)
                {
                    // One page that can't be drawn. The others count.
                }
            }
        }
    }

    private void Tell(HelperReport report) => _tell(report).Wait();

    /// <summary>A list as this part of Windows gives it. Null when it can't say now, for example because the network is away.</summary>
    private static unsafe List<T>? ListOf<T>(AskForList ask, Func<nint, int, T> read)
    {
        const int tooSmall = 122;
        uint size = 0;

        // Another job may come in between asking for the size and asking for the list.
        for (var time = 0; time < 5; time++)
        {
            var room = new byte[size];
            fixed (byte* list = room)
            {
                if (ask(list, size, out size, out var count))
                {
                    var things = new List<T>();
                    for (var i = 0; i < count; i++)
                    {
                        things.Add(read((nint)list, i));
                    }

                    return things;
                }
            }

            if (Marshal.GetLastPInvokeError() != tooSmall)
            {
                return null;
            }
        }

        return null;
    }

    private static unsafe HashSet<string>? Names()
    {
        const uint here = 2;
        const uint connected = 4;
        return ListOf(
            (byte* list, uint size, out uint needed, out uint count) => EnumPrinters(here | connected, null, 4, list, size, out needed, out count),
            (list, i) => Marshal.PtrToStringUni(((PrinterName*)list)[i].Name))?.OfType<string>().ToHashSet();
    }

    private unsafe delegate bool AskForList(byte* list, uint size, out uint needed, out uint count);

    /// <summary>One look at a job, or news of it. News has only what changed.</summary>
    private sealed record JobInfo(int Number, bool IsOurs, DateTime? SentAt, string? Document, int Pages, long Bytes, int Copies, bool IsColour, bool? IsSpooling);

    private sealed class Printer : IDisposable
    {
        // What Windows calls the parts of a job in its news, JOB_NOTIFY_FIELD_...
        private const ushort JobNews = 1;
        private const ushort Machine = 0x01;
        private const ushort User = 0x03;
        private const ushort How = 0x09;
        private const ushort Status = 0x0A;
        private const ushort Document = 0x0D;
        private const ushort Submitted = 0x10;
        private const ushort TotalPages = 0x14;
        private const ushort TotalBytes = 0x16;
        private const uint Spooling = 0x8;

        private readonly nint _handle;
        private readonly nint _news;
        private bool _hasNews;
        private long _lookedAt;

        private Printer(string name, nint handle)
        {
            // A job came, changed or went. Not each piece of it that arrives.
            const uint jobs = 0x0000_0700;
            const nint none = -1;
            (Name, _handle) = (name, handle);
            _news = FirstNews(handle, jobs);
            if (_news is 0 or none)
            {
                // Without the details, for a printer that can't give them.
                _news = FindFirstPrinterChangeNotification(handle, jobs, 0, 0);
            }

            if (_news is not (0 or none))
            {
                News = new Signal(_news);
            }
        }

        public string Name { get; }

        /// <summary>Set by Windows when something about this printer's jobs changes. Null when it can't say.</summary>
        public WaitHandle? News { get; }

        /// <summary>It has said that something changed, or it can't say so.</summary>
        public bool IsDue => _hasNews || News is null || Stopwatch.GetElapsedTime(_lookedAt) > LookAnywayEvery;

        public static Printer? Open(string name) => OpenPrinter(name, out var handle, 0) ? new Printer(name, handle) : null;

        /// <summary>What is news about its jobs. Also makes it say the next change. Null when it can't any more.</summary>
        public unsafe List<JobInfo>? TakeNews()
        {
            _hasNews = true;
            if (!FindNextPrinterChangeNotification(_news, out _, 0, out var news))
            {
                return null;
            }

            if (news is null)
            {
                return [];
            }

            try
            {
                var things = new Dictionary<int, List<Thing>>();
                for (var i = 0; i < news->Count; i++)
                {
                    var thing = (&news->First)[i];
                    if (thing.Kind == JobNews)
                    {
                        (things.TryGetValue(thing.Number, out var own) ? own : things[thing.Number] = []).Add(thing);
                    }
                }

                return [.. things.Select(t => InfoOf(t.Key, t.Value))];
            }
            finally
            {
                _ = FreePrinterNotifyInfo(news);
            }
        }

        private static unsafe nint FirstNews(nint handle, uint jobs)
        {
            var fields = stackalloc ushort[] { Machine, User, Status, How, Document, Submitted, TotalPages, TotalBytes };
            var type = new WantedOfKind { Kind = JobNews, Count = 8, Fields = fields };
            var wanted = new Wanted { Version = 2, Count = 1, Kinds = &type };
            return FindFirstPrinterChangeNotification(handle, jobs, 0, (nint)(&wanted));
        }

        private static unsafe JobInfo InfoOf(int number, List<Thing> things)
        {
            string? Text(ushort field) => things.Where(t => t.Field == field && t.Data != 0).Select(t => Marshal.PtrToStringUni(t.Data)).LastOrDefault();
            int? Number(ushort field) => things.Where(t => t.Field == field).Select(t => (int?)t.Value).LastOrDefault();
            var sent = things.LastOrDefault(t => t.Field == Submitted);
            var how = things.LastOrDefault(t => t.Field == How);
            var (copies, isColour) = Wishes((DevMode*)(how.Value >= sizeof(DevMode) ? how.Data : 0));
            return new JobInfo(
                number, IsOurs(Text(User), Text(Machine)), sent.Data != 0 && sent.Value >= sizeof(SystemTime) ? ((SystemTime*)sent.Data)->AsTime() : null,
                Text(Document), Number(TotalPages) ?? 0, (uint)(Number(TotalBytes) ?? 0), copies, isColour, Number(Status) is { } status ? (status & Spooling) != 0 : null);
        }

        private static unsafe (int Copies, bool IsColour) Wishes(DevMode* how)
        {
            const uint colour = 0x800;
            const uint copies = 0x100;
            const short inColour = 2;
            return how is null ? (1, false) : ((how->Fields & copies) != 0 ? how->Copies : 1, (how->Fields & colour) != 0 && how->Colour == inColour);
        }

        public unsafe List<JobInfo>? Jobs()
        {
            const int most = 500;
            (_hasNews, _lookedAt) = (false, Stopwatch.GetTimestamp());
            return ListOf(
                (byte* list, uint size, out uint needed, out uint count) => EnumJobs(_handle, 0, most, 2, list, size, out needed, out count),
                (list, i) =>
                {
                    var job = ((JobInfo2*)list)[i];
                    var (copies, isColour) = Wishes((DevMode*)job.How);
                    return new JobInfo(
                        job.Number, IsOurs(Marshal.PtrToStringUni(job.User), Marshal.PtrToStringUni(job.Machine)), job.Submitted.AsTime(),
                        Marshal.PtrToStringUni(job.Document), job.Pages, (uint)job.Size,
                        copies, isColour, (job.Status & Spooling) != 0);
                });
        }

        /// <summary>A printer of the network also has the jobs of other PCs, where someone else may have the same name.</summary>
        private static bool IsOurs(string? user, string? machine) =>
            string.Equals(user, Environment.UserName, StringComparison.OrdinalIgnoreCase)
            && (machine is null or "" || machine.TrimStart('\\').Split('.')[0].Equals(Environment.MachineName, StringComparison.OrdinalIgnoreCase));

        public void Dispose()
        {
            if (News is not null)
            {
                FindClosePrinterChangeNotification(_news);
                News.Dispose();
            }

            ClosePrinter(_handle);
        }

        /// <summary>Windows closes it by a call of its own.</summary>
        private sealed class Signal : WaitHandle
        {
            public Signal(nint handle) => SafeWaitHandle = new Microsoft.Win32.SafeHandles.SafeWaitHandle(handle, ownsHandle: false);
        }
    }

    private sealed class Job
    {
        public Job(string printer, JobInfo info, string app)
        {
            (Printer, App, Document) = (printer, app, info.Document);
            See(info);
        }

        public Guid Id { get; } = Guid.NewGuid();

        public long Since { get; } = Stopwatch.GetTimestamp();

        public string Printer { get; }

        public string App { get; }

        public string? Document { get; private set; }

        public int Pages { get; private set; }

        /// <summary>The size that Windows gives, once it has all of it.</summary>
        public long Bytes { get; private set; }

        /// <summary>What Windows kept of it, when the service has a copy.</summary>
        public Task<byte[]?>? File { get; set; }

        public int Copies { get; private set; } = 1;

        public bool IsColour { get; private set; }

        /// <summary>The app has sent all of it, so reading it doesn't wait for more.</summary>
        public bool IsWhole { get; set; }

        public void See(JobInfo info)
        {
            Document = info.Document ?? Document;
            Pages = Math.Max(Pages, info.Pages);
            Bytes = Math.Max(Bytes, info.Bytes);
            Copies = Math.Max(Copies, info.Copies);
            IsColour |= info.IsColour;
            IsWhole = info.IsSpooling is { } isSpooling ? !isSpooling : IsWhole;
        }
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct PrinterName
    {
        public nint Name;
        public nint Server;
        public uint Attributes;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct JobInfo2
    {
        public int Number;
        public nint Printer;
        public nint Machine;
        public nint User;
        public nint Document;
        public nint Notify;
        public nint Datatype;
        public nint Processor;
        public nint Parameters;
        public nint Driver;
        public nint How;
        public nint StatusText;
        public nint Security;
        public uint Status;
        public int Priority;
        public int Position;
        public int StartTime;
        public int UntilTime;
        public int Pages;
        public int Size;
        public SystemTime Submitted;
        public int Time;
        public int PagesPrinted;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct SystemTime
    {
        public ushort Year;
        public ushort Month;
        public ushort DayOfWeek;
        public ushort Day;
        public ushort Hour;
        public ushort Minute;
        public ushort Second;
        public ushort Millisecond;

        public readonly DateTime AsTime() =>
            Year is > 2000 and < 9999 && Month is > 0 and <= 12 && Day is > 0 and <= 31 && Hour < 24 && Minute < 60 && Second < 60
                ? new DateTime(Year, Month, 1, Hour, Minute, Second, DateTimeKind.Utc).AddDays(Day - 1) : DateTime.MaxValue;
    }

    /// <summary>What to tell with the news, PRINTER_NOTIFY_OPTIONS.</summary>
    [StructLayout(LayoutKind.Sequential)]
    private unsafe struct Wanted
    {
        public uint Version;
        public uint Flags;
        public uint Count;
        public WantedOfKind* Kinds;
    }

    [StructLayout(LayoutKind.Sequential)]
    private unsafe struct WantedOfKind
    {
        public ushort Kind;
        public ushort Reserved0;
        public uint Reserved1;
        public uint Reserved2;
        public uint Count;
        public ushort* Fields;
    }

    /// <summary>The news, PRINTER_NOTIFY_INFO. The other things follow the first.</summary>
    [StructLayout(LayoutKind.Sequential)]
    private struct News
    {
        public uint Version;
        public uint Flags;
        public uint Count;
        public Thing First;
    }

    /// <summary>One part of one job: a number, or the size and the place of something longer.</summary>
    [StructLayout(LayoutKind.Explicit, Size = 32)]
    private struct Thing
    {
        [FieldOffset(0)]
        public ushort Kind;
        [FieldOffset(2)]
        public ushort Field;
        [FieldOffset(8)]
        public int Number;

        // A number and a place share these 16 bytes, so they begin where a place may begin.
        [FieldOffset(16)]
        public int Value;
        [FieldOffset(24)]
        public nint Data;
    }

    /// <summary>The start of Windows' own description of how to print.</summary>
    [StructLayout(LayoutKind.Sequential)]
    private unsafe struct DevMode
    {
        public fixed char Device[32];
        public ushort Version;
        public ushort DriverVersion;
        public ushort Size;
        public ushort Extra;
        public uint Fields;
        public short Orientation;
        public short Paper;
        public short Length;
        public short Width;
        public short Scale;
        public short Copies;
        public short Source;
        public short Quality;
        public short Colour;
    }

    [LibraryImport("winspool.drv", EntryPoint = "EnumPrintersW", StringMarshalling = StringMarshalling.Utf16, SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static unsafe partial bool EnumPrinters(uint which, string? name, uint level, byte* list, uint size, out uint needed, out uint count);

    [LibraryImport("winspool.drv", EntryPoint = "OpenPrinterW", StringMarshalling = StringMarshalling.Utf16, SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static partial bool OpenPrinter(string name, out nint printer, nint how);

    [LibraryImport("winspool.drv")]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static partial bool ClosePrinter(nint printer);

    [LibraryImport("winspool.drv", EntryPoint = "EnumJobsW", SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static unsafe partial bool EnumJobs(nint printer, uint first, uint most, uint level, byte* list, uint size, out uint needed, out uint count);

    [LibraryImport("winspool.drv", SetLastError = true)]
    private static partial nint FindFirstPrinterChangeNotification(nint printer, uint what, uint options, nint wanted);

    [LibraryImport("winspool.drv", SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static unsafe partial bool FindNextPrinterChangeNotification(nint news, out uint what, nint options, out News* info);

    [LibraryImport("winspool.drv")]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static unsafe partial bool FreePrinterNotifyInfo(News* info);

    [LibraryImport("winspool.drv")]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static partial bool FindClosePrinterChangeNotification(nint news);
}
