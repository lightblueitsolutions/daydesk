using System.ComponentModel;
using System.IO.Packaging;
using System.Runtime.InteropServices;
using System.Windows.Documents;
using System.Windows.Media;
using System.Windows.Media.Imaging;
using System.Windows.Xps.Packaging;
using DayDesk.Agent.Core;
using SkiaSharp;

namespace DayDesk.Agent.Helper;

/// <summary>
/// Draws the pages of a print job from what Windows keeps of it. It runs in the person's own account and with no
/// more rights than theirs. Use it on one thread, which Windows calls single-threaded (STA).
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
            SpoolKind.Xps => new FromXps(file),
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

    private static (int Width, int Height) Fit(double width, double height)
    {
        if (width <= 0 || height <= 0 || double.IsNaN(width * height))
        {
            throw new InvalidDataException("A page without a size.");
        }

        var scale = LongestSide / Math.Max(width, height);
        return (Math.Max(1, (int)(width * scale)), Math.Max(1, (int)(height * scale)));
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
                var (width, height) = Fit(head.PaperWidth, head.PaperHeight);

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

    private sealed class FromXps : PrintedPages
    {
        private readonly Uri _name = new($"memorystream://{Guid.NewGuid():N}.xps");
        private readonly Package _package;
        private readonly XpsDocument _document;
        private readonly DocumentPaginator _pages;

        public FromXps(byte[] file)
        {
            _package = Package.Open(new MemoryStream(file, writable: false), FileMode.Open, FileAccess.Read);
            PackageStore.AddPackage(_name, _package);
            _document = new XpsDocument(_package, CompressionOption.NotCompressed, _name.AbsoluteUri);
            _pages = _document.GetFixedDocumentSequence()?.DocumentPaginator ?? throw new InvalidDataException("A document without pages.");
            _pages.ComputePageCount();
        }

        public override int Count => _pages.PageCount;

        public override void Dispose()
        {
            _document.Close();
            PackageStore.RemovePackage(_name);
            _package.Close();
        }

        protected override SKBitmap DrawPage(int page)
        {
            using var drawn = _pages.GetPage(page);
            var (width, height) = Fit(drawn.Size.Width, drawn.Size.Height);
            var scaled = new DrawingVisual();
            using (var canvas = scaled.RenderOpen())
            {
                var whole = new System.Windows.Rect(0, 0, width, height);
                canvas.DrawRectangle(System.Windows.Media.Brushes.White, null, whole);
                canvas.DrawRectangle(new VisualBrush(drawn.Visual) { Viewbox = new System.Windows.Rect(drawn.Size), ViewboxUnits = BrushMappingMode.Absolute }, null, whole);
            }

            var picture = new RenderTargetBitmap(width, height, 96, 96, PixelFormats.Pbgra32);
            picture.Render(scaled);
            var bitmap = new SKBitmap(new SKImageInfo(width, height, SKColorType.Bgra8888, SKAlphaType.Opaque));
            picture.CopyPixels(System.Windows.Int32Rect.Empty, bitmap.GetPixels(), bitmap.ByteCount, bitmap.RowBytes);
            return bitmap;
        }
    }
}
