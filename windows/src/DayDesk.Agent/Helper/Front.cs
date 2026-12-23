using System.Collections.Concurrent;
using System.Diagnostics;
using System.Runtime.InteropServices;
using DayDesk.Agent.Core;

namespace DayDesk.Agent.Helper;

/// <summary>Says which program and which page is in front.</summary>
internal sealed partial class Front
{
    private readonly Browsers _browsers = new();
    private readonly ConcurrentDictionary<string, string> _names = new(StringComparer.OrdinalIgnoreCase);

    /// <summary>Only the program's name. It takes no time, so it can be asked at the very moment that something happens.</summary>
    public string? AppNow() => ProgramInFront(out _) is { } program ? _names.GetOrAdd(program, NameOf) : null;

    /// <summary>Null when nothing is in front, for example on Windows' own secure screen.</summary>
    public FrontWindow? Now()
    {
        if (ProgramInFront(out var window) is not { } program)
        {
            return null;
        }

        var file = Path.GetFileNameWithoutExtension(program);
        if (file.Equals("LockApp", StringComparison.OrdinalIgnoreCase))
        {
            return null;
        }

        var name = _names.GetOrAdd(program, NameOf);
        var windowClass = ClassOf(window);
        var title = windowClass is "Progman" or "WorkerW" or "Shell_TrayWnd" ? null : TitleOf(window);
        if (Browsers.KindOf(file, windowClass) is not { } kind)
        {
            return new FrontWindow(name, title);
        }

        // Until it is known for sure that the window isn't private, its title stays out.
        var page = _browsers.Ask(window, kind, title);
        return new FrontWindow(name, page?.IsPrivate == false ? title : null, page?.Address, page?.IsPrivate == true);
    }

    private static string? ProgramInFront(out nint window)
    {
        window = GetForegroundWindow();
        if (window == 0 || ProgramOf(window) is not { } program)
        {
            return null;
        }

        // Apps from the Store stand in a frame that belongs to Windows.
        return IsFrame(window)
            ? InsideOf(window) is var inside and not 0 ? ProgramOf(inside) ?? program : program : program;
    }

    /// <summary>The program in front as Windows counts them, or 0. Of an app from the Store it is the app, not its frame.</summary>
    internal static int ProcessInFront()
    {
        if (ProgramInFront(out var window) is null)
        {
            return 0;
        }

        var inside = IsFrame(window) ? InsideOf(window) : 0;
        _ = GetWindowThreadProcessId(inside != 0 ? inside : window, out var process);
        return process;
    }

    private static bool IsFrame(nint window) =>
        Path.GetFileNameWithoutExtension(ProgramOf(window) ?? string.Empty).Equals("ApplicationFrameHost", StringComparison.OrdinalIgnoreCase);

    /// <summary>As people know it: "Microsoft Excel", not "EXCEL.EXE".</summary>
    internal static string NameOf(string program)
    {
        try
        {
            if (FileVersionInfo.GetVersionInfo(program).FileDescription?.Trim() is { Length: > 0 } name)
            {
                return name;
            }
        }
        catch (FileNotFoundException)
        {
            // Some programs of the Store can't be looked at. Their file's name is what is left.
        }

        return Path.GetFileNameWithoutExtension(program);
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

    private static unsafe string? ProgramOf(nint window)
    {
        const uint onlyItsName = 0x1000;
        _ = GetWindowThreadProcessId(window, out var process);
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

    [LibraryImport("user32.dll")]
    internal static partial nint GetForegroundWindow();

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
