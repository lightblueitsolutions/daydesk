using System.ComponentModel;
using System.Runtime.InteropServices;
using DayDesk.Agent.Core;
using SkiaSharp;

namespace DayDesk.Agent.Helper;

/// <summary>
/// Draws the pages of a print job from what Windows keeps of it. It runs in the person's own account and with no
/// more rights than theirs. Use it on one thread.
/// </summary>
internal abstract partial class PrintedPages : IDisposable
{
    /// <summary>docs/device-messages.md, page-link.</summary>
    private const int LongestSide = 1600;

    public abstract int Count { get; }

    /// <summary>Null when this printer has a language of its own, or when nothing can be drawn of it.</summary>
    public static PrintedPages? Of(byte[] file)
    {
        var spool = SpoolFile.Of(file);
        return spool.Kind switch
        {
            SpoolKind.Pictures => new FromPictures(file, spool.Pages),
            SpoolKind.Xps => new XpsPages(file),
            _ => null,
        };
    }

    /// <summary>One page as a WebP picture. Counts from 0.</summary>
    public byte[] Draw(int page)
    {
        using var picture = DrawPage(page);
        return Pictures.WritePage(picture);
    }

    public virtual void Dispose()
    {
    }

    protected abstract SKBitmap DrawPage(int page);

    protected static (int Width, int Height, double Scale) Fit(double width, double height)
    {
        if (width <= 0 || height <= 0 || double.IsNaN(width * height))
        {
            throw new InvalidDataException("A page without a size.");
        }

        var scale = LongestSide / Math.Max(width, height);
        return (Math.Max(1, (int)(width * scale)), Math.Max(1, (int)(height * scale)), scale);
    }

    private sealed partial class FromPictures(byte[] file, IReadOnlyList<Range> pages) : PrintedPages
    {
        public override int Count => pages.Count;

        protected override SKBitmap DrawPage(int page)
        {
            var bytes = file[pages[page]];
            var picture = SetEnhMetaFileBits((uint)bytes.Length, bytes);
            if (picture == 0)
            {
                throw new Win32Exception("Windows doesn't take this page.");
            }

            try
            {
                var head = MemoryMarshal.Read<Head>(bytes);
                var (width, height, _) = Fit(head.PaperWidth, head.PaperHeight);

                // The frame is where on the paper the drawing is, in hundredths of a millimetre.
                var (across, down) = (width / (head.PaperWidth * 100.0), height / (head.PaperHeight * 100.0));
                var place = new Box
                {
                    Left = (int)(head.Frame.Left * across),
                    Top = (int)(head.Frame.Top * down),
                    Right = (int)(head.Frame.Right * across),
                    Bottom = (int)(head.Frame.Bottom * down),
                };
                using var paper = new Bitmap(width, height, System.Drawing.Imaging.PixelFormat.Format32bppRgb);
                using (var canvas = Graphics.FromImage(paper))
                {
                    canvas.Clear(System.Drawing.Color.White);
                    var on = canvas.GetHdc();
                    try
                    {
                        if (!PlayEnhMetaFile(on, picture, in place))
                        {
                            throw new Win32Exception("This page can't be drawn.");
                        }
                    }
                    finally
                    {
                        canvas.ReleaseHdc(on);
                    }
                }

                return CopyOf(paper);
            }
            finally
            {
                DeleteEnhMetaFile(picture);
            }
        }

        private static SKBitmap CopyOf(Bitmap paper)
        {
            var data = paper.LockBits(new Rectangle(0, 0, paper.Width, paper.Height), System.Drawing.Imaging.ImageLockMode.ReadOnly, paper.PixelFormat);
            try
            {
                using var shared = new SKBitmap();
                shared.InstallPixels(new SKImageInfo(paper.Width, paper.Height, SKColorType.Bgra8888, SKAlphaType.Opaque), data.Scan0, data.Stride);
                return shared.Copy();
            }
            finally
            {
                paper.UnlockBits(data);
            }
        }

        [StructLayout(LayoutKind.Sequential)]
        private struct Box
        {
            public int Left;
            public int Top;
            public int Right;
            public int Bottom;
        }

        /// <summary>The start of a Windows picture. Only its measures are used here.</summary>
        [StructLayout(LayoutKind.Sequential)]
        private struct Head
        {
            public int Kind;
            public int Size;
            public Box Bounds;
            public Box Frame;
            public int Signature;
            public int Version;
            public int Bytes;
            public int Records;
            public short Handles;
            public short Reserved;
            public int TextLength;
            public int TextAt;
            public int Colours;
            public int DotsAcross;
            public int DotsDown;
            public int PaperWidth;
            public int PaperHeight;
        }

        [LibraryImport("gdi32.dll", SetLastError = true)]
        private static partial nint SetEnhMetaFileBits(uint size, byte[] bytes);

        [LibraryImport("gdi32.dll", SetLastError = true)]
        [return: MarshalAs(UnmanagedType.Bool)]
        private static partial bool PlayEnhMetaFile(nint on, nint picture, in Box place);

        [LibraryImport("gdi32.dll")]
        [return: MarshalAs(UnmanagedType.Bool)]
        private static partial bool DeleteEnhMetaFile(nint picture);
    }
}
