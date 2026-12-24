using System.Collections.Concurrent;
using System.Diagnostics;
using System.Drawing.Printing;
using DayDesk.Agent.Core;
using DayDesk.Agent.Helper;
using Xunit;

namespace DayDesk.Agent.Tests;

/// <summary>
/// M13: print jobs on a printer that is done with each in a blink, as receipt printers are. It needs administrator's
/// rights to add that printer, which GitHub's machine gives.
/// </summary>
public sealed class PrintJobTests : IDisposable
{
    private const string Quick = "DayDesk quick printer";

    public PrintJobTests() => PowerShell(
        "Add-PrinterDriver -Name 'Generic / Text Only'",
        "if (-not (Get-PrinterPort -Name 'NUL:' -ErrorAction SilentlyContinue)) { Add-PrinterPort -Name 'NUL:' }",
        $"Add-Printer -Name '{Quick}' -DriverName 'Generic / Text Only' -PortName 'NUL:'");

    public void Dispose() => PowerShell($"Remove-Printer -Name '{Quick}'");

    [Fact]
    public async Task Every_small_job_is_told_with_its_page_also_when_the_printer_is_done_at_once()
    {
        var library = Directory.CreateTempSubdirectory("daydesk-test-").FullName;
        PictureLibrary.LayBeside(library);
        PictureLibrary.LoadFrom(library);
        var told = new ConcurrentQueue<PrintNews>();
        var problems = new ConcurrentQueue<string>();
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
        });
        printing.IsOn = true;
        await Task.Delay(TimeSpan.FromSeconds(5), TestContext.Current.CancellationToken);

        const int all = 40;
        for (var number = 1; number <= all; number++)
        {
            Print($"Receipt {number}");
            await Task.Delay(number % 4 * 150, TestContext.Current.CancellationToken);
        }

        var watch = Stopwatch.StartNew();
        while (told.Count < all && watch.Elapsed < TimeSpan.FromSeconds(30))
        {
            await Task.Delay(200, TestContext.Current.CancellationToken);
        }

        var wanted = Enumerable.Range(1, all).Select(n => $"Receipt {n}").ToList();
        var missing = wanted.Except(told.Select(t => t.Document)).ToList();
        var bare = told.Where(t => !t.PageImages).Select(t => t.Document).ToList();
        var twice = told.GroupBy(t => t.Document).Where(g => g.Count() > 1).Select(g => g.Key).ToList();
        Assert.True(
            missing.Count + bare.Count + twice.Count == 0,
            $"Of {all}, missing {missing.Count}: {string.Join(", ", missing)}. Without a page {bare.Count}: {string.Join(", ", bare)}. Twice: {string.Join(", ", twice)}. {string.Join(" | ", problems.Distinct())}");
        Assert.All(told, t => Assert.Equal((Quick, 1, 1, "Notepad"), (t.Printer, t.Pages, t.Copies, t.App)));
    }

    private static void Print(string name)
    {
        using var job = new PrintDocument { DocumentName = name, PrintController = new StandardPrintController() };
        job.PrinterSettings.PrinterName = Quick;
        job.PrintPage += (_, page) =>
        {
            using var font = new Font("Arial", 14);
            page.Graphics!.DrawString(name, font, Brushes.Black, 60, 60);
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
