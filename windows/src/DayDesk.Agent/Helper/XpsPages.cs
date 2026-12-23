using System.Runtime.InteropServices;
using SkiaSharp;
using static DayDesk.Agent.Helper.MediaFoundation;

namespace DayDesk.Agent.Helper;

/// <summary>
/// The pages of an XPS or OpenXPS document, drawn by the part of Windows that its own printer drivers use (the XPS
/// document and rasterization services). Each number in brackets is the place of a function in Windows' own list.
/// </summary>
internal sealed unsafe partial class XpsPages : PrintedPages
{
    /// <summary>XPS measures in 96ths of an inch.</summary>
    private const float PointsAnInch = 96;

    private static readonly Guid Documents = new("e974d26d-3d9b-4d47-88cc-3872f2dc3585");
    private static readonly Guid DocumentsToo = new("0a91b617-d612-4181-bf7c-be5824e9cc8f");
    private static readonly Guid Drawing = new("503e79bf-1d09-4764-9d72-1eb0c65967c6");
    private static readonly Guid Drawer = new("e094808a-24c6-482b-a3a7-c21ac9b55f17");

    /// <summary>In the order of the document. Windows reads a page only when it is asked for.</summary>
    private readonly List<Held> _pages = [];
    private readonly Held _drawer;

    public XpsPages(byte[] file)
    {
        _drawer = Make(Drawing, Drawer);
        try
        {
            using var documents = Make(Documents, DocumentsToo);
            nint stream;
            fixed (byte* bytes = file)
            {
                stream = SHCreateMemStream(bytes, (uint)file.Length);
            }

            using var content = new Held(stream != 0 ? stream : throw new OutOfMemoryException());
            nint found;
            Check(((delegate* unmanaged[Stdcall]<nint, nint, int, nint*, int>)Table(documents.It)[47])(documents.It, content.It, 0, &found));
            using var package = new Held(found);
            using var sequence = Get(package, 3);
            using var all = Get(sequence, 6);
            for (var i = 0; i < CountOf(all); i++)
            {
                using var document = GetAt(all, i);
                using var pages = Get(document, 6);
                for (var page = 0; page < CountOf(pages); page++)
                {
                    _pages.Add(GetAt(pages, page));
                }
            }
        }
        catch
        {
            Dispose();
            throw;
        }
    }

    public override int Count => _pages.Count;

    public override void Dispose()
    {
        foreach (var page in _pages)
        {
            page.Dispose();
        }

        _drawer.Dispose();
    }

    protected override SKBitmap DrawPage(int page)
    {
        using var content = Get(_pages[page], 4);
        PageSize size;
        Check(((delegate* unmanaged[Stdcall]<nint, PageSize*, int>)Table(content.It)[7])(content.It, &size));
        var (width, height, scale) = Fit(size.Width, size.Height);

        const int smooth = 0;
        nint made;
        Check(((delegate* unmanaged[Stdcall]<nint, nint, float, int, int, nint*, int>)Table(_drawer.It)[3])(
            _drawer.It, content.It, (float)(PointsAnInch * scale), smooth, smooth, &made));
        using var pen = new Held(made);
        nint drawn;
        Check(((delegate* unmanaged[Stdcall]<nint, int, int, int, int, nint, nint*, int>)Table(pen.It)[3])(pen.It, 0, 0, width, height, 0, &drawn));
        using var bitmap = new Held(drawn);
        using var ink = new SKBitmap(new SKImageInfo(width, height, SKColorType.Bgra8888, SKAlphaType.Premul));
        Check(((delegate* unmanaged[Stdcall]<nint, nint, int, int, nint, int>)Table(bitmap.It)[7])(bitmap.It, 0, ink.RowBytes, ink.ByteCount, ink.GetPixels()));

        // What isn't printed is see-through, so it needs its paper. What Windows read of this page isn't needed again.
        _ = ((delegate* unmanaged[Stdcall]<nint, int>)Table(_pages[page].It)[6])(_pages[page].It);
        var paper = new SKBitmap(new SKImageInfo(width, height, SKColorType.Bgra8888, SKAlphaType.Opaque));
        using var canvas = new SKCanvas(paper);
        canvas.Clear(SKColors.White);
        canvas.DrawBitmap(ink, 0, 0, SKSamplingOptions.Default);
        return paper;
    }

    private static Held Make(Guid what, Guid how)
    {
        const uint inThisProcess = 1;
        Check(CoCreateInstance(&what, 0, inThisProcess, &how, out var made));
        return new Held(made);
    }

    private static Held Get(Held from, int place)
    {
        nint found;
        Check(((delegate* unmanaged[Stdcall]<nint, nint*, int>)Table(from.It)[place])(from.It, &found));
        return new Held(found);
    }

    private static uint CountOf(Held list)
    {
        uint count;
        Check(((delegate* unmanaged[Stdcall]<nint, uint*, int>)Table(list.It)[3])(list.It, &count));
        return count;
    }

    private static Held GetAt(Held list, int place)
    {
        nint found;
        Check(((delegate* unmanaged[Stdcall]<nint, uint, nint*, int>)Table(list.It)[4])(list.It, (uint)place, &found));
        return new Held(found);
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct PageSize
    {
        public float Width;
        public float Height;
    }

    [LibraryImport("ole32.dll")]
    private static partial int CoCreateInstance(Guid* what, nint outer, uint where, Guid* how, out nint made);

    [LibraryImport("shlwapi.dll")]
    private static partial nint SHCreateMemStream(byte* bytes, uint size);
}
