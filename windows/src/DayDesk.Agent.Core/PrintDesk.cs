namespace DayDesk.Agent.Core;

/// <summary>
/// Keeps what a helper tells of the print jobs of its account, with the images of their pages. Whoever calls it has
/// checked that this account's printing may be noted. A helper runs as the person, so it is held to sensible amounts.
/// </summary>
public sealed class PrintDesk(TimeProvider time, ServerClock clock, Outbox outbox, MediaBox box)
{
    public const int MostPages = 500;
    private const int MostPicture = 700_000;
    private const int MostJobsAnHour = 500;
    private const int LongestName = 300;
    private const int LongestShortName = 120;
    private const int MostNumber = 100_000;

    /// <summary>A job of many pages is still being drawn long after it was sent.</summary>
    private static readonly TimeSpan PagesTake = TimeSpan.FromHours(1);

    private readonly Lock _gate = new();
    private readonly Dictionary<WindowsAccount, Queue<long>> _jobsAt = [];
    private readonly Dictionary<Guid, Job> _jobs = [];

    /// <summary>For the program's own log: what went wrong last.</summary>
    public string? Problem { get; private set; }

    /// <summary>Called when a print job was noted. A rule may be about it.</summary>
    public Action<WindowsAccount, UsbKind, string>? Used { get; set; }

    /// <param name="isPrivate">Whether a moment was in Private time.</param>
    public void Take(WindowsAccount account, PrintNews news, Func<DateTimeOffset, bool>? isPrivate = null)
    {
        lock (_gate)
        {
            if (!_jobsAt.TryGetValue(account, out var jobsAt))
            {
                _jobsAt[account] = jobsAt = [];
            }

            while (jobsAt.TryPeek(out var first) && time.GetElapsedTime(first) > TimeSpan.FromHours(1))
            {
                jobsAt.Dequeue();
            }

            foreach (var old in _jobs.Where(j => time.GetElapsedTime(j.Value.Since) > PagesTake).Select(j => j.Key).ToList())
            {
                _jobs.Remove(old);
            }

            if (_jobs.ContainsKey(news.Job) || jobsAt.Count >= MostJobsAnHour)
            {
                return;
            }

            // Both from the same look at the clock: the time may become sure in between.
            var now = clock.Base;
            var before = news.Before < TimeSpan.Zero ? TimeSpan.Zero : news.Before > PagesTake ? PagesTake : news.Before;
            var at = now.Now(time) - before;
            if (isPrivate?.Invoke(at) == true)
            {
                return;
            }

            var print = new PrintJob(
                Guid.NewGuid(), at, account.Fingerprint, Words.Clean(news.Document, LongestName),
                Words.Clean(news.Printer, LongestShortName) ?? "Unknown printer", Math.Clamp(news.Pages, 1, MostNumber), Math.Clamp(news.Copies, 1, MostNumber),
                news.Colour, Words.Clean(news.App, LongestShortName) ?? "Unknown program", news.PageImages);
            var part = Outbox.NewName(at);
            if (Try(() => outbox.Write(part, new ActivityPart([], [], now.IsSure ? null : clock.Guess, new PcLogs(Prints: [print])), isFinished: true)))
            {
                jobsAt.Enqueue(time.GetTimestamp());
                _jobs[news.Job] = new Job(account, print, part, time.GetTimestamp());
                Used?.Invoke(account, UsbKind.Printing, print.Printer);
            }
        }
    }

    public void Take(WindowsAccount account, PrintedPage page)
    {
        lock (_gate)
        {
            if (!_jobs.TryGetValue(page.Job, out var job) || job.Account != account || !job.Print.PageImages
                || page.Page is < 1 or > MostPages || !WebP.IsOne(page.Picture, MostPicture) || !job.Pages.Add(page.Page))
            {
                return;
            }

            // Its time says how long it is kept.
            var now = clock.Base;
            var item = new MediaItem(
                Guid.NewGuid(), MediaKind.Page, now.Now(time), account.Fingerprint, 0, 0, Guess: now.IsSure ? null : clock.Guess, Print: job.Print.Id,
                Page: page.Page, After: job.Part);
            Try(() => box.PutPage(item, page.Picture));
        }
    }

    private bool Try(Action write)
    {
        try
        {
            write();
            Problem = null;
            return true;
        }
        catch (Exception problem) when (problem is IOException or UnauthorizedAccessException)
        {
            Problem = $"a print job could not be written: {problem.GetType().Name}";
            return false;
        }
    }

    private sealed class Job(WindowsAccount account, PrintJob print, string part, long since)
    {
        public WindowsAccount Account => account;

        public PrintJob Print => print;

        public string Part => part;

        public long Since => since;

        public HashSet<int> Pages { get; } = [];
    }
}
