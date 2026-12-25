using System.Collections.Concurrent;
using System.Diagnostics;
using DayDesk.Agent.Core;
using static DayDesk.Agent.PrintQueue;

namespace DayDesk.Agent.Helper;

/// <summary>
/// Notices what this person prints, on printers of this PC and of the network. Windows lets everyone see their own
/// jobs. A job is told once Windows has all of it, and then the images of its pages follow. Some printers are done with
/// a small job in a blink. Windows says what such a job was together with the news of it, also when it is gone already.
/// A job is never opened or read here: that can take its content away from the printer, and an empty page comes out.
/// The service has a copy of what Windows keeps of it.
/// </summary>
internal sealed class Printing : IDisposable
{
    private static readonly TimeSpan LookForPrintersEvery = TimeSpan.FromSeconds(30);

    /// <summary>Windows says at once when something is printed. This is for printers that don't.</summary>
    private const int LookEveryMs = 1000;

    /// <summary>The service answers at once. A job is told without its pages when it doesn't.</summary>
    private static readonly TimeSpan AnswerTakes = TimeSpan.FromSeconds(10);

    private readonly Func<string?> _appInFront;
    private readonly Func<HelperReport, Task> _tell;
    private readonly Func<SpoolWish, Task<byte[]?>> _copyOf;
    private readonly Func<string?, string?> _keptOf;
    private readonly BlockingCollection<Job> _toDraw = [];
    private readonly Dictionary<string, Printer> _printers = [];
    private readonly Dictionary<(string Printer, int Number), Job> _jobs = [];

    /// <summary>
    /// The jobs that were seen before, by printer, and when each was sent: Windows gives a number again after a while.
    /// It outlasts a printer that is away for a moment.
    /// </summary>
    private readonly Dictionary<string, Dictionary<int, DateTime>> _known = [];
    private const int MostKnown = 1000;
    private readonly AutoResetEvent _changed = new(false);
    private readonly Thread _watching;
    private readonly Thread _drawing;
    private volatile bool _isOn;
    private volatile bool _isOver;
    private bool _wasOn;

    /// <param name="copyOf">Asks the service for what Windows kept of a job.</param>
    /// <param name="keptOf">What is kept of a job's name. All of it when left out.</param>
    public Printing(Func<string?> appInFront, Func<HelperReport, Task> tell, Func<SpoolWish, Task<byte[]?>> copyOf, Func<string?, string?>? keptOf = null)
    {
        (_appInFront, _tell, _copyOf, _keptOf) = (appInFront, tell, copyOf, keptOf ?? (name => name));
        _watching = new Thread(Watch) { IsBackground = true, Name = "Printing", Priority = ThreadPriority.AboveNormal };
        _drawing = new Thread(Draw) { IsBackground = true, Name = "Printed pages", Priority = ThreadPriority.AboveNormal };

        _watching.Start();
        _drawing.Start();
    }

    /// <summary>Off, no new job is noted. What was noted before is still finished.</summary>
    public bool IsOn
    {
        set
        {
            if (_isOn != value)
            {
                _isOn = value;
                _changed.Set();
            }
        }
    }

    public void Dispose()
    {
        _isOver = true;
        _changed.Set();
        _toDraw.CompleteAdding();
    }

    private void Watch()
    {
        long? lookedForPrintersAt = null;
        DateTime? foundPrintersAt = null;
        while (!_isOver)
        {
            try
            {
                if (_isOn && (!_wasOn || lookedForPrintersAt is not { } at || Stopwatch.GetElapsedTime(at) > LookForPrintersEvery))
                {
                    var now = DateTime.UtcNow;
                    FindPrinters(_wasOn ? foundPrintersAt : null);
                    (lookedForPrintersAt, foundPrintersAt) = (Stopwatch.GetTimestamp(), now);
                }

                foreach (var printer in _printers.Values.Where(p => p.IsDue || _isOn != _wasOn || _jobs.Keys.Any(j => j.Printer == p.Name)).ToList())
                {
                    // What was there before nobody was watching is no news.
                    Look(printer, isNews: _isOn && _wasOn);
                }

                _wasOn = _isOn;
                if (!_wasOn && _jobs.Count == 0)
                {
                    CloseAll();
                    _changed.WaitOne();
                    continue;
                }
            }
            catch (Exception)
            {
                // One look that fails must not end the watching.
                Thread.Sleep(LookEveryMs);
            }

            WaitForNews();
        }

        CloseAll();
    }

    private void WaitForNews()
    {
        // Windows waits for 64 things at most, and one of them is our own.
        const int most = 63;
        var news = _printers.Values.Where(p => p.News is not null).Take(most).ToList();
        var which = WaitHandle.WaitAny([_changed, .. news.Select(p => p.News!)], _jobs.Count > 0 ? LookEveryMs / 4 : LookEveryMs);
        if (which <= 0 || which > news.Count)
        {
            return;
        }

        var printer = news[which - 1];
        if (printer.TakeNews() is not { } told)
        {
            // The part of Windows that prints was started again. Its printers have to be opened again too.
            Lose(printer);
        }
        else if (_known.TryGetValue(printer.Name, out var known))
        {
            // At once, before the next look: the printer may be done with it by then.
            See(printer, told, known, isNews: _isOn && _wasOn, since: null);
        }
    }

    /// <param name="lastTime">When they were looked for before. What was sent since then to a printer that is new here is news.</param>
    private void FindPrinters(DateTime? lastTime)
    {
        if (Names() is not { } names)
        {
            return;
        }

        foreach (var gone in _printers.Values.Where(p => !names.Contains(p.Name)).ToList())
        {
            Lose(gone);
        }

        foreach (var name in names.Where(n => !_printers.ContainsKey(n)))
        {
            if (Printer.Open(name) is { } printer)
            {
                _printers[name] = printer;
                Look(printer, isNews: _isOn && lastTime is not null, lastTime);
            }
        }
    }

    private void Lose(Printer printer)
    {
        _printers.Remove(printer.Name);
        printer.Dispose();
        foreach (var (key, job) in _jobs.Where(j => j.Key.Printer == printer.Name).ToList())
        {
            _jobs.Remove(key);
            Finished(job);
        }
    }

    private void CloseAll()
    {
        foreach (var printer in _printers.Values.ToList())
        {
            Lose(printer);
        }

        _known.Clear();
    }

    private void Look(Printer printer, bool isNews, DateTime? since = null)
    {
        if (printer.Jobs() is not { } there)
        {
            // Nothing is known now. That isn't the same as an empty list.
            return;
        }

        if (!_known.TryGetValue(printer.Name, out var known))
        {
            // The first look that worked. What is there may be from before, unless its time says that it isn't.
            _known[printer.Name] = known = [];
            isNews &= since is not null;
        }

        See(printer, there, known, isNews, since);
        if (known.Count > MostKnown)
        {
            foreach (var gone in known.Keys.Except(there.Select(i => i.Number)).ToList())
            {
                known.Remove(gone);
            }
        }

        foreach (var (key, job) in _jobs.Where(j => j.Key.Printer == printer.Name).ToList())
        {
            var isGone = !there.Any(i => i.Number == key.Number);
            if (job.IsWhole || isGone)
            {
                job.IsWhole = true;
                _jobs.Remove(key);
                Finished(job);
            }
        }
    }

    private void See(Printer printer, List<JobInfo> infos, Dictionary<int, DateTime> known, bool isNews, DateTime? since)
    {
        foreach (var info in infos)
        {
            var key = (printer.Name, info.Number);
            var isKnown = info.SentAt is not { } sentAt || (known.TryGetValue(info.Number, out var before) && before == sentAt);
            if (isKnown || !info.IsOf(Environment.UserName))
            {
                // News of a job that was seen before has only what changed.
                if (isKnown && _jobs.TryGetValue(key, out var seen))
                {
                    seen.See(info);
                }

                continue;
            }

            if (_jobs.Remove(key, out var older))
            {
                // Its number was given again, so the printer is done with it.
                older.IsWhole = true;
                Finished(older);
            }

            if (isNews && !(info.SentAt < since))
            {
                _jobs[key] = new Job(printer.Name, info, _appInFront() ?? "Unknown program");
            }

            known[info.Number] = info.SentAt!.Value;
        }
    }

    /// <summary>The copy is asked for now, not when its turn to be drawn comes: many pages may be waiting.</summary>
    private void Finished(Job job)
    {
        job.File = job.IsWhole ? _copyOf(new SpoolWish(job.Id, job.Document, job.Bytes, Stopwatch.GetElapsedTime(job.Since), job.Printer, job.Number)) : Task.FromResult<byte[]?>(null);
        _toDraw.Add(job);
    }

    private void Draw()
    {
        foreach (var job in _toDraw.GetConsumingEnumerable())
        {
            try
            {
                Finish(job);
            }
            catch (Exception problem)
            {
                Trace.WriteLine($"A print job was lost: {problem.GetType().Name}");
            }
            finally
            {
                // That something was printed is told soon with its first page, also while the PC is busy. Its other pages can wait.
                Thread.CurrentThread.Priority = ThreadPriority.AboveNormal;
            }
        }
    }

    private void Finish(Job job)
    {
        PrintedPages? pages = null;
        var first = Array.Empty<byte>();
        try
        {
            PictureLibrary.LoadFrom(AppContext.BaseDirectory);
            pages = job.File is { } asked && asked.Wait(AnswerTakes) && asked.Result is { } file ? PrintedPages.Of(file) : null;
            first = pages is { Count: > 0 } ? pages.Draw(0) : [];
        }
        catch (Exception problem)
        {
            // This printer's driver doesn't let its pages be drawn. The job is told all the same.
            Tell(new HelperReport(PictureProblem: $"a printed page: {problem.GetType().Name} {problem.HResult:X8} {problem.Message}"));
        }

        using (pages)
        {
            var count = Math.Max(job.Pages, pages?.Count ?? 0);
            Tell(new HelperReport(Print: new PrintNews(
                job.Id, Stopwatch.GetElapsedTime(job.Since), _keptOf(job.Document), job.Printer, count, job.Copies, job.IsColour, job.App, first.Length > 0)));
            for (var page = 0; first.Length > 0 && page < Math.Min(pages!.Count, PrintDesk.MostPages) && !_isOver; page++)
            {
                try
                {
                    // The first is told at once. For the others the person's own work goes first.
                    Thread.CurrentThread.Priority = page == 0 ? ThreadPriority.AboveNormal : ThreadPriority.BelowNormal;
                    Tell(new HelperReport(Page: new PrintedPage(job.Id, page + 1, page == 0 ? first : pages.Draw(page))));
                }
                catch (Exception)
                {
                    // One page that can't be drawn. The others count.
                }
            }
        }
    }

    private void Tell(HelperReport report) => _tell(report).Wait();

    private sealed class Job
    {
        public Job(string printer, JobInfo info, string app)
        {
            (Printer, Number, App, Document) = (printer, info.Number, app, info.Document);
            See(info);
        }

        public Guid Id { get; } = Guid.NewGuid();

        public long Since { get; } = Stopwatch.GetTimestamp();

        public string Printer { get; }

        public int Number { get; }

        public string App { get; }

        public string? Document { get; private set; }

        public int Pages { get; private set; }

        /// <summary>The size that Windows said last. While the job comes in it can be more than the size.</summary>
        public long Bytes { get; private set; }

        /// <summary>What Windows kept of it, when the service has a copy.</summary>
        public Task<byte[]?>? File { get; set; }

        public int Copies { get; private set; } = 1;

        public bool IsColour { get; private set; }

        /// <summary>The app has sent all of it, so reading it doesn't wait for more.</summary>
        public bool IsWhole { get; set; }

        public void See(JobInfo info)
        {
            Document = info.Document ?? Document;
            Pages = Math.Max(Pages, info.Pages);
            Bytes = info.Bytes > 0 ? info.Bytes : Bytes;
            Copies = Math.Max(Copies, info.Copies);
            IsColour |= info.IsColour;
            IsWhole = info.IsSpooling is { } isSpooling ? !isSpooling : IsWhole;
        }
    }
}
