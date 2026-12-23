using System.Runtime.InteropServices;
using DayDesk.Agent.Core;

namespace DayDesk.Agent.Helper;

/// <summary>
/// Tells what this person copies, while the company's switch for it is on. It has a thread of its own, because the
/// program that was copied from may take its time to hand the text over. What an app marks as not to be recorded, as
/// password managers do, is never read.
/// </summary>
internal sealed unsafe partial class ClipboardWatch : IDisposable
{
    private const uint PlainText = 13;

    /// <summary>The service keeps 1,000 characters of it.</summary>
    private const int LongestRead = 5000;

    /// <summary>One copy often reaches the clipboard in several steps.</summary>
    private const int SettlesMs = 150;
    private const long SameCopyMs = 2000;
    private const int MostTries = 10;

    private static readonly uint[] PictureKinds = [2, 8, 17];
    private static readonly uint NotForMonitors = RegisterClipboardFormat("ExcludeClipboardContentFromMonitorProcessing");
    private static readonly uint NotForViewers = RegisterClipboardFormat("Clipboard Viewer Ignore");
    private static readonly uint MayBeKept = RegisterClipboardFormat("CanIncludeInClipboardHistory");

    private readonly Action<HelperReport> _tell;
    private readonly Thread _thread;
    private volatile bool _isOn;
    private volatile Listener? _listener;

    public ClipboardWatch(Action<HelperReport> tell)
    {
        _tell = tell;
        _thread = new Thread(Listen) { IsBackground = true, Name = "Clipboard" };
        _thread.SetApartmentState(ApartmentState.STA);
        _thread.Start();
    }

    /// <summary>What was copied before it was switched on is never told.</summary>
    public bool IsOn
    {
        set => _isOn = value;
    }

    public void Dispose()
    {
        _isOn = false;
        _listener?.End();
    }

    private void Listen()
    {
        using var listener = new Listener(this);
        _listener = listener;
        Application.Run();
    }

    /// <summary>Null when it is nothing to be told. False when another program holds the clipboard just now.</summary>
    internal static bool TryRead(nint window, out CopyNews? news)
    {
        news = null;
        if (!OpenClipboard(window))
        {
            return false;
        }

        try
        {
            if (!IsClipboardFormatAvailable(NotForMonitors) && !IsClipboardFormatAvailable(NotForViewers) && Number(MayBeKept) != 0)
            {
                news = IsClipboardFormatAvailable(PlainText) ? Text() is { Length: > 0 } text ? new CopyNews(text) : null
                    : Array.Exists(PictureKinds, IsClipboardFormatAvailable) ? new CopyNews(IsImage: true) : null;
            }

            return true;
        }
        finally
        {
            CloseClipboard();
        }
    }

    private static string? Text()
    {
        var thing = GetClipboardData(PlainText);
        var place = thing == 0 ? null : (char*)GlobalLock(thing);
        if (place is null)
        {
            return null;
        }

        try
        {
            // Not more than there is, also when an app forgot the end of its text.
            var text = new ReadOnlySpan<char>(place, (int)Math.Min(LongestRead, GlobalSize(thing) / 2));
            var end = text.IndexOf('\0');
            return new string(end < 0 ? text : text[..end]);
        }
        finally
        {
            GlobalUnlock(thing);
        }
    }

    /// <summary>1 when the app says nothing about it.</summary>
    private static int Number(uint kind)
    {
        var thing = IsClipboardFormatAvailable(kind) ? GetClipboardData(kind) : 0;
        var place = thing == 0 || GlobalSize(thing) < sizeof(int) ? null : (int*)GlobalLock(thing);
        if (place is null)
        {
            return 1;
        }

        var number = *place;
        GlobalUnlock(thing);
        return number;
    }

    /// <summary>A window that nobody sees: Windows tells it each time that something is copied.</summary>
    private sealed class Listener : NativeWindow, IDisposable
    {
        private const int Copied = 0x31D;
        private const int Close = 0x10;
        private const nint OnlyForMessages = -3;
        private readonly ClipboardWatch _owner;
        private readonly System.Windows.Forms.Timer _settles = new() { Interval = SettlesMs };
        private int _tries;
        private (CopyNews What, long At)? _last;

        public Listener(ClipboardWatch owner)
        {
            _owner = owner;
            CreateHandle(new CreateParams { Parent = OnlyForMessages });
            _settles.Tick += (_, _) => Look();
            AddClipboardFormatListener(Handle);
        }

        public void End() => PostMessage(Handle, Close, 0, 0);

        public void Dispose()
        {
            _settles.Dispose();
            RemoveClipboardFormatListener(Handle);
            DestroyHandle();
        }

        protected override void WndProc(ref Message m)
        {
            if (m.Msg == Copied)
            {
                _settles.Stop();
                _tries = 0;
                _settles.Enabled = _owner._isOn;
            }
            else if (m.Msg == Close)
            {
                Application.ExitThread();
            }
            else
            {
                base.WndProc(ref m);
            }
        }

        private void Look()
        {
            _settles.Stop();
            if (!_owner._isOn)
            {
                return;
            }

            if (!TryRead(Handle, out var news))
            {
                _settles.Enabled = ++_tries < MostTries;
                return;
            }

            var now = Environment.TickCount64;
            if (news is not null && !(_last is { } last && last.What == news && now - last.At < SameCopyMs))
            {
                _last = (news, now);
                _owner._tell(new HelperReport(Copied: news));
            }
        }
    }

    [LibraryImport("user32.dll", EntryPoint = "RegisterClipboardFormatW", StringMarshalling = StringMarshalling.Utf16)]
    private static partial uint RegisterClipboardFormat(string name);

    [LibraryImport("user32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static partial bool AddClipboardFormatListener(nint window);

    [LibraryImport("user32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static partial bool RemoveClipboardFormatListener(nint window);

    [LibraryImport("user32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static partial bool IsClipboardFormatAvailable(uint kind);

    [LibraryImport("user32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static partial bool OpenClipboard(nint window);

    [LibraryImport("user32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static partial bool CloseClipboard();

    [LibraryImport("user32.dll")]
    private static partial nint GetClipboardData(uint kind);

    [LibraryImport("kernel32.dll")]
    private static partial void* GlobalLock(nint thing);

    [LibraryImport("kernel32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static partial bool GlobalUnlock(nint thing);

    [LibraryImport("kernel32.dll")]
    private static partial nuint GlobalSize(nint thing);

    [LibraryImport("user32.dll", EntryPoint = "PostMessageW")]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static partial bool PostMessage(nint window, int message, nint one, nint other);
}
