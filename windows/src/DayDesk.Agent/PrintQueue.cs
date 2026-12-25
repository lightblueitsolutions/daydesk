using System.Diagnostics;
using System.Runtime.InteropServices;

namespace DayDesk.Agent;

/// <summary>
/// Windows' printers and what it says about their jobs. It only lists and listens. Nothing here opens or reads a job:
/// that can take its content away from the printer.
/// </summary>
internal static partial class PrintQueue
{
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

    /// <summary>Whether others can print here over the network. Null when Windows can't say now.</summary>
    public static unsafe bool? IsAnyShared()
    {
        const uint here = 2;
        const uint shared = 0x8;
        return ListOf(
            (byte* list, uint size, out uint needed, out uint count) => EnumPrinters(here, null, 4, list, size, out needed, out count),
            (list, i) => (((PrinterName*)list)[i].Attributes & shared) != 0)?.Contains(true);
    }

    /// <summary>The printers of this PC, and those of the network that this account uses. Null when Windows can't say now.</summary>
    public static unsafe HashSet<string>? Names()
    {
        const uint here = 2;
        const uint connected = 4;
        return ListOf(
            (byte* list, uint size, out uint needed, out uint count) => EnumPrinters(here | connected, null, 4, list, size, out needed, out count),
            (list, i) => Marshal.PtrToStringUni(((PrinterName*)list)[i].Name))?.OfType<string>().ToHashSet();
    }

    private unsafe delegate bool AskForList(byte* list, uint size, out uint needed, out uint count);

    /// <summary>One look at a job, or news of it. News has only what changed.</summary>
    public sealed record JobInfo(int Number, string? User, string? Machine, DateTime? SentAt, string? Document, int Pages, long Bytes, int Copies, bool IsColour, bool? IsSpooling)
    {
        /// <summary>A printer of the network also has the jobs of other PCs, where someone else may have the same name.</summary>
        public bool IsOf(string user) =>
            string.Equals(User, user, StringComparison.OrdinalIgnoreCase)
            && (Machine is null or "" || Machine.TrimStart('\\').Split('.')[0].Equals(Environment.MachineName, StringComparison.OrdinalIgnoreCase));
    }

    public sealed class Printer : IDisposable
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
        private static readonly TimeSpan LookAnywayEvery = TimeSpan.FromSeconds(10);

        private readonly nint _handle;
        private readonly nint _news;
        private readonly bool _hasDetails;
        private long? _lostAt;
        private bool _hasNews;
        private long _lookedAt;

        private Printer(string name, nint handle)
        {
            // A job came, changed or went. Not each piece of it that arrives.
            const uint jobs = 0x0000_0700;
            const nint none = -1;
            (Name, _handle) = (name, handle);
            _news = FirstNews(handle, jobs);
            _hasDetails = _news is not (0 or none);
            if (!_hasDetails)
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

        /// <summary>Whether it has told of each job of the last half minute. A quick one can be gone before it is asked for.</summary>
        public bool ToldOfEachJob => _hasDetails && !(_lostAt is { } at && Stopwatch.GetElapsedTime(at) < TimeSpan.FromSeconds(30));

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

            var told = Read(news, out var isLost);
            if (!isLost)
            {
                return told;
            }

            _lostAt = Stopwatch.GetTimestamp();

            // More happened than Windows keeps. It says nothing more until it was asked for all that is there now.
            const uint refresh = 1;
            var all = new Wanted { Version = 2, Flags = refresh };
            return FindNextPrinterChangeNotification(_news, out _, (nint)(&all), out news) ? [.. told, .. Read(news, out _)] : null;
        }

        private static unsafe List<JobInfo> Read(News* news, out bool isLost)
        {
            const uint discarded = 1;
            isLost = false;
            if (news is null)
            {
                return [];
            }

            try
            {
                isLost = (news->Flags & discarded) != 0;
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
                number, Text(User), Text(Machine), sent.Data != 0 && sent.Value >= sizeof(SystemTime) ? ((SystemTime*)sent.Data)->AsTime() : null,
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
                        job.Number, Marshal.PtrToStringUni(job.User), Marshal.PtrToStringUni(job.Machine), job.Submitted.AsTime(),
                        Marshal.PtrToStringUni(job.Document), job.Pages, (uint)job.Size,
                        copies, isColour, (job.Status & Spooling) != 0);
                });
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
        public sealed class Signal : WaitHandle
        {
            public Signal(nint handle) => SafeWaitHandle = new Microsoft.Win32.SafeHandles.SafeWaitHandle(handle, ownsHandle: false);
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
    internal struct SystemTime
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
            Year is > 2000 and < 9999 && Month is > 0 and <= 12 && Day is > 0 and <= 31 && Hour < 24 && Minute < 60 && Second < 60 && Millisecond < 1000
                ? new DateTime(Year, Month, 1, Hour, Minute, Second, Millisecond, DateTimeKind.Utc).AddDays(Day - 1) : DateTime.MaxValue;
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
