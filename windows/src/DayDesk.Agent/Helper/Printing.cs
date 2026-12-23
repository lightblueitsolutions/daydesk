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

    /// <summary>A longer job is told without its pages: this PC may have 4 GB of memory in all.</summary>
    private const int LongestFile = 150_000_000;

    private readonly Func<string?> _appInFront;
    private readonly Func<HelperReport, Task> _tell;
    private readonly BlockingCollection<Job> _toDraw = [];
    private readonly Dictionary<string, Printer> _printers = [];
    private readonly Dictionary<(string Printer, int Number), Job> _jobs = [];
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

        // What draws an XPS page asks for this.
        _drawing.SetApartmentState(ApartmentState.STA);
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
        var wasOn = false;
        while (!_isOver)
        {
            try
            {
                if (_isOn && (!wasOn || lookedForPrintersAt is not { } at || Stopwatch.GetElapsedTime(at) > LookForPrintersEvery))
                {
                    FindPrinters();
                    lookedForPrintersAt = Stopwatch.GetTimestamp();
                }

                foreach (var printer in _printers.Values.ToList())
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
        if (which > 0 && which <= news.Count)
        {
            FindNextPrinterChangeNotification(news[which - 1].News!.SafeWaitHandle.DangerousGetHandle(), out _, 0, 0);
        }
    }

    private void FindPrinters()
    {
        var names = Names().ToHashSet();
        foreach (var gone in _printers.Keys.Except(names).ToList())
        {
            _printers.Remove(gone, out var printer);
            printer!.Dispose();
        }

        foreach (var name in names.Where(n => !_printers.ContainsKey(n)))
        {
            if (Printer.Open(name) is { } printer)
            {
                _printers[name] = printer;
                Look(printer, isNews: false);
            }
        }
    }

    private void CloseAll()
    {
        foreach (var printer in _printers.Values)
        {
            printer.Dispose();
        }

        _printers.Clear();
    }

    private void Look(Printer printer, bool isNews)
    {
        var there = printer.Jobs();
        foreach (var info in there.Where(i => i.User is null || i.User.Equals(Environment.UserName, StringComparison.OrdinalIgnoreCase)))
        {
            var key = (printer.Name, info.Number);
            if (_jobs.TryGetValue(key, out var known))
            {
                known.See(info);
            }
            else if (isNews && !printer.Known.Contains(info.Number))
            {
                _jobs[key] = new Job(printer.Name, info, _appInFront() ?? "Unknown program");
            }

            printer.Known.Add(info.Number);
        }

        // Windows counts its jobs up and begins anew after a while.
        printer.Known.IntersectWith(there.Select(i => i.Number));
        foreach (var (key, job) in _jobs.Where(j => j.Key.Printer == printer.Name).ToList())
        {
            if (job.IsWhole || !there.Any(i => i.Number == key.Number))
            {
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
                job.Dispose();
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
        catch (Exception)
        {
            // This printer's driver doesn't let its pages be drawn. The job is told all the same.
        }

        using (pages)
        {
            var count = Math.Max(job.Pages, pages?.Count ?? 0);
            _tell(new HelperReport(Print: new PrintNews(
                job.Id, Stopwatch.GetElapsedTime(job.Since), job.Document, job.Printer, count, job.Copies, job.IsColour, job.App, first.Length > 0))).Wait();
            for (var page = 0; first.Length > 0 && page < Math.Min(pages!.Count, PrintDesk.MostPages) && !_isOver; page++)
            {
                try
                {
                    _tell(new HelperReport(Page: new PrintedPage(job.Id, page + 1, page == 0 ? first : pages.Draw(page)))).Wait();
                }
                catch (Exception problem) when (problem is Win32Exception or InvalidDataException or InvalidOperationException or ArgumentException)
                {
                    // One page that can't be drawn. The others count.
                }
            }
        }
    }

    private static unsafe List<string> Names()
    {
        const uint here = 2;
        const uint connected = 4;
        EnumPrinters(here | connected, null, 4, null, 0, out var needed, out _);
        var names = new List<string>();
        var room = new byte[needed];
        fixed (byte* list = room)
        {
            if (needed > 0 && EnumPrinters(here | connected, null, 4, list, needed, out _, out var count))
            {
                for (var i = 0; i < count; i++)
                {
                    if (Marshal.PtrToStringUni(((PrinterName*)list)[i].Name) is { } name)
                    {
                        names.Add(name);
                    }
                }
            }
        }

        return names;
    }

    /// <summary>One look at a job.</summary>
    private sealed record JobInfo(int Number, string? User, string? Document, int Pages, int Copies, bool IsColour, bool IsSpooling);

    private sealed class Printer : IDisposable
    {
        private readonly nint _handle;
        private readonly nint _news;

        private Printer(string name, nint handle)
        {
            const uint jobs = 0x0000_FF00;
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

        public HashSet<int> Known { get; } = [];

        public static Printer? Open(string name) => OpenPrinter(name, out var handle, 0) ? new Printer(name, handle) : null;

        public unsafe List<JobInfo> Jobs()
        {
            const int most = 500;
            const uint colour = 0x800;
            const uint copies = 0x100;
            const short inColour = 2;
            const uint spooling = 0x8;
            EnumJobs(_handle, 0, most, 2, null, 0, out var needed, out _);
            var found = new List<JobInfo>();
            var room = new byte[needed];
            fixed (byte* list = room)
            {
                if (needed == 0 || !EnumJobs(_handle, 0, most, 2, list, needed, out _, out var count))
                {
                    return found;
                }

                for (var i = 0; i < count; i++)
                {
                    var job = ((JobInfo2*)list)[i];
                    var how = (DevMode*)job.How;
                    found.Add(new JobInfo(
                        job.Number, Marshal.PtrToStringUni(job.User), Marshal.PtrToStringUni(job.Document), job.Pages,
                        how is not null && (how->Fields & copies) != 0 ? how->Copies : 1,
                        how is not null && (how->Fields & colour) != 0 && how->Colour == inColour,
                        (job.Status & spooling) != 0));
                }
            }

            return found;
        }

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

    private sealed class Job : IDisposable
    {
        private readonly nint _handle;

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

        /// <summary>The app has sent all of it.</summary>
        public bool IsWhole { get; private set; }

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
            if (_handle == 0)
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

        public void Dispose()
        {
            if (_handle != 0)
            {
                ClosePrinter(_handle);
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
    private unsafe struct JobInfo2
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
        public fixed ushort Submitted[8];
        public int Time;
        public int PagesPrinted;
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
