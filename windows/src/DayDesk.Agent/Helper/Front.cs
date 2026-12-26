using System.Collections.Concurrent;
using System.Diagnostics;
using System.Runtime.InteropServices;
using DayDesk.Agent.Core;
using Microsoft.Win32;

namespace DayDesk.Agent.Helper;

/// <summary>Says which program and which page is in front.</summary>
internal sealed partial class Front
{
    /// <summary>Compare is asked twice a second. A browser that has just begun shows its box only after a while.</summary>
    private const int EnoughLooks = 90;
    private const int MostWindows = 200;
    private static readonly TimeSpan JustBefore = TimeSpan.FromSeconds(3);

    private readonly Browsers _browsers = new();
    private readonly ConcurrentDictionary<string, string> _names = new(StringComparer.OrdinalIgnoreCase);

    /// <summary>How often a browser's window was in front without an address box. Only Compare uses it.</summary>
    private readonly Dictionary<nint, int> _withoutBox = [];
    private volatile HashSet<string>? _registered;
    private long _registeredAt;
    private volatile Seen? _lastSeen;
    private volatile string? _newNotepad;

    /// <summary>
    /// Only the program's name. It takes no time, so it can be asked at the very moment that something happens. While one
    /// window closes and the next one comes, nothing is in front: then it is the one that was there just before.
    /// </summary>
    public string? AppNow() => ProgramInFront(out _, out var process, out var isBetween) is { } program ? KnownAs(program, process)
        : isBetween && _lastSeen is { } last && Stopwatch.GetElapsedTime(last.At) < JustBefore ? last.App : null;

    /// <summary>
    /// What runs in this Windows account: each program as people know it, and by its file. Only what is known to move or
    /// click by itself is picked from it, and nothing else is ever told.
    /// </summary>
    public IEnumerable<string> Running()
    {
        using var here = Process.GetCurrentProcess();
        var session = here.SessionId;
        foreach (var one in Process.GetProcesses())
        {
            using (one)
            {
                if (one.SessionId == session && ProgramOf(one.Id) is { } program)
                {
                    yield return KnownAs(program, one.Id);
                    yield return Path.GetFileNameWithoutExtension(program);
                }
            }
        }
    }

    /// <summary>Null when nothing is in front, for example on Windows' own secure screen.</summary>
    public FrontWindow? Now() => Look().Window;

    /// <summary>The same, with what a productivity profile could say something about, and its main window.</summary>
    public (FrontWindow? Window, ProfileName? Named, long Main) Look()
    {
        if (ProgramInFront(out var window, out var process, out _) is not { } program)
        {
            return default;
        }

        var file = Path.GetFileNameWithoutExtension(program);
        if (file.Equals("LockApp", StringComparison.OrdinalIgnoreCase))
        {
            return default;
        }

        var name = KnownAs(program, process);
        _lastSeen = new Seen(name, Stopwatch.GetTimestamp());
        var windowClass = ClassOf(window);
        var title = windowClass is "Progman" or "WorkerW" or "Shell_TrayWnd" ? null : WindowTitle.Of(program, TitleOf(window));
        if (BrowserFamily.KindOf(file, windowClass, IsRegistered) is not { } kind)
        {
            // A browser that shows no site is nothing that a profile knows.
            return (new FrontWindow(name, title), HidesSites(file, windowClass) ? null : ProfileName.Of(file, name, isBrowser: false, null), MainOf(window, process));
        }

        // Until it is known for sure that the window isn't private, its title stays out.
        var page = _browsers.Ask(window, kind, title);
        return (
            new FrontWindow(name, page?.IsPrivate == false ? title : null, page?.Address, page?.IsPrivate == true),
            ProfileName.Of(file, name, isBrowser: true, page?.Address), MainOf(window, process));
    }

    /// <summary>The window in front, to compare it with what is blocked. For one caller at a time.</summary>
    public InFront? Compare()
    {
        if (ProgramInFront(out var window, out var process, out _) is not { } program)
        {
            return null;
        }

        var file = Path.GetFileNameWithoutExtension(program);
        var windowClass = ClassOf(window);
        var main = MainOf(window, process);
        var here = new InFront(main, process, file, KnownAs(program, process), null, BrowserSight.None, CanClose: IsWindowEnabled(main));
        if (BrowserFamily.KindOf(file, windowClass, IsRegistered) is not { } kind)
        {
            return here with { Sight = !IsOfFirefox(file, windowClass) && IsRegistered(file) ? BrowserSight.Hides : BrowserSight.None };
        }

        if (_browsers.Ask(window, kind, TitleOf(window)) is not { } page || main != window)
        {
            return here with { Sight = BrowserSight.Reads };
        }

        // A window that has shown its box once is one that tells.
        if (_withoutBox.Count > MostWindows)
        {
            _withoutBox.Clear();
        }

        var looks = _withoutBox[window] = page.HasBox ? int.MinValue : _withoutBox.GetValueOrDefault(window) is >= 0 and var before ? before + 1 : int.MinValue;
        return here with { Address = page.Address, IsEmpty = page.IsEmpty, Sight = looks > EnoughLooks ? BrowserSight.Hides : BrowserSight.Reads };
    }

    private bool HidesSites(string file, string windowClass) => IsOfFirefox(file, windowClass) || IsRegistered(file);

    /// <summary>Firefox and its kin open with a small window that has no bars yet.</summary>
    private static bool IsOfFirefox(string file, string windowClass) =>
        windowClass.StartsWith("Mozilla", StringComparison.Ordinal) || file.Equals("firefox", StringComparison.OrdinalIgnoreCase);

    private static nint MainOf(nint window, int process)
    {
        const uint mainWindow = 3;
        var main = GetAncestor(window, mainWindow);

        // The question of an add-in can stand before the window of another program, which isn't meant.
        return main != 0 && ProcessOf(main) == process ? main : window;
    }

    internal static void Bring(nint window) => SetForegroundWindow(window);

    internal static bool IsOpen(long window) => IsWindow((nint)window) && IsWindowVisible((nint)window);

    public void SendAway(nint window, string address) => _browsers.Open(window, address);

    /// <summary>Windows keeps a list of the browsers that were installed.</summary>
    private bool IsRegistered(string file)
    {
        const int readAgainMs = 600_000;
        var known = _registered;
        if (known is null || Environment.TickCount64 - Interlocked.Read(ref _registeredAt) > readAgainMs)
        {
            Interlocked.Exchange(ref _registeredAt, Environment.TickCount64);
            _registered = known = [.. new[] { Registry.LocalMachine, Registry.CurrentUser }.SelectMany(BrowsersIn)];
        }

        return known.Contains(file.ToUpperInvariant());

        static IEnumerable<string> BrowsersIn(RegistryKey root)
        {
            using var list = root.OpenSubKey(@"SOFTWARE\Clients\StartMenuInternet");
            foreach (var name in list?.GetSubKeyNames() ?? [])
            {
                using var command = list!.OpenSubKey($@"{name}\shell\open\command");
                if (command?.GetValue(null) is string { Length: > 0 } path)
                {
                    yield return Path.GetFileNameWithoutExtension(path[0] == '"' ? path[1..].Split('"')[0] : path).ToUpperInvariant();
                }
            }
        }
    }

    /// <param name="isBetween">Whether nothing is in front yet, because one window has closed and the next one is still coming.</param>
    private static string? ProgramInFront(out nint window, out int process, out bool isBetween)
    {
        window = GetForegroundWindow();
        _ = GetWindowThreadProcessId(window, out process);
        isBetween = window == 0;
        if (isBetween || ProgramOf(process) is not { } program)
        {
            return null;
        }

        if (!IsFrame(program))
        {
            return program;
        }

        // Apps from the Store stand in a frame that belongs to Windows. For a moment it is there without its app.
        var inside = InsideOf(window);
        isBetween = inside == 0;
        if (isBetween)
        {
            return null;
        }

        _ = GetWindowThreadProcessId(inside, out process);
        return ProgramOf(process) ?? program;
    }

    /// <summary>The program in front as Windows counts them, or 0. Of an app from the Store it is the app, not its frame.</summary>
    internal static int ProcessInFront()
    {
        return ProgramInFront(out _, out var process, out _) is null ? 0 : process;
    }

    private static int ProcessOf(nint window)
    {
        var inside = IsFrame(ProgramOf(window)) ? InsideOf(window) : 0;
        _ = GetWindowThreadProcessId(inside != 0 ? inside : window, out var process);
        return process;
    }

    private static bool IsFrame(string? program) =>
        Path.GetFileNameWithoutExtension(program ?? string.Empty).Equals("ApplicationFrameHost", StringComparison.OrdinalIgnoreCase);

    /// <summary>What is kept of the name of something that was printed.</summary>
    public string? PrintedAs(string? document) => WindowTitle.OfPrinted(_newNotepad, document);

    private string KnownAs(string program, int process)
    {
        if (_names.TryGetValue(program, out var known))
        {
            return known;
        }

        var name = NameOf(program, process, out var isSure);
        if (WindowTitle.IsNewNotepad(program))
        {
            _newNotepad = name;
        }

        return isSure ? _names.GetOrAdd(program, name) : name;
    }

    /// <summary>As people know it: "Microsoft Excel", not "EXCEL.EXE".</summary>
    internal static string NameOf(string program, int process) => NameOf(program, process, out _);

    private static string NameOf(string program, int process, out bool isSure)
    {
        var (description, product) = AboutOf(program);
        isSure = true;
        var inStore = ProgramName.IsKnown(description) ? null : StoreApp.NameOf(process, out isSure);
        return ProgramName.Of(description, inStore, product, Path.GetFileName(program));
    }

    private static (string? Description, string? Product) AboutOf(string program)
    {
        try
        {
            var about = FileVersionInfo.GetVersionInfo(program);
            return (about.FileDescription, about.ProductName);
        }
        catch (FileNotFoundException)
        {
            // Some programs of the Store can't be looked at.
            return default;
        }
    }

    internal static unsafe string TitleOf(nint window)
    {
        const int longest = 1000;
        var text = stackalloc char[longest];
        return new string(text, 0, GetWindowText(window, text, longest));
    }

    private static unsafe string ClassOf(nint window)
    {
        const int longest = 256;
        var text = stackalloc char[longest];
        return new string(text, 0, GetClassName(window, text, longest));
    }

    private static nint InsideOf(nint frame)
    {
        _ = GetWindowThreadProcessId(frame, out var owner);
        for (var child = FindWindowEx(frame, 0, null, null); child != 0; child = FindWindowEx(frame, child, null, null))
        {
            _ = GetWindowThreadProcessId(child, out var other);
            if (other != owner)
            {
                return child;
            }
        }

        return 0;
    }

    private static string? ProgramOf(nint window)
    {
        _ = GetWindowThreadProcessId(window, out var process);
        return ProgramOf(process);
    }

    private static unsafe string? ProgramOf(int process)
    {
        const uint onlyItsName = 0x1000;
        var handle = OpenProcess(onlyItsName, inherit: false, process);
        if (handle == 0)
        {
            return null;
        }

        try
        {
            var length = 2000;
            var path = stackalloc char[length];
            return QueryFullProcessImageName(handle, 0, path, ref length) ? new string(path, 0, length) : null;
        }
        finally
        {
            CloseHandle(handle);
        }
    }

    private sealed record Seen(string App, long At);

    [LibraryImport("user32.dll")]
    internal static partial nint GetForegroundWindow();

    [LibraryImport("user32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static partial bool SetForegroundWindow(nint window);

    [LibraryImport("user32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static partial bool IsWindowEnabled(nint window);

    [LibraryImport("user32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static partial bool IsWindow(nint window);

    [LibraryImport("user32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static partial bool IsWindowVisible(nint window);

    [LibraryImport("user32.dll")]
    private static partial nint GetAncestor(nint window, uint which);

    [LibraryImport("user32.dll", EntryPoint = "GetWindowTextW")]
    private static unsafe partial int GetWindowText(nint window, char* text, int longest);

    [LibraryImport("user32.dll", EntryPoint = "GetClassNameW")]
    private static unsafe partial int GetClassName(nint window, char* text, int longest);

    [LibraryImport("user32.dll")]
    private static partial uint GetWindowThreadProcessId(nint window, out int process);

    [LibraryImport("user32.dll", EntryPoint = "FindWindowExW", StringMarshalling = StringMarshalling.Utf16)]
    private static partial nint FindWindowEx(nint parent, nint after, string? kind, string? title);

    [LibraryImport("kernel32.dll")]
    private static partial nint OpenProcess(uint rights, [MarshalAs(UnmanagedType.Bool)] bool inherit, int process);

    [LibraryImport("kernel32.dll", EntryPoint = "QueryFullProcessImageNameW")]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static unsafe partial bool QueryFullProcessImageName(nint process, int flags, char* path, ref int length);

    [LibraryImport("kernel32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static partial bool CloseHandle(nint handle);
}
