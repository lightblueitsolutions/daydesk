using System.Collections.Concurrent;
using System.Diagnostics;
using System.Drawing.Printing;
using DayDesk.Agent.Core;
using DayDesk.Agent.Helper;
using DayDesk.Agent.Watching;
using Xunit;

namespace DayDesk.Agent.Tests;

/// <summary>
/// M13: print jobs on a printer that is done with each in a blink, as receipt printers are. It needs administrator's
/// rights to add that printer, which GitHub's machine gives.
/// </summary>
public sealed class PrintJobTests : IDisposable
{
    private const string Quick = "DayDesk quick printer";
    private static readonly WindowsAccount Me = WindowsAccount.Of($"{Environment.MachineName}\\{Environment.UserName}", "S-1-5-21-1-2-3-1001");

    public PrintJobTests()
    {
        var library = Directory.CreateTempSubdirectory("daydesk-test-").FullName;
        PictureLibrary.LayBeside(library);
        PictureLibrary.LoadFrom(library);
        PowerShell(
            "Add-PrinterDriver -Name 'Generic / Text Only'",
            "if (-not (Get-PrinterPort -Name 'NUL:' -ErrorAction SilentlyContinue)) { Add-PrinterPort -Name 'NUL:' }",
            $"Add-Printer -Name '{Quick}' -DriverName 'Generic / Text Only' -PortName 'NUL:'");
    }

    public void Dispose() => PowerShell($"Remove-Printer -Name '{Quick}'");

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task Every_small_job_is_told_with_its_page_also_when_the_printer_is_done_at_once(bool isBusy)
    {
        // A small PC that has a lot to do gives a program its turn late.
        using var over = CancellationTokenSource.CreateLinkedTokenSource(TestContext.Current.CancellationToken);
        for (var i = 0; isBusy && i < Environment.ProcessorCount * 6; i++)
        {
            new Thread(() =>
            {
                while (!over.IsCancellationRequested)
                {
                    Thread.SpinWait(1000);
                }
            }) { IsBackground = true }.Start();
        }

        var told = new ConcurrentQueue<PrintNews>();
        var problems = new ConcurrentQueue<string>();
        var asked = new ConcurrentQueue<string?>();
        using var spool = new SpoolKeeper(isAlone: () => Environment.GetEnvironmentVariable("LOOK_ALONE") == "1");
        using var printing = new Printing(() => "Notepad", report =>
        {
            if (report.Print is { } print)
            {
                told.Enqueue(print);
            }

            if (report.PictureProblem is { } problem)
            {
                problems.Enqueue(problem);
            }

            return Task.CompletedTask;
        }, async wish =>
        {
            asked.Enqueue(wish.Document);
            var file = await spool.FindAsync(Me, wish);
            if (file is null)
            {
                problems.Enqueue($"no copy of {wish.Document}, {wish.Bytes} bytes, {wish.Before.TotalMilliseconds:0} ms");
            }
            else if (SpoolFile.Of(file).Pages.Count == 0)
            {
                problems.Enqueue($"no page in the copy of {wish.Document}, {file.Length} of {wish.Bytes} bytes, {wish.Before.TotalMilliseconds:0} ms");
            }

            return file;
        });
        (printing.IsOn, spool.For) = (true, Me);
        await Task.Delay(TimeSpan.FromSeconds(5), TestContext.Current.CancellationToken);

        // On a busy PC one in a hundred was missed once, so forty say too little.
        var all = isBusy ? 120 : 40;
        for (var number = 1; number <= all; number++)
        {
            Print($"Receipt {number}");

            // Now and then nothing is printed for a while. The next one has to be noticed as fast as the others.
            await Task.Delay(number % 10 == 0 ? 4000 : number % 4 * 150, TestContext.Current.CancellationToken);
        }

        var watch = Stopwatch.StartNew();
        while (told.Count < all && watch.Elapsed < TimeSpan.FromSeconds(90))
        {
            await Task.Delay(200, TestContext.Current.CancellationToken);
        }

        await over.CancelAsync();
        var wanted = Enumerable.Range(1, all).Select(n => $"Receipt {n}").ToList();
        var missing = wanted.Except(told.Select(t => t.Document)).ToList();
        var bare = told.Where(t => !t.PageImages).Select(t => t.Document).ToList();
        var twice = told.GroupBy(t => t.Document).Where(g => g.Count() > 1).Select(g => g.Key).ToList();
        Assert.True(
            missing.Count + bare.Count + twice.Count == 0,
            $"Of {all}, missing {missing.Count}: {string.Join(", ", missing)}. Without a page {bare.Count}: {string.Join(", ", bare)}. Twice: {string.Join(", ", twice)}. Never asked for: {string.Join(", ", bare.Except(asked))}. {string.Join(" | ", problems.Distinct())} {spool.Problem} Copies left: {string.Join("; ", spool.Describe())}");

        // Each job has one copy, and all were asked for.
        Assert.True(spool.Describe().All(c => c.Contains(" given", StringComparison.Ordinal)), string.Join("; ", spool.Describe()));
        Assert.All(told, t => Assert.Equal((Quick, 1, 1, "Notepad"), (t.Printer, t.Pages, t.Copies, t.App)));
    }

    /// <summary>Many programs give all their jobs the same name. Each page here has one more line than the one before it.</summary>
    [Fact]
    public async Task Jobs_of_one_name_never_get_each_others_page()
    {
        const int all = 40;
        var given = new ConcurrentDictionary<Guid, (long Began, int Length)>();
        using var spool = new SpoolKeeper(isAlone: () => true);
        using var printing = new Printing(() => "Notepad", _ => Task.CompletedTask, async wish =>
        {
            var began = Stopwatch.GetTimestamp() - (long)(wish.Before.TotalSeconds * Stopwatch.Frequency);
            var file = await spool.FindAsync(Me, wish);
            var page = file is null ? 0 : SpoolFile.Of(file).Pages.Select(p => p.End.Value - p.Start.Value).FirstOrDefault();
            given[wish.Job] = (began, page);
            return file;
        });
        (printing.IsOn, spool.For) = (true, Me);
        await Task.Delay(TimeSpan.FromSeconds(5), TestContext.Current.CancellationToken);
        for (var number = 1; number <= all; number++)
        {
            Print("Receipt", lines: number);
            await Task.Delay(number % 4 * 150, TestContext.Current.CancellationToken);
        }

        var watch = Stopwatch.StartNew();
        while (given.Count < all && watch.Elapsed < TimeSpan.FromSeconds(60))
        {
            await Task.Delay(200, TestContext.Current.CancellationToken);
        }

        var lengths = given.Values.OrderBy(g => g.Began).Select(g => g.Length).ToList();
        Assert.Equal(all, lengths.Count);
        var there = lengths.Where(l => l > 0).ToList();
        Assert.True(there.Zip(there.Skip(1)).All(two => two.First < two.Second), string.Join(", ", lengths));
        Assert.True(there.Count >= all * 9 / 10, string.Join(", ", lengths));
    }

    /// <summary>The spool is shared by all who use the PC, and a helper runs with the rights of its person.</summary>
    [Fact]
    public async Task A_page_that_somebody_else_printed_is_never_given()
    {
        var somebody = WindowsAccount.Of($"{Environment.MachineName}\\Somebody", "S-1-5-21-1-2-3-1002");
        using var spool = new SpoolKeeper(isAlone: () => false) { For = somebody };
        await Task.Delay(TimeSpan.FromSeconds(3), TestContext.Current.CancellationToken);
        Print("Letter 1");
        await Task.Delay(TimeSpan.FromSeconds(2), TestContext.Current.CancellationToken);
        var copy = Assert.Single(spool.Describe(), c => c.StartsWith("FP", StringComparison.Ordinal) && c.Contains("Letter 1", StringComparison.Ordinal));
        var size = long.Parse(copy.Split(' ')[1], System.Globalization.CultureInfo.InvariantCulture);
        Assert.Null(await spool.FindAsync(somebody, new SpoolWish(Guid.NewGuid(), "Letter 1", size, TimeSpan.FromSeconds(5))));
        Assert.Null(await spool.FindAsync(Me, new SpoolWish(Guid.NewGuid(), "Letter 1", size, TimeSpan.FromSeconds(5))));

        // The same with the right person, so that the test can fail.
        spool.For = Me;
        await Task.Delay(TimeSpan.FromSeconds(3), TestContext.Current.CancellationToken);
        Print("Letter 1");
        Assert.True(await spool.FindAsync(Me, new SpoolWish(Guid.NewGuid(), "Letter 1", size, TimeSpan.Zero)) is not null, $"{size}: {string.Join("; ", spool.Describe())}");
    }

    /// <summary>DayDesk only reads along. What a person prints has to come out whole, whether it watches or not.</summary>
    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task What_is_printed_comes_out_whole(bool isWatched)
    {
        var folder = Directory.CreateTempSubdirectory("daydesk-test-").FullName;
        var told = new ConcurrentQueue<PrintNews>();
        var (asked, problems) = (new ConcurrentQueue<string>(), new ConcurrentQueue<string>());
        using var spool = new SpoolKeeper();
        using var printing = new Printing(() => "Notepad", report =>
        {
            if (report.Print is { } print)
            {
                told.Enqueue(print);
            }

            if (report.PictureProblem is { } problem)
            {
                problems.Enqueue(problem);
            }

            return Task.CompletedTask;
        }, async wish =>
        {
            var file = await spool.FindAsync(Me, wish);
            asked.Enqueue($"{wish.Document} {wish.Bytes}: {file?.Length ?? -1}");
            return file;
        });
        (printing.IsOn, spool.For) = (isWatched, isWatched ? Me : null);
        await Task.Delay(TimeSpan.FromSeconds(5), TestContext.Current.CancellationToken);
        var files = Enumerable.Range(1, 12).Select(n => Path.Combine(folder, $"page {n}.pdf")).ToList();
        foreach (var file in files)
        {
            Print(Path.GetFileName(file), "Microsoft Print to PDF", file);
            await Task.Delay(1500, TestContext.Current.CancellationToken);
        }

        static long Size(string file) => File.Exists(file) ? new FileInfo(file).Length : -1;
        var watch = Stopwatch.StartNew();
        while (files.Any(f => Size(f) < 500) && watch.Elapsed < TimeSpan.FromSeconds(60))
        {
            await Task.Delay(500, TestContext.Current.CancellationToken);
        }

        Assert.True(files.All(f => Size(f) >= 500), $"Sizes: {string.Join(", ", files.Select(Size))}. Told: {told.Count}, with a page {told.Count(t => t.PageImages)}.");
        Assert.True(
            told.Count(t => t.PageImages) == (isWatched ? files.Count : 0),
            $"Told: {told.Count}, with a page {told.Count(t => t.PageImages)}. {string.Join(" | ", problems.Distinct())} {spool.Problem} Asked: {string.Join("; ", asked)}. Copies left: {string.Join("; ", spool.Describe())}");
    }

    private static void Print(string name, string printer = Quick, string? file = null, int lines = 1)
    {
        using var job = new PrintDocument { DocumentName = name, PrintController = new StandardPrintController() };
        job.PrinterSettings.PrinterName = printer;
        if (file is not null)
        {
            (job.PrinterSettings.PrintToFile, job.PrinterSettings.PrintFileName) = (true, file);
        }

        job.PrintPage += (_, page) =>
        {
            using var font = new Font("Arial", 14);
            for (var line = 0; line < lines; line++)
            {
                page.Graphics!.DrawString(name, font, Brushes.Black, 60, 60 + (line * 20));
            }
        };
        job.Print();
    }

    private static void PowerShell(params string[] lines)
    {
        var how = new ProcessStartInfo("powershell.exe") { RedirectStandardError = true, RedirectStandardOutput = true, UseShellExecute = false };
        foreach (var word in new[] { "-NoProfile", "-Command", "$ErrorActionPreference = 'Stop'; " + string.Join("; ", lines) })
        {
            how.ArgumentList.Add(word);
        }

        using var shell = Process.Start(how)!;
        var said = shell.StandardError.ReadToEndAsync();
        shell.StandardOutput.ReadToEnd();
        shell.WaitForExit();
        Assert.True(shell.ExitCode == 0, said.Result);
    }
}
