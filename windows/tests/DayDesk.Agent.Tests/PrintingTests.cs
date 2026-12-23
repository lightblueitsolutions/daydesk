using System.Drawing.Imaging;
using System.IO.Compression;
using System.Runtime.InteropServices;
using DayDesk.Agent.Core;
using DayDesk.Agent.Helper;
using SkiaSharp;
using Xunit;

namespace DayDesk.Agent.Tests;

/// <summary>M13: reading text on a picture, and drawing the pages of a print job, by the real Windows.</summary>
public sealed partial class PrintingTests
{
    private static readonly string[] Letter =
    [
        "Demo Exports Private Limited", "Shipping bill SB-77120 of 14 December", "Consignee: Meridian Trading Company",
        "Two hundred cartons of cotton towels", "Gross weight 4,820 kg, net weight 4,410 kg", "Port of loading: Kochi",
        "The container leaves on Friday morning", "Please send the certificate of origin today", "Total value 18,450.00",
        "Payment within thirty days of the invoice", "Thank you for your order", "Accounts department, second floor",
    ];

    private static readonly TimeSpan Patient = TimeSpan.FromSeconds(30);

    static PrintingTests()
    {
        var library = Directory.CreateTempSubdirectory("daydesk-test-").FullName;
        PictureLibrary.LayBeside(library);
        PictureLibrary.LoadFrom(library);
    }

    [Fact]
    public void Nine_words_in_ten_are_read_at_the_size_of_ordinary_text()
    {
        // Two columns of 9 point letters on a whole screen, as in a mail program or a sheet.
        using var screen = Screen(1920, 1080, canvas =>
        {
            using var font = new Font("Segoe UI", 9);
            for (var line = 0; line < 48; line++)
            {
                canvas.DrawString(Letter[line % Letter.Length], font, Brushes.Black, 40, 20 + (line * 22));
                canvas.DrawString(Letter[(line + 5) % Letter.Length], font, Brushes.Black, 1000, 20 + (line * 22));
            }
        });
        WordReader.TextOf(screen, Patient);
        var watch = System.Diagnostics.Stopwatch.StartNew();
        var text = WordReader.TextOf(screen, Patient);
        TestContext.Current.TestOutputHelper?.WriteLine($"Read in {watch.ElapsedMilliseconds} ms:\n{text}");

        Assert.NotNull(text);
        var words = Letter.SelectMany(l => l.Split(' ')).Distinct().ToList();
        var missing = words.Where(w => !text.Contains(w, StringComparison.Ordinal)).ToList();
        Assert.True(missing.Count <= words.Count / 10, "Not read: " + string.Join(", ", missing));
        Assert.Contains("SB-77120", text, StringComparison.Ordinal);
    }

    [Fact]
    public void An_empty_screen_has_an_empty_text_and_a_huge_one_is_no_problem()
    {
        using var empty = Screen(800, 600, _ => { });
        Assert.Equal(string.Empty, WordReader.TextOf(empty, Patient));
        using var wide = Screen(12_000, 1080, canvas => canvas.DrawString("CONTAINER", new Font("Segoe UI", 200), Brushes.Black, 100, 100));
        Assert.Contains("CONTAINER", WordReader.TextOf(wide, Patient), StringComparison.Ordinal);
    }

    [Fact]
    public void The_pages_of_a_job_kept_as_Windows_pictures_are_drawn()
    {
        // A sheet with a square of 2 cm at 1 cm from the left and 3 cm from the top.
        byte[] file = [.. Spooled(Colour.Black), .. Record(Page(Colour.Red))];
        using var pages = PrintedPages.Of(file);
        Assert.NotNull(pages);
        Assert.Equal(2, pages.Count);
        using var first = SKBitmap.Decode(pages.Draw(0));
        using var second = SKBitmap.Decode(pages.Draw(1));
        SavePicture("page-emf", pages.Draw(0));

        // The made-up paper is as large as this machine's screen says that it is.
        var millimetre = 1600.0 / Math.Max(Measure(Across), Measure(Down));
        Assert.Equal(1600, Math.Max(first.Width, first.Height));
        Assert.Equal((double)Measure(Across) / Measure(Down), (double)first.Width / first.Height, 0.01);
        var (left, right, top, bottom) = Dark(first);
        Assert.InRange(left / millimetre, 9, 11);
        Assert.InRange(right / millimetre, 29, 31);
        Assert.InRange(top / millimetre, 29, 31);
        Assert.InRange(bottom / millimetre, 49, 51);
        Assert.True(second.GetPixel((left + right) / 2, (top + bottom) / 2) is { Red: > 200, Green: < 60 });
        Assert.True(first.GetPixel(first.Width - 5, first.Height - 5).Red > 240);
    }

    [Theory]
    [InlineData("http://schemas.microsoft.com/xps/2005/06")]
    [InlineData("http://schemas.openxps.org/oxps/v1.0")]
    public void The_pages_of_an_XPS_job_are_drawn_with_their_letters(string language)
    {
        using var pages = PrintedPages.Of(Xps(language, pages: 3));
        Assert.Equal(3, pages!.Count);
        var bytes = pages.Draw(2);
        SavePicture(language.Contains("open", StringComparison.Ordinal) ? "page-openxps" : "page-xps", bytes);
        using var third = SKBitmap.Decode(bytes);
        Assert.Equal((1131, 1600), (third.Width, third.Height));
        var (left, right, top, bottom) = Dark(third, below: 600);
        Assert.InRange(left, 70, 80);
        Assert.InRange(right, 146, 156);
        Assert.InRange(top, 146, 156);
        Assert.InRange(bottom, 221, 231);
        Assert.Contains("CONTAINER 3", WordReader.TextOf(third, Patient), StringComparison.Ordinal);
    }

    [Fact]
    public void What_cannot_be_drawn_is_no_page()
    {
        Assert.Null(PrintedPages.Of("\u001B%-12345X@PJL"u8.ToArray()));
        Assert.Null(PrintedPages.Of([]));
        Assert.ThrowsAny<Exception>(() => PrintedPages.Of("PK\u0003\u0004 not a document"u8.ToArray()));
    }

    private static SKBitmap Screen(int width, int height, Action<Graphics> draw)
    {
        using var screen = new Bitmap(width, height, PixelFormat.Format32bppRgb);
        using (var canvas = Graphics.FromImage(screen))
        {
            canvas.Clear(Color.White);
            canvas.TextRenderingHint = System.Drawing.Text.TextRenderingHint.ClearTypeGridFit;
            draw(canvas);
        }

        var data = screen.LockBits(new Rectangle(0, 0, width, height), ImageLockMode.ReadOnly, screen.PixelFormat);
        using var shared = new SKBitmap();
        shared.InstallPixels(new SKImageInfo(width, height, SKColorType.Bgra8888, SKAlphaType.Opaque), data.Scan0, data.Stride);
        var copy = shared.Copy();
        screen.UnlockBits(data);
        return copy;
    }

    private static (int Left, int Right, int Top, int Bottom) Dark(SKBitmap picture, int below = int.MaxValue)
    {
        var dark = Enumerable.Range(0, Math.Min(below, picture.Height)).SelectMany(y => Enumerable.Range(0, picture.Width).Where(x => picture.GetPixel(x, y).Green < 100).Select(x => (x, y))).ToList();
        Assert.NotEmpty(dark);
        return (dark.Min(d => d.x), dark.Max(d => d.x), dark.Min(d => d.y), dark.Max(d => d.y));
    }

    private static void SavePicture(string name, byte[] page)
    {
        if (Environment.GetEnvironmentVariable("PICTURES") is { Length: > 0 } folder)
        {
            using var picture = SKBitmap.Decode(page);
            using var file = File.Create(Path.Combine(Directory.CreateDirectory(folder).FullName, name + ".png"));
            picture.Encode(file, SKEncodedImageFormat.Png, 100);
        }
    }

    /// <summary>A document as a printer driver of Windows gets it. A4, with a square at 5 percent of its height and a line of letters.</summary>
    private static byte[] Xps(string language, int pages)
    {
        const string types = "http://schemas.openxmlformats.org/package/2006/content-types";
        const string links = "http://schemas.openxmlformats.org/package/2006/relationships";
        var numbers = Enumerable.Range(1, pages).ToList();

        // OpenXPS allows only addresses that begin from where they stand. In the older kind Windows takes both.
        var root = language.Contains("open", StringComparison.Ordinal) ? string.Empty : "/";
        using var file = new MemoryStream();
        using (var parts = new ZipArchive(file, ZipArchiveMode.Create))
        {
            Put("[Content_Types].xml", $"""
                <Types xmlns="{types}"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
                <Default Extension="fdseq" ContentType="application/vnd.ms-package.xps-fixeddocumentsequence+xml"/>
                <Default Extension="fdoc" ContentType="application/vnd.ms-package.xps-fixeddocument+xml"/>
                <Default Extension="fpage" ContentType="application/vnd.ms-package.xps-fixedpage+xml"/>
                <Default Extension="ttf" ContentType="application/vnd.ms-opentype"/></Types>
                """);
            Put("_rels/.rels", Link($"{language}/fixedrepresentation", $"{root}all.fdseq"));
            Put("all.fdseq", $"""<FixedDocumentSequence xmlns="{language}"><DocumentReference Source="{root}one.fdoc"/></FixedDocumentSequence>""");
            Put("one.fdoc", $"""<FixedDocument xmlns="{language}">{string.Concat(numbers.Select(n => $"<PageContent Source=\"{root}{n}.fpage\"/>"))}</FixedDocument>""");
            foreach (var n in numbers)
            {
                Put($"{n}.fpage", $"""
                    <FixedPage xmlns="{language}" Width="793.7" Height="1122.5" xml:lang="en-US">
                    <Path Data="M 52.6,105.2 L 105.6,105.2 105.6,158.2 52.6,158.2 Z" Fill="#FF000000"/>
                    <Glyphs FontUri="{root}arial.ttf" FontRenderingEmSize="40" OriginX="100" OriginY="600" UnicodeString="CONTAINER {n}" Fill="#FF000000"/></FixedPage>
                    """);
                Put($"_rels/{n}.fpage.rels", Link($"{language}/required-resource", $"{root}arial.ttf"));
            }

            using var font = parts.CreateEntry("arial.ttf").Open();
            font.Write(File.ReadAllBytes(Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Fonts), "arial.ttf")));

            void Put(string name, string content)
            {
                using var part = new StreamWriter(parts.CreateEntry(name).Open());
                part.Write(content);
            }

            static string Link(string kind, string target) =>
                $"""<Relationships xmlns="{links}"><Relationship Type="{kind}" Target="{target}" Id="r1"/></Relationships>""";
        }

        return file.ToArray();
    }

    private enum Colour
    {
        Black = 0,
        Red = 0x0000FF,
    }

    private static byte[] Spooled(Colour colour) => [0, 0, 1, 0, 16, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, .. Record(Page(colour))];

    private static byte[] Record(byte[] page) => [1, 0, 0, 0, .. BitConverter.GetBytes(page.Length), .. page];

    /// <summary>The measures of the screen, in millimetres.</summary>
    private const int Across = 4;
    private const int Down = 6;

    private static int Measure(int what)
    {
        var screen = GetDC(0);
        var size = GetDeviceCaps(screen, what);
        ReleaseDC(0, screen);
        return size;
    }

    /// <summary>The picture that an app draws for a printer, with a square of 2 cm.</summary>
    private static byte[] Page(Colour colour)
    {
        var frame = new Box { Left = 0, Top = 0, Right = Measure(Across) * 100, Bottom = Measure(Down) * 100 };
        var canvas = CreateEnhMetaFile(0, null, in frame, null);
        var (across, down) = (Measure(8) / (double)Measure(Across), Measure(10) / (double)Measure(Down));
        var square = new Box { Left = (int)(10 * across), Top = (int)(30 * down), Right = (int)(30 * across), Bottom = (int)(50 * down) };
        var brush = CreateSolidBrush((uint)colour);
        Assert.NotEqual(0, FillRect(canvas, in square, brush));
        DeleteObject(brush);
        var picture = CloseEnhMetaFile(canvas);
        var bytes = new byte[GetEnhMetaFileBits(picture, 0, null)];
        GetEnhMetaFileBits(picture, (uint)bytes.Length, bytes);
        DeleteEnhMetaFile(picture);
        return bytes;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct Box
    {
        public int Left;
        public int Top;
        public int Right;
        public int Bottom;
    }

    [LibraryImport("user32.dll")]
    private static partial nint GetDC(nint window);

    [LibraryImport("user32.dll")]
    private static partial int ReleaseDC(nint window, nint canvas);

    [LibraryImport("gdi32.dll")]
    private static partial int GetDeviceCaps(nint canvas, int what);

    [LibraryImport("gdi32.dll", EntryPoint = "CreateEnhMetaFileW", StringMarshalling = StringMarshalling.Utf16)]
    private static partial nint CreateEnhMetaFile(nint like, string? file, in Box frame, string? about);

    [LibraryImport("gdi32.dll")]
    private static partial nint CloseEnhMetaFile(nint canvas);

    [LibraryImport("gdi32.dll")]
    private static partial uint GetEnhMetaFileBits(nint picture, uint size, byte[]? bytes);

    [LibraryImport("gdi32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static partial bool DeleteEnhMetaFile(nint picture);

    [LibraryImport("gdi32.dll")]
    private static partial nint CreateSolidBrush(uint colour);

    [LibraryImport("gdi32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static partial bool DeleteObject(nint thing);

    [LibraryImport("user32.dll")]
    private static partial int FillRect(nint canvas, in Box box, nint brush);
}
