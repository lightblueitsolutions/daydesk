using System.IO.Compression;
using System.Runtime.InteropServices;
using DayDesk.Agent.Core;
using DayDesk.Agent.Helper;
using SkiaSharp;
using Xunit;
using static DayDesk.Agent.Helper.MediaFoundation;

namespace DayDesk.Agent.Tests;

public sealed unsafe partial class PrintingTests
{
    [Fact]
    public void Zz_probe()
    {
        var said = new List<string>();
        using var screen = Screen(1920, 1080, canvas =>
        {
            using var font = new Font("Segoe UI", 9);
            for (var line = 0; line < 48; line++)
            {
                canvas.DrawString(Letter[line % Letter.Length], font, Brushes.Black, 40, 20 + (line * 22));
                canvas.DrawString(Letter[(line + 5) % Letter.Length], font, Brushes.Black, 1000, 20 + (line * 22));
            }
        });
        var words = Letter.SelectMany(l => l.Split(' ')).Distinct().ToList();
        said.Add("most " + Windows.Media.Ocr.OcrEngine.MaxImageDimension);
        foreach (var larger in new[] { 1, 1.5, 2, 2.5, 3 })
        {
            WordReader.LinesOf(screen, Patient, larger);
            var watch = System.Diagnostics.Stopwatch.StartNew();
            var text = string.Join('\n', WordReader.LinesOf(screen, Patient, larger) ?? []);
            said.Add($"{larger}: {watch.ElapsedMilliseconds} ms, not read: {string.Join(", ", words.Where(w => !text.Contains(w, StringComparison.Ordinal)))}");
        }

        foreach (var language in new[] { "http://schemas.microsoft.com/xps/2005/06", "http://schemas.openxps.org/oxps/v1.0" })
        {
            Try(language, () =>
            {
                Guid what = new("e974d26d-3d9b-4d47-88cc-3872f2dc3585"), how = new("0a91b617-d612-4181-bf7c-be5824e9cc8f");
                Check(CoCreateInstance2(&what, 0, 1, &how, out var made));
                var bytes = Xps(language, 1);
                nint stream;
                fixed (byte* b = bytes) { stream = SHCreateMemStream2(b, (uint)bytes.Length); }
                int kind = 0;
                var r = ((delegate* unmanaged[Stdcall]<nint, nint, int*, int>)Table(made)[41])(made, stream, &kind);
                said.Add($"kind {kind} {r:X8}");
                fixed (byte* b = bytes) { stream = SHCreateMemStream2(b, (uint)bytes.Length); }
                nint found;
                Check(((delegate* unmanaged[Stdcall]<nint, nint, int, nint*, int>)Table(made)[47])(made, stream, 0, &found));
                var package = found;
                foreach (var type in new[] { 2, 3 })
                {
                    Try("write " + type, () =>
                    {
                        var path = Path.GetTempFileName();
                        File.Delete(path);
                        fixed (char* p = path) { Check(((delegate* unmanaged[Stdcall]<nint, char*, nint, int, int, int, int>)Table(package)[14])(package, p, 0, 128, 0, type)); }
                        using var zip = ZipFile.OpenRead(path);
                        foreach (var part in zip.Entries.Where(e => !e.Name.EndsWith("ttf", StringComparison.OrdinalIgnoreCase) && e.Length < 5000))
                        {
                            using var reader = new StreamReader(part.Open());
                            said.Add($"--- {part.FullName}: {reader.ReadToEnd()}");
                        }
                        said.Add(string.Join(", ", zip.Entries.Select(e => e.FullName)));
                    });
                }
            });
        }

        Assert.Fail(string.Join('\n', said));

        void Try(string name, Action work)
        {
            said.Add("== " + name);
            try { work(); }
            catch (Exception problem) { said.Add(problem.ToString()[..Math.Min(400, problem.ToString().Length)]); }
        }
    }

    [LibraryImport("ole32.dll", EntryPoint = "CoCreateInstance")]
    private static partial int CoCreateInstance2(Guid* what, nint outer, uint where, Guid* how, out nint made);

    [LibraryImport("shlwapi.dll", EntryPoint = "SHCreateMemStream")]
    private static partial nint SHCreateMemStream2(byte* start, uint size);
}
