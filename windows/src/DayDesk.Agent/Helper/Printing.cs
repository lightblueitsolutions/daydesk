using System.Collections.Concurrent;
using System.ComponentModel;
using System.Diagnostics;
using System.Runtime.InteropServices;
using DayDesk.Agent.Core;

namespace DayDesk.Agent.Helper;

/// <summary>
/// Notices what this person prints, on printers of this PC and of the network. Windows lets everyone see their own
/// jobs. A job is told once Windows has all of it, and then the images of its pages follow.
/// </summary>
internal sealed partial class Printing : IDisposable
{
    private static readonly TimeSpan LookForPrintersEvery = TimeSpan.FromSeconds(30);

    /// <summary>Windows says at once when something is printed. This is for printers that don't.</summary>
    private const int LookEveryMs = 1000;
    private static readonly TimeSpan LookAnywayEvery = TimeSpan.FromSeconds(10);

    /// <summary>A longer job is told without its pages: this PC may have 4 GB of memory in all.</summary>
    private const int LongestFile = 150_000_000;

    private readonly Func<string?> _appInFront;
    private readonly Func<HelperReport, Task> _tell;
    private readonly BlockingCollection<Job> _toDraw = [];
    private readonly Dictionary<string, Printer> _printers = [];
    private readonly Dictionary<(string Printer, int Number), Job> _jobs = [];

    /// <summary>The jobs that were seen before, by printer. It outlasts a printer that is away for a moment.</summary>
    private readonly Dictionary<string, HashSet<int>> _known = [];
    private readonly AutoResetEvent _changed = new(false);
    private readonly Thread _watching;
    private readonly Thread _drawing;
    private volatile bool _isOn;
    private volatile bool _isOver;

    public Printing(Func<string?> appInFront, Func<HelperReport, Task> tell)
    {
        (_appInFront, _tell) = (appInFront, tell);
        _watching = new Thread(Watch) { IsBackground = true, Name = "Printing" };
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
        var wasOn = false;
        while (!_isOver)
        {
            try
            {
                if (_isOn && (!wasOn || lookedForPrintersAt is not { } at || Stopwatch.GetElapsedTime(at) > LookForPrintersEvery))
                {
                    var now = DateTime.UtcNow;
                    FindPrinters(wasOn ? foundPrintersAt : null);
                    (lookedForPrintersAt, foundPrintersAt) = (Stopwatch.GetTimestamp(), now);
                }

                foreach (var printer in _printers.Values.Where(p => p.IsDue || _isOn != wasOn || _jobs.Keys.Any(j => j.Printer == p.Name)).ToList())
                {
                    // What was there before nobody was watching is no news.
                    Look(printer, isNews: _isOn && wasOn);
                }

                wasOn = _isOn;
                if (!wasOn && _jobs.Count == 0)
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
        if (which > 0 && which <= news.Count && !news[which - 1].TakeNews())
        {
            // The part of Windows that prints was started again. Its printers have to be opened again too.
            Lose(news[which - 1]);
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
            _toDraw.Add(job);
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

        foreach (var info in there.Where(i => i.IsOurs))
        {
            var key = (printer.Name, info.Number);
            if (_jobs.TryGetValue(key, out var seen))
            {
                seen.See(info);
            }
            else if (isNews && !known.Contains(info.Number) && !(info.SentAt < since))
            {
                _jobs[key] = new Job(printer.Name, info, _appInFront() ?? "Unknown program");
            }

            known.Add(info.Number);
        }

        // Windows counts its jobs up and begins anew after a while.
        known.IntersectWith(there.Select(i => i.Number));
        foreach (var (key, job) in _jobs.Where(j => j.Key.Printer == printer.Name).ToList())
        {
            var isGone = !there.Any(i => i.Number == key.Number);
            if (job.IsWhole || isGone)
            {
                job.IsWhole = true;
                _jobs.Remove(key);
                _toDraw.Add(job);
            }
        }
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
            finally
            {
                job.Close();
            }
        }
    }

    private void Finish(Job job)
    {
        PrintedPages? pages = null;
        var first = Array.Empty<byte>();
        try
        {
            PictureLibrary.LoadFrom(AppContext.BaseDirectory);
            pages = job.Read(LongestFile) is { } file ? PrintedPages.Of(file) : null;
            first = pages is { Count: > 0 } ? pages.Draw(0) : [];
        }
        catch (Exception problem)
        {
            // This printer's driver doesn't let its pages be drawn. The job is told all the same.
            Tell(new HelperReport(PictureProblem: $"a printed page: {problem.GetType().Name} {problem.HResult:X8} {problem.Message}"));
        }
        finally
        {
            // Windows keeps a job for as long as someone has it open, also in the person's list.
            job.Close();
        }

        using (pages)
        {
            var count = Math.Max(job.Pages, pages?.Count ?? 0);
            Tell(new HelperReport(Print: new PrintNews(
                job.Id, Stopwatch.GetElapsedTime(job.Since), job.Document, job.Printer, count, job.Copies, job.IsColour, job.App, first.Length > 0)));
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

    /// <summary>One look at a job.</summary>
    private sealed record JobInfo(int Number, bool IsOurs, DateTime SentAt, string? Document, int Pages, int Copies, bool IsColour, bool IsSpooling);

    private sealed class Printer : IDisposable
    {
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
            _news = FindFirstPrinterChangeNotification(handle, jobs, 0, 0);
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

        /// <summary>Also makes it say the next change. False when it can't any more.</summary>
        public bool TakeNews()
        {
            _hasNews = true;
            return FindNextPrinterChangeNotification(_news, out _, 0, 0);
        }

        public unsafe List<JobInfo>? Jobs()
        {
            const int most = 500;
            const uint colour = 0x800;
            const uint copies = 0x100;
            const short inColour = 2;
            const uint spooling = 0x8;
            (_hasNews, _lookedAt) = (false, Stopwatch.GetTimestamp());
            return ListOf(
                (byte* list, uint size, out uint needed, out uint count) => EnumJobs(_handle, 0, most, 2, list, size, out needed, out count),
                (list, i) =>
                {
                    var job = ((JobInfo2*)list)[i];
                    var how = (DevMode*)job.How;
                    return new JobInfo(
                        job.Number, IsOurs(Marshal.PtrToStringUni(job.User), Marshal.PtrToStringUni(job.Machine)), job.Submitted.AsTime(),
                        Marshal.PtrToStringUni(job.Document), job.Pages,
                        how is not null && (how->Fields & copies) != 0 ? how->Copies : 1,
                        how is not null && (how->Fields & colour) != 0 && how->Colour == inColour,
                        (job.Status & spooling) != 0);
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
        private nint _handle;

        public Job(string printer, JobInfo info, string app)
        {
            (Printer, App, Document) = (printer, app, info.Document);

            // Open from the start: Windows keeps the job for whoever has it open, also after it was printed.
            const uint read = 0x0002_0020;
            var how = new PrinterDefaults { Access = read };
            _handle = OpenPrinter($"{printer},Job {info.Number}", out var handle, in how) ? handle : 0;
            See(info);
        }

        public Guid Id { get; } = Guid.NewGuid();

        public long Since { get; } = Stopwatch.GetTimestamp();

        public string Printer { get; }

        public string App { get; }

        public string? Document { get; private set; }

        public int Pages { get; private set; }

        public int Copies { get; private set; } = 1;

        public bool IsColour { get; private set; }

        /// <summary>The app has sent all of it, so reading it doesn't wait for more.</summary>
        public bool IsWhole { get; set; }

        public void See(JobInfo info)
        {
            Document = info.Document ?? Document;
            Pages = Math.Max(Pages, info.Pages);
            Copies = Math.Max(Copies, info.Copies);
            IsColour |= info.IsColour;
            IsWhole = !info.IsSpooling;
        }

        /// <summary>What Windows keeps of it. Null when it can't be read, or is too long.</summary>
        public unsafe byte[]? Read(int longest)
        {
            if (_handle == 0 || !IsWhole)
            {
                return null;
            }

            using var file = new MemoryStream();
            var piece = new byte[1 << 16];
            fixed (byte* room = piece)
            {
                while (ReadPrinter(_handle, room, piece.Length, out var got) && got > 0)
                {
                    if (file.Length + got > longest)
                    {
                        return null;
                    }

                    file.Write(piece, 0, got);
                }
            }

            return file.Length > 0 ? file.ToArray() : null;
        }

        public void Close()
        {
            if (_handle != 0)
            {
                ClosePrinter(_handle);
                _handle = 0;
            }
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
    private struct PrinterDefaults
    {
        public nint Datatype;
        public nint How;
        public uint Access;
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

    [LibraryImport("winspool.drv", EntryPoint = "OpenPrinterW", StringMarshalling = StringMarshalling.Utf16, SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static partial bool OpenPrinter(string name, out nint printer, in PrinterDefaults how);

    [LibraryImport("winspool.drv")]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static partial bool ClosePrinter(nint printer);

    [LibraryImport("winspool.drv", EntryPoint = "EnumJobsW", SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static unsafe partial bool EnumJobs(nint printer, uint first, uint most, uint level, byte* list, uint size, out uint needed, out uint count);

    [LibraryImport("winspool.drv", SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static unsafe partial bool ReadPrinter(nint printer, byte* room, int size, out int got);

    [LibraryImport("winspool.drv", SetLastError = true)]
    private static partial nint FindFirstPrinterChangeNotification(nint printer, uint what, uint options, nint fields);

    [LibraryImport("winspool.drv", SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static partial bool FindNextPrinterChangeNotification(nint news, out uint what, nint options, nint info);

    [LibraryImport("winspool.drv")]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static partial bool FindClosePrinterChangeNotification(nint news);
}
