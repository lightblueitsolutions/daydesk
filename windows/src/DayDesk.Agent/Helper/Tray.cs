using System.ComponentModel;
using System.Diagnostics;
using System.Runtime.InteropServices;
using DayDesk.Agent.Core;

namespace DayDesk.Agent.Helper;

/// <summary>
/// The DayDesk sign in the taskbar with its menu, for people in Interactive mode, and Private time. Someone in whose
/// account Private time is on always has the sign, so that they can end it. In Interactive mode a reminder comes too,
/// because its window may be closed and what isn't captured is easily forgotten.
/// </summary>
internal sealed partial class Tray : IDisposable
{
    /// <summary>Long enough for the service to answer. After it, what the service says counts again.</summary>
    private const int LongestWaitMs = 10_000;

    private const int RemindEveryMs = 5 * 60_000;

    /// <summary>Long enough to see it and to reach its button.</summary>
    private const int RemindsForMs = 20_000;

    /// <summary>A click on the sign first closes the menu, because the menu isn't in front any more.</summary>
    private const long SameClickMs = 300;

    private readonly Action<bool> _want;
    private readonly Action _changed;
    private readonly System.Windows.Forms.Timer _wait = new() { Interval = LongestWaitMs };
    private readonly System.Windows.Forms.Timer _remind = new();
    private readonly int _remindsForMs;
    private NotifyIcon? _sign;
    private Icon? _picture;
    private TrayMenu? _menu;
    private PrivateTimeWindow? _window;
    private HelperOrders? _orders;
    private long _menuClosedAt;
    private volatile bool _isPausing;

    /// <param name="want">Tells the service what the person pressed.</param>
    /// <param name="changed">IsPausing has changed.</param>
    public Tray(Action<bool> want, Action changed, int remindEveryMs = RemindEveryMs, int remindsForMs = RemindsForMs)
    {
        (_want, _changed, _remindsForMs) = (want, changed, remindsForMs);
        _wait.Tick += (_, _) => Pause(false);
        _remind.Interval = remindEveryMs;
        _remind.Tick += (_, _) => Remind();
    }

    /// <summary>The person has pressed Start, and the service hasn't said anything yet. Nothing is captured from that moment on.</summary>
    public bool IsPausing => _isPausing;

    public void Follow(HelperOrders orders)
    {
        _orders = orders;
        if (_isPausing && orders.Private?.IsOn == true)
        {
            Pause(false);
        }

        if (orders.Tray || orders.Private?.IsOn == true)
        {
            ShowSign(orders.Private?.IsOn == true ? PrivateWords.SignWhenOn : "DayDesk");
        }
        else
        {
            HideSign();
        }

        _window?.Render(orders.Private);

        // In Background mode nothing shows by itself.
        _remind.Enabled = orders is { Tray: true, Private.IsOn: true };
        if (!orders.Tray && _window is { IsReminder: true, HasEnded: false } reminder)
        {
            reminder.Close();
        }
    }

    public void Dispose()
    {
        HideSign();
        _window?.Close();
        _wait.Dispose();
        _remind.Dispose();
    }

    /// <summary>The lines of the menu, from the top. What the site can't tell the program yet, such as the running task, isn't there.</summary>
    internal static IReadOnlyList<TrayLine> LinesFor(HelperOrders orders, Action<string> open, Action openPrivate)
    {
        List<TrayLine> lines = [];
        if (orders is { Tray: true, Links: { } links })
        {
            lines.Add(new TrayLine(PrivateWords.MyWork, new Uri(links.MyWork).Host, Look.DrawBoard, () => open(links.MyWork)));
            lines.Add(new TrayLine(PrivateWords.MyDay, PrivateWords.MyDayIs, Look.DrawClock, () => open(links.MyDay)));
        }

        if (orders.Private is not null)
        {
            lines.Add(new TrayLine(PrivateWords.Title, PrivateWords.PauseAll, Look.DrawEyeOff, openPrivate));
        }

        return lines;
    }

    internal static Icon PictureOf(int size)
    {
        using var bitmap = new Bitmap(size, size, System.Drawing.Imaging.PixelFormat.Format32bppArgb);
        using (var canvas = Graphics.FromImage(bitmap))
        {
            Look.DrawSign(canvas, new RectangleF(0, 0, size, size));
        }

        var handle = bitmap.GetHicon();
        using var borrowed = Icon.FromHandle(handle);
        var own = (Icon)borrowed.Clone();
        DestroyIcon(handle);
        return own;
    }

    private void ShowSign(string name)
    {
        if (_sign is null)
        {
            _picture = PictureOf(SystemInformation.SmallIconSize.Width);
            _sign = new NotifyIcon { Icon = _picture };
            _sign.MouseUp += (_, _) => OpenMenu();
        }

        _sign.Text = name;
        _sign.Visible = true;
    }

    private void HideSign()
    {
        _menu?.Close();
        _sign?.Dispose();
        _picture?.Dispose();
        (_sign, _picture) = (null, null);
    }

    private void OpenMenu()
    {
        if (_orders is not { } orders || _menu is not null || Environment.TickCount64 - _menuClosedAt < SameClickMs)
        {
            return;
        }

        var lines = LinesFor(orders, Open, OpenPrivate);
        if (lines.Count == 0)
        {
            return;
        }

        _menu = new TrayMenu(lines);
        _menu.FormClosed += (_, _) =>
        {
            _menuClosedAt = Environment.TickCount64;
            _menu?.Dispose();
            _menu = null;
        };
        _menu.OpenAt(Cursor.Position);
    }

    internal void OpenPrivate()
    {
        // These two go by themselves. Whoever opens the window wants one that stays.
        if (_window is { HasEnded: true } or { IsReminder: true })
        {
            _window.Close();
        }

        if (_window is null)
        {
            _window = new PrivateTimeWindow(_orders?.Private, Want);
            _window.FormClosed += (_, _) =>
            {
                _window = null;
                if (_remind.Enabled)
                {
                    // They have just read it.
                    _remind.Stop();
                    _remind.Start();
                }
            };
            _window.Show();
        }

        _window.Activate();
    }

    private void Remind()
    {
        if (_window is null)
        {
            _window = new PrivateTimeWindow(_orders?.Private, Want, remindsForMs: _remindsForMs);
            _window.FormClosed += (_, _) => _window = null;
            _window.Show();
        }
    }

    private void Want(bool isOn)
    {
        if (isOn)
        {
            Pause(true);
        }

        _want(isOn);
    }

    private void Pause(bool isIt)
    {
        _wait.Stop();
        _wait.Enabled = isIt;
        if (_isPausing != isIt)
        {
            _isPausing = isIt;
            _changed();
        }
    }

    /// <summary>In the browser that this person uses.</summary>
    private static void Open(string address)
    {
        try
        {
            Process.Start(new ProcessStartInfo(address) { UseShellExecute = true })?.Dispose();
        }
        catch (Exception problem) when (problem is Win32Exception or FileNotFoundException)
        {
            // This Windows account has no browser.
        }
    }

    [LibraryImport("user32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static partial bool DestroyIcon(nint icon);
}
