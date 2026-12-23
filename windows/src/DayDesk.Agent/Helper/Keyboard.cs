using System.Runtime.InteropServices;

namespace DayDesk.Agent.Helper;

/// <summary>Presses Enter, and no other key. DayDesk needs it for one thing: to leave a site that is blocked.</summary>
internal static partial class Keyboard
{
    public static void PressEnter()
    {
        const int keyboard = 1;
        const ushort enter = 0x0D;
        const uint up = 2;
        Input[] both = [new() { Type = keyboard, Key = enter }, new() { Type = keyboard, Key = enter, Flags = up }];
        _ = SendInput(both.Length, both, Marshal.SizeOf<Input>());
    }

    /// <summary>Whether Shift, Ctrl, Alt or the Windows key is down. Enter would do something else then.</summary>
    public static bool IsHeld() => Array.Exists((Keys[])[Keys.ShiftKey, Keys.ControlKey, Keys.Menu, Keys.LWin, Keys.RWin], k => GetAsyncKeyState(k) < 0);

    [LibraryImport("user32.dll")]
    private static partial short GetAsyncKeyState(Keys key);

    [LibraryImport("user32.dll")]
    private static partial uint SendInput(int count, [In] Input[] inputs, int size);

    /// <summary>Windows' INPUT for the keyboard, as long as its largest kind, that of the mouse.</summary>
    [StructLayout(LayoutKind.Explicit, Size = 40)]
    private struct Input
    {
        [FieldOffset(0)]
        public int Type;

        [FieldOffset(8)]
        public ushort Key;

        [FieldOffset(12)]
        public uint Flags;
    }
}
