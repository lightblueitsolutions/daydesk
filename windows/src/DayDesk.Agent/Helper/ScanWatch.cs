using System.Diagnostics;
using System.Runtime.InteropServices;
using DayDesk.Agent.Core;

namespace DayDesk.Agent.Helper;

/// <summary>
/// Notices scans. Windows tells nobody that something was scanned, so this puts three things together: a scanner that
/// Windows knows, a program of this person that has opened Windows' parts for scanning, and a new picture or PDF in
/// this person's folders while that program is, or just was, in front. Then it was a scan. A program that does nothing
/// but scan counts without the first two.
/// </summary>
internal sealed unsafe partial class ScanWatch : IDisposable
{
    private static readonly TimeSpan LookEvery = TimeSpan.FromSeconds(5);
    private static readonly TimeSpan LookForScannersEvery = TimeSpan.FromMinutes(5);
    private static readonly TimeSpan JustNow = TimeSpan.FromSeconds(60);
    private static readonly string[] Kinds = [".pdf", ".jpg", ".jpeg", ".png", ".tif", ".tiff", ".bmp"];

    /// <summary>What a program has open once it scans, or lets someone choose a scanner.</summary>
    private static readonly HashSet<string> PartsForScanning = new(StringComparer.OrdinalIgnoreCase)
    {
        "twain_32.dll", "twaindsm.dll", "wiaaut.dll", "wiadss.dll", "wiadefui.dll", "Windows.Devices.Scanners.dll",
    };

    /// <summary>Programs that do nothing else. Some makers' own don't use Windows' parts, and their scanner isn't in Windows' list.</summary>
    private static readonly HashSet<string> ProgramsForScanning = new(StringComparer.OrdinalIgnoreCase)
    {
        "wfs.exe", "hpscan.exe", "escndv.exe", "es2launcher.exe", "es2projectrunner.exe", "scanutility.exe", "naps2.exe", "vuescan.exe", "pfussmon.exe",
    };

    private readonly Action<HelperReport> _tell;
    private readonly IReadOnlyList<string> _folders;
    private readonly Func<IReadOnlyList<string>> _findScanners;
    private readonly AutoResetEvent _changed = new(false);
    private readonly List<FileSystemWatcher> _watchers = [];
    private readonly Lock _gate = new();
    private readonly Dictionary<string, long> _told = new(StringComparer.OrdinalIgnoreCase);
    private IReadOnlyList<string> _scanners = [];
    private string? _app;
    private long _appAt;
    private volatile bool _isOn;
    private volatile bool _isOver;

    public ScanWatch(Action<HelperReport> tell)
        : this(tell, FoldersOfPerson(), Scanners)
    {
    }

    internal ScanWatch(Action<HelperReport> tell, IReadOnlyList<string> folders, Func<IReadOnlyList<string>> findScanners)
    {
        (_tell, _folders, _findScanners) = (tell, folders, findScanners);
        var thread = new Thread(Watch) { IsBackground = true, Name = "Scans", Priority = ThreadPriority.BelowNormal };
        thread.SetApartmentState(ApartmentState.STA);
        thread.Start();
    }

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
    }

    private void Watch()
    {
        long? lookedAt = null;
        while (!_isOver)
        {
            try
            {
                if (!_isOn)
                {
                    StopListening();
                    _changed.WaitOne();
                    continue;
                }

                if (lookedAt is not { } at || Stopwatch.GetElapsedTime(at) > LookForScannersEvery)
                {
                    _scanners = _findScanners();
                    lookedAt = Stopwatch.GetTimestamp();
                }

                // Without a scanner only a program that does nothing else counts.
                if (Scanning(Front.ProcessInFront(), onlyOwnPrograms: _scanners.Count == 0) is { } app)
                {
                    lock (_gate)
                    {
                        (_app, _appAt) = (app, Stopwatch.GetTimestamp());
                    }

                    Listen();
                }
                else if (_watchers.Count > 0 && Stopwatch.GetElapsedTime(_appAt) > JustNow)
                {
                    StopListening();
                }
            }
            catch (Exception)
            {
                // One look that fails must not end the watching.
            }

            _changed.WaitOne(LookEvery);
        }

        StopListening();
    }

    private void Listen()
    {
        if (_watchers.Count > 0)
        {
            return;
        }

        foreach (var folder in _folders.Where(Directory.Exists))
        {
            var watcher = new FileSystemWatcher(folder) { IncludeSubdirectories = true, NotifyFilter = NotifyFilters.FileName, InternalBufferSize = 65_536 };
            watcher.Created += (_, news) => Found(news.FullPath);
            watcher.Renamed += (_, news) => Found(news.FullPath);
            watcher.EnableRaisingEvents = true;
            _watchers.Add(watcher);
        }
    }

    private void StopListening()
    {
        _watchers.ForEach(w => w.Dispose());
        _watchers.Clear();
    }

    private void Found(string path)
    {
        const long sameFileMs = 60_000;
        if (!_isOn || !Kinds.Contains(Path.GetExtension(path), StringComparer.OrdinalIgnoreCase))
        {
            return;
        }

        string app;
        lock (_gate)
        {
            var now = Environment.TickCount64;
            if (_app is null || Stopwatch.GetElapsedTime(_appAt) > JustNow || (_told.TryGetValue(path, out var before) && now - before < sameFileMs))
            {
                return;
            }

            foreach (var old in _told.Where(t => now - t.Value >= sameFileMs).Select(t => t.Key).ToList())
            {
                _told.Remove(old);
            }

            _told[path] = now;
            app = _app;
        }

        // With several scanners nobody can say which one it was.
        _tell(new HelperReport(Scan: new ScanNews(_scanners.Count == 1 ? _scanners[0] : string.Empty, app, Path.GetFileName(path))));
    }

    /// <summary>The program's name when it has opened a part for scanning, or is made for nothing else.</summary>
    internal static string? Scanning(int process, bool onlyOwnPrograms = false)
    {
        const uint askAndRead = 0x410;
        const uint all = 3;
        if (process == 0 || OpenProcess(askAndRead, false, process) is not (not 0 and var handle))
        {
            return null;
        }

        try
        {
            var name = stackalloc char[260];
            var length = GetModuleFileNameEx(handle, 0, name, 260);
            var path = new string(name, 0, length);
            if (onlyOwnPrograms || IsForScanning(path))
            {
                return IsForScanning(path) ? Front.NameOf(path, process) : null;
            }

            var parts = stackalloc nint[1024];
            if (!EnumProcessModulesEx(handle, parts, 1024 * sizeof(nint), out var size, all))
            {
                return null;
            }

            for (var i = 0; i < Math.Min(1024, size / sizeof(nint)); i++)
            {
                if (PartsForScanning.Contains(new string(name, 0, GetModuleBaseName(handle, parts[i], name, 260))))
                {
                    return length > 0 ? Front.NameOf(path, process) : null;
                }
            }

            return null;
        }
        finally
        {
            CloseHandle(handle);
        }
    }

    internal static bool IsForScanning(string path) => ProgramsForScanning.Contains(path[(path.LastIndexOf('\\') + 1)..]);

    /// <summary>The scanners that Windows knows, by name. Making the list starts nothing on the scanner itself.</summary>
    internal static IReadOnlyList<string> Scanners()
    {
        const int isScanner = 1;
        var found = new List<string>();
        object? manager = null;
        try
        {
            if (Type.GetTypeFromProgID("WIA.DeviceManager") is not { } kind || (manager = Activator.CreateInstance(kind)) is null)
            {
                return [];
            }

            dynamic all = ((dynamic)manager).DeviceInfos;
            for (var i = 1; i <= all.Count; i++)
            {
                dynamic one = all[i];
                if ((int)one.Type == isScanner)
                {
                    found.Add((string)one.Properties["Name"].Value);
                }
            }
        }
        catch (COMException)
        {
            // Windows' part for scanners is switched off, or one went away just now. The next look asks again.
        }
        finally
        {
            if (manager is not null)
            {
                Marshal.FinalReleaseComObject(manager);
            }
        }

        return found;
    }

    private static List<string> FoldersOfPerson() =>
    [
        .. new[]
        {
            Environment.SpecialFolder.MyDocuments, Environment.SpecialFolder.MyPictures, Environment.SpecialFolder.DesktopDirectory,
            Environment.SpecialFolder.CommonDocuments, Environment.SpecialFolder.CommonPictures,
        }.Select(Environment.GetFolderPath).Append(Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile), "Downloads"))
            .Where(f => f.Length > 3).Distinct(StringComparer.OrdinalIgnoreCase),
    ];

    [LibraryImport("kernel32.dll")]
    private static partial nint OpenProcess(uint access, [MarshalAs(UnmanagedType.Bool)] bool inherit, int process);

    [LibraryImport("kernel32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static partial bool CloseHandle(nint handle);

    [LibraryImport("kernel32.dll", EntryPoint = "K32EnumProcessModulesEx")]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static partial bool EnumProcessModulesEx(nint process, nint* parts, int size, out int needed, uint which);

    [LibraryImport("kernel32.dll", EntryPoint = "K32GetModuleBaseNameW")]
    private static partial int GetModuleBaseName(nint process, nint part, char* name, int size);

    [LibraryImport("kernel32.dll", EntryPoint = "K32GetModuleFileNameExW")]
    private static partial int GetModuleFileNameEx(nint process, nint part, char* name, int size);
}
