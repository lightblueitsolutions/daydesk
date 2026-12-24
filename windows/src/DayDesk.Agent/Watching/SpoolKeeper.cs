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
/// </summary>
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

    private readonly SpoolCopies _copies = new(TimeProvider.System);
    private readonly Lock _gate = new();
    private readonly AutoResetEvent _changed = new(false);
    private IReadOnlyList<string> _folders = [];
    private WindowsAccount? _for;
    private volatile bool _isOn;
    private volatile bool _isNew;
    private volatile bool _isOver;

    public SpoolKeeper() => new Thread(Watch) { IsBackground = true, Name = "Print files", Priority = ThreadPriority.AboveNormal }.Start();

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
            lock (_gate)
            {
                if (_for?.Fingerprint == value?.Fingerprint)
                {
                    return;
                }

                (_for, _isOn, _isNew) = (value, value is not null, true);
                _copies.Clear();
            }

            _changed.Set();
        }
    }

    public void Dispose()
    {
        _isOver = true;
        _changed.Set();
    }

    /// <summary>What Windows kept of that job, or null.</summary>
    public byte[]? Find(WindowsAccount account, SpoolWish wish)
    {
        lock (_gate)
        {
            if (_for?.Fingerprint != account.Fingerprint || _isNew)
            {
                return null;
            }

            Look();
            return _copies.Find(wish);
        }
    }

    internal IReadOnlyList<string> Describe()
    {
        lock (_gate)
        {
            return [.. _copies.Describe()];
        }
    }

    private void Watch()
    {
        while (!_isOver)
        {
            try
            {
                if (_isOn)
                {
                    WatchWhileOn();
                }

                lock (_gate)
                {
                    _copies.Clear();
                }

                if (!_isOn && !_isOver)
                {
                    _changed.WaitOne();
                }
            }
            catch (Exception problem)
            {
                Problem = $"print files: {problem.GetType().Name} {problem.HResult:X8}";
                _changed.WaitOne(LookAnywayMs);
            }
        }
    }

    private void WatchWhileOn()
    {
        const uint jobs = 0x0000_0F00;
        const nint none = -1;
        if (!OpenPrinter(null, out var server, 0))
        {
            throw new Win32Exception(Marshal.GetLastPInvokeError());
        }

        var news = FindFirstPrinterChangeNotification(server, jobs, 0, 0);
        try
        {
            if (news is 0 or none)
            {
                throw new Win32Exception(Marshal.GetLastPInvokeError());
            }

            using var signal = new Signal(news);
            lock (_gate)
            {
                _folders = Folders();
                Look();
                _copies.MarkOld();
                _isNew = false;
            }

            Problem = null;
            while (_isOn && !_isNew && !_isOver)
            {
                if (WaitHandle.WaitAny([_changed, signal], LookAnywayMs) != 1)
                {
                    _folders = Folders();
                    continue;
                }

                Follow(news);
            }
        }
        finally
        {
            if (news is not (0 or none))
            {
                FindClosePrinterChangeNotification(news);
            }

            ClosePrinter(server);
        }
    }

    /// <summary>While something is printed.</summary>
    private void Follow(nint news)
    {
        _ = TimeBeginPeriod(1);
        try
        {
            using var signal = new Signal(news);
            var (began, heardAt) = (Stopwatch.GetTimestamp(), Stopwatch.GetTimestamp());
            for (var first = true; first || (_isOn && !_isNew && !_isOver && Stopwatch.GetElapsedTime(heardAt) < QuietFor && Stopwatch.GetElapsedTime(began) < LongestJob); first = false)
            {
                if (first || signal.WaitOne(Stopwatch.GetElapsedTime(heardAt) < OftenFor ? OftenMs : SeldomMs))
                {
                    heardAt = Stopwatch.GetTimestamp();
                    if (!FindNextPrinterChangeNotification(news, out _, 0, 0))
                    {
                        // The part of Windows that prints was started again.
                        throw new Win32Exception(Marshal.GetLastPInvokeError());
                    }
                }

                lock (_gate)
                {
                    Look();
                }
            }
        }
        finally
        {
            _ = TimeEndPeriod(1);
        }
    }

    private void Look()
    {
        foreach (var path in _folders.Where(Directory.Exists).SelectMany(f => Directory.EnumerateFiles(f, "*.SPL")))
        {
            try
            {
                // Whoever has it open, or wants to delete it, isn't in the way, and neither is this. It is closed at once.
                using var file = File.OpenHandle(path, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete);
                var length = RandomAccess.GetLength(file);
                if (length <= LongestFile && _copies.Wants(path, length))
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

    /// <summary>Where Windows keeps them. A printer can have a folder of its own.</summary>
    private static IReadOnlyList<string> Folders()
    {
        const string printers = @"SYSTEM\CurrentControlSet\Control\Print\Printers";
        var found = new List<string?>();
        using (var all = Registry.LocalMachine.OpenSubKey(printers))
        {
            found.Add(all?.GetValue("DefaultSpoolDirectory") as string);
            foreach (var name in all?.GetSubKeyNames() ?? [])
            {
                using var one = all!.OpenSubKey(name);
                found.Add(one?.GetValue("SpoolDirectory") as string);
            }
        }

        found.Add(Path.Combine(Environment.SystemDirectory, "spool", "PRINTERS"));
        return [.. found.OfType<string>().Where(f => f.Length > 3 && !f.StartsWith(@"\\", StringComparison.Ordinal)).Select(f => f.TrimEnd('\\')).Distinct(StringComparer.OrdinalIgnoreCase)];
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
