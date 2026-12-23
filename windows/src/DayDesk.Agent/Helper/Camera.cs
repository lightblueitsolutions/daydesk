using System.ComponentModel;
using System.Runtime.InteropServices;
using SkiaSharp;

namespace DayDesk.Agent.Helper;

/// <summary>One screen as it is now, in memory only.</summary>
internal sealed partial class Camera : IDisposable
{
    private const int Copy = 0x00CC0020;
    private const int WithLayeredWindows = 0x40000000;

    private readonly Rectangle _place;
    private readonly nint _memory;
    private readonly nint _picture;
    private readonly nint _before;
    private readonly nint _pixels;

    public Camera(Rectangle place)
    {
        _place = place;
        _memory = CreateCompatibleDC(0);
        var kind = new PictureKind { Size = 40, Width = place.Width, Height = -place.Height, Planes = 1, Bits = 32 };
        _picture = CreateDIBSection(_memory, in kind, 0, out _pixels, 0, 0);
        if (_memory == 0 || _picture == 0)
        {
            Dispose();
            throw new Win32Exception("There is no room for a picture of the screen.");
        }

        _before = SelectObject(_memory, _picture);
    }

    /// <summary>Throws when Windows shows a screen of its own, such as the one that asks for a password.</summary>
    public SKBitmap Take(bool withPointer = false)
    {
        var screen = GetDC(0);
        try
        {
            if (screen == 0 || !BitBlt(_memory, 0, 0, _place.Width, _place.Height, screen, _place.X, _place.Y, Copy | WithLayeredWindows))
            {
                throw new Win32Exception("The screen can't be seen now.");
            }
        }
        finally
        {
            _ = ReleaseDC(0, screen);
        }

        if (withPointer)
        {
            DrawPointer();
        }

        GdiFlush();
        var bitmap = new SKBitmap();
        bitmap.InstallPixels(new SKImageInfo(_place.Width, _place.Height, SKColorType.Bgra8888, SKAlphaType.Opaque), _pixels, _place.Width * 4);
        return bitmap;
    }

    public void Dispose()
    {
        if (_before != 0)
        {
            SelectObject(_memory, _before);
        }

        if (_picture != 0)
        {
            DeleteObject(_picture);
        }

        if (_memory != 0)
        {
            DeleteDC(_memory);
        }
    }

    private void DrawPointer()
    {
        const int isShown = 1;
        const int normal = 3;
        var pointer = new Pointer { Size = Marshal.SizeOf<Pointer>() };
        if (!GetCursorInfo(ref pointer) || pointer.Flags != isShown || !GetIconInfo(pointer.Handle, out var icon))
        {
            return;
        }

        DrawIconEx(_memory, pointer.X - _place.X - icon.HotX, pointer.Y - _place.Y - icon.HotY, pointer.Handle, 0, 0, 0, 0, normal);
        foreach (var part in (nint[])[icon.Mask, icon.Colour])
        {
            if (part != 0)
            {
                DeleteObject(part);
            }
        }
    }

    [LibraryImport("user32.dll")]
    private static partial nint GetDC(nint window);

    [LibraryImport("user32.dll")]
    private static partial int ReleaseDC(nint window, nint screen);

    [LibraryImport("gdi32.dll")]
    private static partial nint CreateCompatibleDC(nint like);

    [LibraryImport("gdi32.dll")]
    private static partial nint CreateDIBSection(nint memory, in PictureKind kind, uint colours, out nint pixels, nint section, uint offset);

    [LibraryImport("gdi32.dll")]
    private static partial nint SelectObject(nint memory, nint thing);

    [LibraryImport("gdi32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static partial bool DeleteObject(nint thing);

    [LibraryImport("gdi32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static partial bool DeleteDC(nint memory);

    [LibraryImport("gdi32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static partial bool GdiFlush();

    [LibraryImport("gdi32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static partial bool BitBlt(nint to, int x, int y, int width, int height, nint from, int fromX, int fromY, int how);

    [LibraryImport("user32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static partial bool GetCursorInfo(ref Pointer pointer);

    [LibraryImport("user32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static partial bool GetIconInfo(nint icon, out IconParts parts);

    [LibraryImport("user32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static partial bool DrawIconEx(nint on, int x, int y, nint icon, int width, int height, uint step, nint brush, uint how);

    [StructLayout(LayoutKind.Sequential)]
    private struct PictureKind
    {
        public int Size;
        public int Width;
        public int Height;
        public ushort Planes;
        public ushort Bits;
        public int Compression;
        public int Bytes;
        public int AcrossPerMetre;
        public int DownPerMetre;
        public int Colours;
        public int Important;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct Pointer
    {
        public int Size;
        public int Flags;
        public nint Handle;
        public int X;
        public int Y;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct IconParts
    {
        public int IsIcon;
        public int HotX;
        public int HotY;
        public nint Mask;
        public nint Colour;
    }
}
