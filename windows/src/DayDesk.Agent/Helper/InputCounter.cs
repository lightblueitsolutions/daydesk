using System.Runtime.InteropServices;
using DayDesk.Agent.Core;

namespace DayDesk.Agent.Helper;

/// <summary>What the keyboard and the mouse did since the last time it was asked.</summary>
internal readonly record struct InputCount(int Keys, int Clicks, bool Mouse);

/// <summary>
/// Counts key presses and clicks. Windows tells it about each one; it adds one to a number and forgets
/// it. Which key it was is never written down, sent or shown. It hears nothing while it is off, so
/// nothing is counted before the notice is confirmed or on a locked screen.
/// </summary>
internal sealed partial class InputCounter : NativeWindow, IDisposable
{
    private const int InputMessage = 0xFF;
    private const uint HearAlways = 0x100;
    private const uint HearNoMore = 0x1;
    private const int HeaderSize = 24;
    private const int LargestMessage = 128;

    /// <summary>Only to count a key that stays down once: Windows repeats it many times a second.</summary>
    private readonly HashSet<int> _down = [];
    private readonly Lock _gate = new();
    private readonly SteadyWatch? _steady;
    private int _keys;
    private int _clicks;
    private bool _mouse;
    private bool _heard;
    private uint _lastInput;
    private Point _lastPlace;
    private long _unheardKeyAt;
    private bool _isUnheard;
    private bool _isOn;

    /// <param name="steady">Hears when something was moved, clicked or pressed, to notice a pace that no hand has.</param>
    public InputCounter(SteadyWatch? steady = null)
    {
        _steady = steady;
        const nint messagesOnly = -3;
        CreateHandle(new CreateParams { Parent = messagesOnly });
    }

    /// <summary>Call it on the thread that made it. It stays as it was when Windows refuses, so ask again then.</summary>
    public bool IsOn
    {
        get => _isOn;
        set
        {
            if (_isOn == value)
            {
                return;
            }

            const ushort general = 1;
            const ushort mouse = 2;
            const ushort keyboard = 6;
            Device[] devices =
            [
                new() { Page = general, Usage = mouse, Flags = value ? HearAlways : HearNoMore, Window = value ? Handle : 0 },
                new() { Page = general, Usage = keyboard, Flags = value ? HearAlways : HearNoMore, Window = value ? Handle : 0 },
            ];
            _isOn = RegisterRawInputDevices(devices, devices.Length, Marshal.SizeOf<Device>()) ? value : _isOn;
            lock (_gate)
            {
                _down.Clear();
                _isUnheard = false;
                (_keys, _clicks, _mouse, _heard) = (0, 0, false, false);
                (_lastInput, _lastPlace) = (LastInput(), Cursor.Position);
            }
        }
    }

    /// <summary>The counts since the last call, from any thread.</summary>
    public InputCount Take()
    {
        lock (_gate)
        {
            var (lastInput, place) = (LastInput(), Cursor.Position);
            var isUnheard = !_heard && lastInput != _lastInput;
            if (isUnheard && !_isUnheard)
            {
                // Windows may be about to tell it. The next look knows.
                _isUnheard = true;
                var soFar = new InputCount(_keys, _clicks, _mouse);
                (_keys, _clicks, _mouse) = (0, 0, false);
                return soFar;
            }

            _isUnheard = false;
            if (isUnheard)
            {
                // It can have been a key.
                _steady?.Pressed(Now());
                // Windows doesn't say what is typed into a window with administrator rights, only that
                // someone is there. One key a minute says so too, and never makes a typing speed.
                if (place != _lastPlace)
                {
                    _mouse = true;
                }
                else if (Environment.TickCount64 - _unheardKeyAt >= 60_000)
                {
                    _unheardKeyAt = Environment.TickCount64;
                    _keys++;
                }
            }

            var count = new InputCount(_keys, _clicks, _mouse);
            (_keys, _clicks, _mouse, _heard, _lastInput, _lastPlace) = (0, 0, false, false, lastInput, place);
            return count;
        }
    }

    public void Dispose()
    {
        IsOn = false;
        DestroyHandle();
    }

    protected override unsafe void WndProc(ref Message m)
    {
        if (m.Msg == InputMessage)
        {
            const uint contents = 0x10000003;
            var bytes = stackalloc byte[LargestMessage];
            var size = LargestMessage;
            if (GetRawInputData(m.LParam, contents, bytes, ref size, HeaderSize) > HeaderSize)
            {
                Count(new ReadOnlySpan<byte>(bytes, LargestMessage), WhenSent());
            }
        }

        base.WndProc(ref m);
    }

    /// <summary>On the stopwatch by which the pace is judged.</summary>
    public static TimeSpan Now() => TimeSpan.FromMilliseconds(Environment.TickCount64);

    /// <summary>When the message on hand was sent. This thread can be busy for a while before it reads one.</summary>
    private static TimeSpan WhenSent()
    {
        var now = Environment.TickCount64;
        return TimeSpan.FromMilliseconds(now - Math.Max(0, unchecked((int)now - GetMessageTime())));
    }

    internal void Count(ReadOnlySpan<byte> message, TimeSpan at = default)
    {
        const int mouse = 0;
        const int keyboard = 1;
        var body = message[HeaderSize..];
        lock (_gate)
        {
            _heard = true;
            switch (BitConverter.ToInt32(message))
            {
                case mouse:
                    // Left, right, middle and the two at the side, each as it goes down.
                    const int goingDown = 0x1 | 0x4 | 0x10 | 0x40 | 0x100;
                    var clicks = int.PopCount(BitConverter.ToUInt16(body[4..]) & goingDown);
                    _clicks += clicks;
                    if (clicks > 0)
                    {
                        _steady?.Clicked(at);
                    }

                    if (BitConverter.ToInt32(body[12..]) != 0 || BitConverter.ToInt32(body[16..]) != 0)
                    {
                        _steady?.Moved(at);
                    }

                    _mouse |= BitConverter.ToInt32(body[12..]) != 0 || BitConverter.ToInt32(body[16..]) != 0 || BitConverter.ToUInt16(body[4..]) != 0;
                    break;
                case keyboard:
                    if ((BitConverter.ToUInt16(body[2..]) & 1) == 0)
                    {
                        // Any key, also one that types nothing.
                        _steady?.Pressed(at);
                    }

                    CountKey(BitConverter.ToUInt16(body), BitConverter.ToUInt16(body[2..]), BitConverter.ToUInt16(body[6..]));
                    break;
            }
        }
    }

    private void CountKey(int place, int flags, int key)
    {
        const int goesUp = 1;
        const int second = 2;
        const int partOfAnother = 255;

        // Shift, Ctrl, Alt and the Windows key type nothing by themselves.
        if (key is partOfAnother or (>= 0x10 and <= 0x12) or (>= 0xA0 and <= 0xA5) or 0x5B or 0x5C)
        {
            return;
        }

        var which = place | ((flags & second) << 16) | (place == 0 ? key << 20 : 0);
        if ((flags & goesUp) != 0)
        {
            _down.Remove(which);
        }
        else if (_down.Add(which))
        {
            _keys++;
        }
    }

    private static uint LastInput()
    {
        var info = new LastInputInfo { Size = Marshal.SizeOf<LastInputInfo>() };
        return GetLastInputInfo(ref info) ? info.Tick : 0;
    }

    [LibraryImport("user32.dll")]
    private static partial int GetMessageTime();

    [LibraryImport("user32.dll", SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static partial bool RegisterRawInputDevices([In] Device[] devices, int count, int size);

    [LibraryImport("user32.dll")]
    private static unsafe partial int GetRawInputData(nint input, uint what, byte* data, ref int size, int headerSize);

    [LibraryImport("user32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static partial bool GetLastInputInfo(ref LastInputInfo info);

    [StructLayout(LayoutKind.Sequential)]
    private struct Device
    {
        public ushort Page;
        public ushort Usage;
        public uint Flags;
        public nint Window;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct LastInputInfo
    {
        public int Size;
        public uint Tick;
    }
}
