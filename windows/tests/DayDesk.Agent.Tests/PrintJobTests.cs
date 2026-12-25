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
        using var spool = new SpoolKeeper(isAlone: () => false);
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

    /// <summary>Two receipts can come in one second, and the time of each says which file is its own.</summary>
    [Fact]
    public void The_time_of_a_job_is_exact_to_the_millisecond()
    {
        var time = new PrintQueue.SystemTime { Year = 2026, Month = 12, Day = 25, Hour = 9, Minute = 30, Second = 10, Millisecond = 512 };
        Assert.Equal(new DateTime(2026, 12, 25, 9, 30, 10, 512, DateTimeKind.Utc), time.AsTime());
    }

    /// <summary>Many programs give all their jobs the same name. Each page here has one more line than the one before it.</summary>
    [Fact]
    public async Task Jobs_of_one_name_never_get_each_others_page()
    {
        const int all = 40;
        using var spool = new SpoolKeeper(isAlone: () => false);
        var given = new ConcurrentQueue<(string? Document, long Began, int Length)>();
        using var printing = Follow(spool, (wish, began, page) => given.Enqueue((wish.Document, began, page.Length)));
        (printing.IsOn, spool.For) = (true, Me);
        await Task.Delay(TimeSpan.FromSeconds(5), TestContext.Current.CancellationToken);

        // Names of the same length, so that only the lines make a page longer.
        Print("Single1", lines: 1, text: "Paid");
        await Task.Delay(2000, TestContext.Current.CancellationToken);
        Print("Double2", lines: 2, text: "Paid");
        await Task.Delay(2000, TestContext.Current.CancellationToken);
        for (var number = 1; number <= all; number++)
        {
            Print("Receipt", lines: number, text: "Paid");
            await Task.Delay(number % 4 * 150, TestContext.Current.CancellationToken);
        }

        await Until(() => given.Count >= all + 2);
        int LengthOf(string name) => given.Single(g => g.Document == name).Length;
        var (one, more) = (LengthOf("Single1"), LengthOf("Double2") - LengthOf("Single1"));
        var lengths = given.Where(g => g.Document == "Receipt").OrderBy(g => g.Began).Select(g => g.Length).ToList();
        Assert.True(one > 0 && more > 0 && lengths.Count == all, $"{one}, {more}, {lengths.Count}");
        var wrong = lengths.Where((length, at) => length > 0 && length != one + (at * more)).ToList();
        Assert.True(wrong.Count == 0 && lengths.Count(l => l > 0) >= all * 9 / 10, $"First {one}, each {more} more: {string.Join(", ", lengths)}");
    }

    /// <summary>Windows keeps files that a printer to PDF had, empty, and uses them for the next jobs of any printer.</summary>
    [Fact]
    public async Task The_first_job_has_its_page_also_in_a_file_that_Windows_kept()
    {
        var before = await LeaveAnEmptyFile();
        using var spool = new SpoolKeeper(isAlone: () => false);
        var given = new ConcurrentQueue<byte[]>();
        using var printing = Follow(spool, (_, _, page) => given.Enqueue(page));
        (printing.IsOn, spool.For) = (true, Me);
        await Task.Delay(TimeSpan.FromSeconds(5), TestContext.Current.CancellationToken);
        for (var number = 1; number <= 4; number++)
        {
            Print($"Receipt {number}");
            await Task.Delay(1000, TestContext.Current.CancellationToken);
        }

        await Until(() => given.Count == 4);
        Assert.True(given.Count == 4 && given.All(p => p.Length > 0), $"Before: {before}. Pages: {string.Join(", ", given.Select(p => p.Length))}. {spool.Problem} Copies left: {string.Join("; ", spool.Describe())}");
    }

    /// <summary>What was still on its way to the printer when Private time ended stays private, also when the next job has its name.</summary>
    [Fact]
    public async Task A_page_of_Private_time_is_never_given()
    {
        const int rounds = 8;
        using var spool = new SpoolKeeper(isAlone: () => true);
        var given = new ConcurrentQueue<(string? Document, byte[] Page)>();
        using var printing = Follow(spool, (wish, _, page) => given.Enqueue((wish.Document, page)));
        (printing.IsOn, spool.For) = (true, Me);
        await Task.Delay(TimeSpan.FromSeconds(5), TestContext.Current.CancellationToken);
        Print("Letter", text: "Mine at work");
        await Until(() => given.Count == 1);
        var right = TextOf(given.First().Page);
        Assert.NotEmpty(right);

        // The other text looks different, so that the test can fail.
        Print("Letter", text: "Mine only!!!");
        await Until(() => given.Count == 2);
        Assert.NotEmpty(TextOf(given.Last().Page));
        Assert.NotEqual(right, TextOf(given.Last().Page));
        given.Clear();
        for (var round = 0; round < rounds; round++)
        {
            (printing.IsOn, spool.For) = (false, null);
            await Task.Delay(500, TestContext.Current.CancellationToken);
            Print("Letter", text: "Mine only!!!");
            await Task.Delay(round * 20, TestContext.Current.CancellationToken);
            (printing.IsOn, spool.For) = (true, Me);
            await Task.Delay(1000, TestContext.Current.CancellationToken);
            Print("Letter", text: "Mine at work");
            await Task.Delay(1500, TestContext.Current.CancellationToken);
        }

        await Until(() => given.Count >= rounds);
        var pages = given.Select(g => g.Page).Where(p => p.Length > 0).ToList();
        Assert.All(pages, p => Assert.Equal(right, TextOf(p)));
        Assert.True(pages.Count >= rounds / 2, $"{pages.Count} of {given.Count}");
    }

    /// <summary>A job that began in Private time and is still being written afterwards, in a file that is empty until then.</summary>
    [Fact]
    public async Task A_page_that_comes_after_Private_time_in_a_job_from_it_is_never_given()
    {
        using var spool = new SpoolKeeper(isAlone: () => true);
        var given = new ConcurrentQueue<byte[]>();
        using var printing = Follow(spool, (_, _, page) => given.Enqueue(page));
        (printing.IsOn, spool.For) = (true, Me);
        await Task.Delay(TimeSpan.FromSeconds(5), TestContext.Current.CancellationToken);
        Print("Letter", text: "Mine at work");
        await Until(() => given.Count == 1);
        var right = TextOf(given.First());
        Assert.NotEmpty(right);

        (printing.IsOn, spool.For) = (false, null);
        await LeaveAnEmptyFile();
        var began = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        var slow = Task.Run(() => Print("Letter", text: "Mine only!!!", before: () =>
        {
            began.SetResult();
            Thread.Sleep(3000);
        }), TestContext.Current.CancellationToken);
        await began.Task;
        (printing.IsOn, spool.For) = (true, Me);
        await slow;
        await Task.Delay(2000, TestContext.Current.CancellationToken);
        Print("Letter", text: "Mine at work");
        await Until(() => given.Count(p => TextOf(p) == right) == 2);
        await Task.Delay(2000, TestContext.Current.CancellationToken);
        var pages = given.Where(p => p.Length > 0).Select(p => TextOf(p) == right).ToList();
        Assert.True(pages is [true, true], $"{string.Join(", ", pages)} {spool.Problem} Copies left: {string.Join("; ", spool.Describe())}");
    }

    /// <summary>Prints to PDF, after which Windows keeps the file of that job for the next one.</summary>
    private static async Task<string> LeaveAnEmptyFile()
    {
        var folder = Directory.CreateTempSubdirectory("daydesk-test-").FullName;
        for (var number = 1; number <= 3; number++)
        {
            var file = Path.Combine(folder, $"page {number}.pdf");
            Print("Before", "Microsoft Print to PDF", file);
            await Until(() => File.Exists(file) && new FileInfo(file).Length > 500);
        }

        await Task.Delay(TimeSpan.FromSeconds(3), TestContext.Current.CancellationToken);
        var kept = new DirectoryInfo(Path.Combine(Environment.SystemDirectory, "spool", "PRINTERS")).GetFiles("*.SPL").Select(f => $"{f.Name} {f.Length}").ToList();
        Assert.True(kept.Exists(f => f.EndsWith(" 0", StringComparison.Ordinal)), $"Windows kept no empty file, only: {string.Join(", ", kept)}");
        return string.Join(", ", kept);
    }

    /// <summary>
    /// The parts of a page that write text, EMR_EXTTEXTOUTW. The rest can't be compared: in what it says of the font, Windows
    /// Server 2022 leaves some bytes of other things that change each time.
    /// </summary>
    private static string TextOf(byte[] page)
    {
        const int writesText = 84;
        var found = "";
        for (var at = 0; at + 8 <= page.Length;)
        {
            var (kind, size) = (BitConverter.ToInt32(page, at), BitConverter.ToInt32(page, at + 4));
            if (size < 8 || at + size > page.Length)
            {
                break;
            }

            found += kind == writesText ? Convert.ToHexString(page, at, size) : "";
            at += size;
        }

        return found;
    }

    private static async Task Until(Func<bool> isSo)
    {
        var watch = Stopwatch.StartNew();
        while (!isSo() && watch.Elapsed < TimeSpan.FromSeconds(60))
        {
            await Task.Delay(200, TestContext.Current.CancellationToken);
        }
    }

    /// <summary>Tells the first page that each job gets, with the time at which the job began. The page is empty when there is none.</summary>
    private static Printing Follow(SpoolKeeper spool, Action<SpoolWish, long, byte[]> tell) => new(() => "Notepad", _ => Task.CompletedTask, async wish =>
    {
        var began = Stopwatch.GetTimestamp() - (long)(wish.Before.TotalSeconds * Stopwatch.Frequency);
        var file = await spool.FindAsync(Me, wish);
        tell(wish, began, file is not null && SpoolFile.Of(file).Pages is [var page, ..] ? file[page] : []);
        return file;
    });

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
        var (asked, problems, given) = (new ConcurrentQueue<string>(), new ConcurrentQueue<string>(), new ConcurrentQueue<SpoolFile>());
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
            if (file is not null)
            {
                given.Enqueue(SpoolFile.Of(file));
            }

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

        // By that such a file can be told to be all there when Windows gives a wrong size for its job.
        Assert.All(given, file => Assert.True(file is { Kind: SpoolKind.Xps, IsWhole: true }, $"{file.Kind}, whole: {file.IsWhole}"));
    }

    private static void Print(string name, string printer = Quick, string? file = null, int lines = 1, string? text = null, Action? before = null)
    {
        using var job = new PrintDocument { DocumentName = name, PrintController = new StandardPrintController() };
        job.PrinterSettings.PrinterName = printer;
        if (file is not null)
        {
            (job.PrinterSettings.PrintToFile, job.PrinterSettings.PrintFileName) = (true, file);
        }

        job.PrintPage += (_, page) =>
        {
            before?.Invoke();
            using var font = new Font("Arial", 14);
            for (var line = 0; line < lines; line++)
            {
                page.Graphics!.DrawString(text ?? name, font, Brushes.Black, 60, 60 + (line * 20));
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
