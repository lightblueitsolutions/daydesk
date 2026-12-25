using DayDesk.Agent.Core;
using Microsoft.Extensions.Time.Testing;
using Xunit;

namespace DayDesk.Agent.Tests;

/// <summary>M3 and M4: minutes, apps, websites and counts, kept on the PC until the site has them.</summary>
public sealed class ActivityTests : IDisposable
{
    private static readonly WindowsAccount Asha = WindowsAccount.Of(@"DEMO-PC-01\asha", "S-1-5-21-1-1-1-1001");
    private static readonly WindowsAccount Ravi = WindowsAccount.Of(@"DEMO-PC-01\ravi", "S-1-5-21-1-1-1-1002");
    private static readonly DateTimeOffset Start = new(2027, 1, 4, 4, 0, 0, TimeSpan.Zero);
    private static readonly FrontWindow Excel = new("Microsoft Excel", "Stock.xlsx - Excel");
    private static readonly FrontWindow Site = new("Google Chrome", "Shipping bill - Google Chrome", "portal.example/bills/77120");

    private readonly string _folder = Directory.CreateTempSubdirectory("daydesk-outbox-").FullName;
    private readonly byte[] _key = Outbox.NewKey();
    private readonly FakeTimeProvider _time = new(Start);
    private readonly ServerClock _clock;
    private readonly Outbox _outbox;
    private readonly Recorder _recorder;

    public ActivityTests()
    {
        _clock = new ServerClock(_time);
        _outbox = new Outbox(_folder, _key);
        KnowTheTime();
        _recorder = new Recorder(_time, _clock, _outbox);
    }

    public void Dispose() => Directory.Delete(_folder, recursive: true);

    private static SignedIn At(WindowsAccount who, bool locked = false) => new(1, who, InFront: true, locked);

    /// <summary>Lives through some seconds as the service does: the helper tells what it sees, the clock ticks.</summary>
    private void Live(int seconds, WindowsAccount who, FrontWindow? window, int keys = 0, int clicks = 0, bool mouse = false)
    {
        for (var i = 0; i < seconds; i++)
        {
            _time.Advance(TimeSpan.FromSeconds(1));
            _recorder.Seen(who, new Sample(keys, clicks, mouse, window));
            _recorder.Tick();
        }
    }

    private void Wait(int seconds)
    {
        for (var i = 0; i < seconds; i++)
        {
            _time.Advance(TimeSpan.FromSeconds(1));
            _recorder.Tick();
        }
    }

    /// <summary>All that is kept, also the minute in which the program stopped.</summary>
    private ActivityPart Kept()
    {
        _recorder.Stop();
        _time.Advance(TimeSpan.FromMinutes(1));
        new Recorder(_time, _clock, _outbox).Tick();
        return InTheOutbox();
    }

    private ActivityPart InTheOutbox()
    {
        var parts = _outbox.Waiting().Select(n => _outbox.Read(n)!).ToList();
        return new ActivityPart(
            [.. parts.SelectMany(p => p.Minutes).OrderBy(m => m.At)], [.. parts.SelectMany(p => p.Apps).OrderBy(a => a.From)]);
    }

    /// <summary>The site has spoken, so the time is no guess.</summary>
    private void KnowTheTime() => _clock.Learn(_time.GetUtcNow());

    /// <summary>M14.</summary>
    [Fact]
    public void Of_Private_time_only_the_minutes_are_kept()
    {
        _recorder.SetFront(At(Asha));
        Live(90, Asha, Excel, keys: 2);
        _recorder.SetFront(At(Asha), isPrivate: true);
        Live(60, Asha, Site, keys: 5, clicks: 3, mouse: true);
        _recorder.SetFront(At(Asha, locked: true), isPrivate: true);
        Wait(40);
        _recorder.SetFront(At(Asha));
        Live(100, Asha, Excel, keys: 1);

        var kept = Kept();
        Assert.Equal([MinuteState.Active, MinuteState.Private, MinuteState.Private, MinuteState.Private, MinuteState.Active], kept.Minutes.Select(m => m.State));
        Assert.All(kept.Minutes.Where(m => m.State == MinuteState.Private), m => Assert.Equal((0, 0, false), (m.Keys, m.Clicks, m.Mouse)));
        Assert.Equal([(Start.AddSeconds(1), Start.AddSeconds(90)), (Start.AddSeconds(191), Start.AddSeconds(290))], kept.Apps.Select(a => (a.From, a.To)));
        Assert.All(kept.Apps, a => Assert.Equal("Microsoft Excel", a.App));
    }

    [Fact]
    public void A_minute_has_its_counts_and_only_the_counts()
    {
        _recorder.SetFront(At(Asha));
        Live(60, Asha, Excel, keys: 2, clicks: 1);
        Live(60, Asha, Excel);

        var minutes = Kept().Minutes;
        Assert.Equal(new MinuteRow(Start, Asha.Fingerprint, MinuteState.Active, 118, 59, true), minutes[0]);
        Assert.Equal(new MinuteRow(Start.AddMinutes(1), Asha.Fingerprint, MinuteState.Active, 2, 1, true), minutes[1]);
    }

    [Fact]
    public void Nobody_in_front_leaves_no_minute_and_no_app()
    {
        Live(180, Asha, Excel, keys: 3);

        Assert.True(Kept().IsEmpty);
    }

    [Fact]
    public void A_locked_screen_leaves_minutes_without_counts_and_no_app()
    {
        _recorder.SetFront(At(Asha, locked: true));
        Live(120, Asha, Excel, keys: 3, clicks: 3, mouse: true);

        var kept = Kept();
        Assert.Empty(kept.Apps);
        Assert.Equal(new MinuteRow(Start, Asha.Fingerprint, MinuteState.Locked, 0, 0, false), kept.Minutes[0]);
    }

    [Theory]
    [InlineData(20, MinuteState.Locked)]
    [InlineData(40, MinuteState.Active)]
    public void A_minute_is_locked_when_most_of_it_was(int unlocked, MinuteState state)
    {
        _recorder.SetFront(At(Asha));
        Live(unlocked, Asha, Excel, keys: 1);
        _recorder.SetFront(At(Asha, locked: true));
        Wait(61 - unlocked);

        var kept = Kept();
        Assert.Equal((state, state == MinuteState.Active ? unlocked : 0), (kept.Minutes[0].State, kept.Minutes[0].Keys));
        Assert.Equal(Start.AddSeconds(unlocked), Assert.Single(kept.Apps).To);
    }

    [Fact]
    public void A_pc_that_slept_has_no_minutes_for_that_time_and_the_app_ends_when_it_fell_asleep()
    {
        _recorder.SetFront(At(Asha));
        Live(60, Asha, Excel);
        _time.Advance(TimeSpan.FromMinutes(30));
        Live(60, Asha, Excel);

        var kept = Kept();
        Assert.Equal([Start, Start.AddMinutes(31)], kept.Minutes.Select(m => m.At));
        Assert.Equal([Start.AddSeconds(60), Start.AddMinutes(32)], kept.Apps.Select(a => a.To));
        Assert.Equal(Start.AddMinutes(31).AddSeconds(1), kept.Apps[1].From);
    }

    [Fact]
    public void Two_people_who_switch_have_their_own_apps_and_the_minute_goes_to_who_had_most_of_it()
    {
        _recorder.SetFront(At(Asha));
        Live(20, Asha, Excel, keys: 1);
        _recorder.SetFront(new SignedIn(2, Ravi, InFront: true, IsLocked: false));
        Live(41, Ravi, Site, keys: 2);
        _recorder.Seen(Asha, new Sample(500, 0, false, Excel)); // Her helper has no business here any more.

        var kept = Kept();
        Assert.Equal((Ravi.Fingerprint, 78), (kept.Minutes[0].Account, kept.Minutes[0].Keys));
        Assert.Equal([(Asha.Fingerprint, "Microsoft Excel"), (Ravi.Fingerprint, "Google Chrome")], kept.Apps.Select(a => (a.Account, a.App)));
    }

    // The first one leaves early in the minute, and neither has half of it.
    [Theory]
    [InlineData(22, 0, 16, 2, "Ravi", 32)]
    [InlineData(22, 1, 16, 2, "Asha", 22)]
    [InlineData(22, 0, 16, 0, null, 0)]
    [InlineData(35, 0, 16, 2, "Asha", 0)]
    public void Input_isnt_lost_because_someone_who_did_nothing_had_a_little_more_of_the_minute(
        int first, int firstKeys, int second, int secondKeys, string? whose, int keys)
    {
        _recorder.SetFront(At(Asha));
        Live(first, Asha, Excel, keys: firstKeys);
        _recorder.SetFront(null);
        Wait(58 - first - second);
        _recorder.SetFront(new SignedIn(2, Ravi, InFront: true, IsLocked: false));
        Live(second, Ravi, Site, keys: secondKeys);
        _recorder.SetFront(null);
        Wait(61);
        var minutes = Kept().Minutes;
        if (whose is null)
        {
            Assert.Empty(minutes);
            return;
        }

        var account = whose == "Ravi" ? Ravi : Asha;
        Assert.Equal(new MinuteRow(Start, account.Fingerprint, MinuteState.Active, keys, 0, false), Assert.Single(minutes));
    }

    [Fact]
    public void Each_app_and_site_has_its_own_time()
    {
        _recorder.SetFront(At(Asha));
        Live(30, Asha, Excel);
        Live(30, Asha, Site);
        Live(20, Asha, Site with { Title = "Invoice", Address = "portal.example/invoices/9" });
        Live(20, Asha, null);

        var apps = Kept().Apps;
        Assert.Equal(["Stock.xlsx - Excel", "Shipping bill - Google Chrome", "Invoice"], apps.Select(a => a.Title));
        Assert.Equal([30.0, 30, 20], apps.Select(a => (a.To - a.From).TotalSeconds));
        Assert.Equal(apps[0].To, apps[1].From);
        Assert.Equal(3, apps.Select(a => a.Id).Distinct().Count());
    }

    [Fact]
    public void One_app_ends_exactly_where_the_next_begins()
    {
        // Time goes on while the program works, also between two lines of it.
        var time = new RestlessTime(_time);
        var clock = new ServerClock(time);
        clock.Learn(time.GetUtcNow());
        var recorder = new Recorder(time, clock, _outbox);
        recorder.SetFront(At(Asha));
        for (var i = 0; i < 300; i++)
        {
            _time.Advance(TimeSpan.FromSeconds(1));
            recorder.Seen(Asha, new Sample(0, 0, false, i / 10 % 2 == 0 ? Excel : Site));
            recorder.Tick();
        }

        recorder.Stop();
        var apps = InTheOutbox().Apps;
        Assert.Equal(31, apps.Count);
        Assert.Equal(apps.Skip(1).Select(a => a.From), apps.SkipLast(1).Select(a => a.To));
    }

    private sealed class RestlessTime(FakeTimeProvider real) : TimeProvider
    {
        private long _more;

        public override long TimestampFrequency => real.TimestampFrequency;

        public override DateTimeOffset GetUtcNow() => real.GetUtcNow().AddTicks(++_more);

        public override long GetTimestamp() => real.GetTimestamp() + ++_more;
    }

    [Fact]
    public void A_window_that_turns_out_to_be_private_a_moment_later_is_one_piece()
    {
        _recorder.SetFront(At(Asha));
        Live(1, Asha, new FrontWindow("Google Chrome"));
        Live(30, Asha, Site with { IsPrivate = true });

        var piece = Assert.Single(Kept().Apps);
        Assert.Equal((null, Site.Address, true), (piece.Title, piece.Address, piece.PrivateWindow));
    }

    [Fact]
    public void A_title_that_comes_a_moment_after_its_window_belongs_to_it()
    {
        _recorder.SetFront(At(Asha));
        Live(1, Asha, Site with { Title = "New tab", Address = null });
        Live(30, Asha, Site);

        Assert.Equal((Site.Title, Site.Address), (Assert.Single(Kept().Apps).Title, Kept().Apps[0].Address));
    }

    [Fact]
    public void A_title_that_changes_all_the_time_cant_fill_the_day()
    {
        _recorder.SetFront(At(Asha));
        for (var i = 0; i < 3600; i += 3)
        {
            Live(3, Asha, new FrontWindow("Clock", $"{i} seconds"));
        }

        Live(30, Asha, Site);
        Live(30, Asha, new FrontWindow("Clock", "Another page"));

        // Which page it was isn't known any more, so none is named. A wrong one would be a false record.
        var apps = Kept().Apps;
        Assert.InRange(apps.Count, 300, 330);
        Assert.Equal(3659, apps.Sum(a => (a.To - a.From).TotalSeconds));
        Assert.True(apps.Where(a => a.Title?.EndsWith("seconds", StringComparison.Ordinal) == true).All(a => a.To - a.From <= TimeSpan.FromSeconds(3)));
        Assert.Contains(apps, a => a.Title == Site.Title);
        Assert.Equal("Another page", apps[^1].Title);
    }

    [Fact]
    public void A_private_window_keeps_its_app_and_site_but_never_its_title()
    {
        var kept = (Site with { IsPrivate = true }).Cleaned();

        Assert.Equal(new FrontWindow("Google Chrome", null, Site.Address, IsPrivate: true), kept);
    }

    [Theory]
    [InlineData("https://asha:secret@portal.example/x?mail=a@b.example", "https://portal.example/x?mail=a@b.example")]
    [InlineData("asha:secret@portal.example/x", "portal.example/x")]
    [InlineData("https://portal.example/x@y", "https://portal.example/x@y")]
    [InlineData("https://asha@corp.example:secret@portal.example/x", "https://portal.example/x")]
    [InlineData("view-source:https://asha:secret@portal.example/x", null)]
    [InlineData("  ", null)]
    public void A_name_and_password_in_an_address_never_stay(string address, string? kept)
    {
        Assert.Equal(kept, new FrontWindow("Firefox", null, address).Cleaned().Address);
    }

    [Fact]
    public void What_the_site_cant_store_is_taken_out()
    {
        var odd = new FrontWindow("App\0", new string('x', 299) + "😀", "a.example/" + new string('a', 3000)).Cleaned();

        Assert.Equal(("App", 299, 2000), (odd.App, odd.Title!.Length, odd.Address!.Length));
        Assert.Equal("Unknown program", new FrontWindow("\n").Cleaned().App);
    }

    [Theory]
    [InlineData("my half typed words")]
    [InlineData("invoice")]
    [InlineData("file:///C:/Users/asha/salary.pdf")]
    [InlineData("chrome://settings")]
    [InlineData("note:this")]
    public void Only_a_website_is_an_address(string text) =>
        Assert.Null(new FrontWindow("Google Chrome", null, text).Cleaned().Address);

    [Theory]
    [InlineData("portal.example")]
    [InlineData("portal.example:8080/x y")]
    [InlineData("localhost:8099/bill.html?bill=77120")]
    [InlineData("http://localhost:8099/")]
    public void A_website_stays_as_it_is(string address) =>
        Assert.Equal(address, new FrontWindow("Google Chrome", null, address).Cleaned().Address);

    // ---- the files that wait

    [Fact]
    public void Everything_is_ready_to_be_sent_within_four_minutes()
    {
        _recorder.SetFront(At(Asha));
        for (var i = 0; i < 1200; i++)
        {
            Live(1, Asha, Excel);
            var kept = InTheOutbox();
            var (minutes, apps) = (kept.Minutes, kept.Apps);
            if (minutes.Count > 0)
            {
                Assert.InRange(_time.GetUtcNow() - minutes[^1].At, TimeSpan.Zero, TimeSpan.FromMinutes(5));
                Assert.InRange(_time.GetUtcNow() - apps[^1].To, TimeSpan.Zero, TimeSpan.FromMinutes(3));
            }
            else
            {
                Assert.InRange(i, 0, 182);
            }
        }
    }

    [Fact]
    public void A_part_is_finished_every_three_minutes_and_what_goes_on_is_cut()
    {
        _recorder.SetFront(At(Asha));
        Live(400, Asha, Excel);

        var names = _outbox.Waiting();
        Assert.Equal(2, names.Count);
        var parts = names.Select(n => _outbox.Read(n)!).ToList();
        Assert.Equal(parts[0].Apps[^1].To, parts[1].Apps[0].From);
        Assert.NotEqual(parts[0].Apps[^1].Id, parts[1].Apps[0].Id);
        var all = Kept();
        Assert.Equal(all.Minutes.Count, all.Minutes.Select(m => m.At).Distinct().Count());
        Assert.Equal(399, all.Apps.Sum(a => (a.To - a.From).TotalSeconds));
    }

    [Fact]
    public void A_power_cut_costs_a_minute_at_most()
    {
        _recorder.SetFront(At(Asha));
        Live(150, Asha, Excel, keys: 1);

        var after = new Outbox(_folder, _key);
        var part = after.Read(Assert.Single(after.Waiting()))!;
        Assert.Equal(2, part.Minutes.Count);
        Assert.InRange(Assert.Single(part.Apps).To, Start.AddSeconds(118), Start.AddSeconds(120));
    }

    [Fact]
    public void The_files_can_be_read_with_the_programs_own_key_only()
    {
        _recorder.SetFront(At(Asha));
        Live(120, Asha, Excel);
        _recorder.Stop();

        var file = Assert.Single(Directory.GetFiles(_folder, "*.part"));
        Assert.DoesNotContain("Excel", File.ReadAllText(file), StringComparison.Ordinal);
        Assert.Null(new Outbox(_folder, Outbox.NewKey()).Read(Path.GetFileNameWithoutExtension(file)));
        var bytes = File.ReadAllBytes(file);
        bytes[^1] ^= 1;
        File.WriteAllBytes(file, bytes);
        Assert.Null(_outbox.Read(Path.GetFileNameWithoutExtension(file)));
    }

    [Fact]
    public void What_is_older_than_the_site_takes_goes_away()
    {
        _recorder.SetFront(At(Asha));
        Live(120, Asha, Excel);
        _recorder.Stop();

        _outbox.Clean(Start.AddDays(6));
        Assert.Single(_outbox.Waiting());
        _outbox.Clean(Start.AddDays(8));
        Assert.Empty(Directory.GetFiles(_folder, "*.part"));
    }

    [Fact]
    public void What_is_too_old_goes_away_without_any_internet()
    {
        _recorder.SetFront(At(Asha));
        Live(200, Asha, Excel);
        Assert.Single(_outbox.Waiting());

        _time.Advance(TimeSpan.FromDays(8));
        Wait(61);
        Assert.Empty(_outbox.Waiting());
    }

    // ---- what the review of 23 December 2026 found

    [Fact]
    public void A_full_disk_loses_nothing_and_stops_nobody()
    {
        // Something else stands where the folder should be, so nothing can be written.
        var folder = Path.Combine(_folder, "waiting");
        File.WriteAllText(folder, "in the way");
        var outbox = new Outbox(folder, _key);
        var recorder = new Recorder(_time, _clock, outbox);
        recorder.SetFront(At(Asha));
        for (var i = 0; i < 1800; i++)
        {
            _time.Advance(TimeSpan.FromSeconds(1));
            recorder.Seen(Asha, new Sample(1, 0, false, Excel));
            recorder.Tick();
        }

        Assert.NotNull(recorder.Problem);
        recorder.SetFront(null);
        for (var i = 0; i < 60; i++)
        {
            _time.Advance(TimeSpan.FromSeconds(1));
            recorder.Seen(Asha, new Sample(9, 9, true, Site)); // Nobody is in front, so this counts for nothing.
            recorder.Tick();
        }

        File.Delete(folder);
        for (var i = 0; i < 200; i++)
        {
            _time.Advance(TimeSpan.FromSeconds(1));
            recorder.Tick();
        }

        var parts = outbox.Waiting().Select(n => outbox.Read(n)!).ToList();
        Assert.Null(recorder.Problem);
        Assert.Equal(1800, parts.SelectMany(p => p.Minutes).Sum(m => m.Keys));
        Assert.Equal(31, parts.SelectMany(p => p.Minutes).Select(m => m.At).Distinct().Count());
        Assert.Equal(1799, parts.SelectMany(p => p.Apps).Sum(a => (a.To - a.From).TotalSeconds));
        Assert.DoesNotContain(parts.SelectMany(p => p.Apps), a => a.App == Site.App);
    }

    [Fact]
    public void A_helper_that_was_tampered_with_cant_fill_the_pc_or_use_up_the_day_of_others()
    {
        _recorder.SetFront(At(Asha));
        for (var i = 0; i < 20_000; i++)
        {
            _recorder.Seen(Asha, new Sample(int.MaxValue, int.MaxValue, true, new FrontWindow($"App {i}")));
        }

        Live(1, Asha, Excel);
        for (var i = 0; i < 2 * 86_400; i++)
        {
            _time.Advance(TimeSpan.FromSeconds(0.5));
            _recorder.Seen(Asha, new Sample(1000, 1000, true, new FrontWindow($"App {i}")));
            if (i % 2 == 0)
            {
                _recorder.Tick();
            }
        }

        _recorder.SetFront(new SignedIn(2, Ravi, InFront: true, IsLocked: false));
        Live(60, Ravi, Excel);

        var kept = Kept();
        Assert.All(kept.Minutes, m => Assert.InRange(m.Keys, 0, 5000));
        Assert.All(kept.Minutes, m => Assert.InRange(m.Clicks, 0, 5000));
        Assert.InRange(kept.Apps.Count(a => a.Account == Asha.Fingerprint), 1, 9000);
        Assert.Contains(kept.Apps, a => a.Account == Ravi.Fingerprint);
        Assert.All(_outbox.Waiting(), n => Assert.InRange(_outbox.Read(n)!.Apps.Count, 0, 1000));
    }

    [Fact]
    public void A_minute_goes_on_after_a_quick_restart_and_comes_once()
    {
        _recorder.SetFront(At(Asha));
        Live(75, Asha, Excel, keys: 1);
        _recorder.Stop();
        _recorder.Seen(Asha, new Sample(100, 0, false, Excel)); // Too late.

        var again = new Recorder(_time, _clock, new Outbox(_folder, _key));
        again.Tick();
        again.SetFront(At(Asha));
        for (var i = 0; i < 60; i++)
        {
            _time.Advance(TimeSpan.FromSeconds(1));
            again.Seen(Asha, new Sample(1, 0, false, Excel));
            again.Tick();
        }

        again.Stop();
        Assert.Equal([(Start, 59), (Start.AddMinutes(1), 60)], InTheOutbox().Minutes.Select(m => (m.At, m.Keys)));
    }

    [Theory]
    [InlineData(30)]
    [InlineData(-30)]
    [InlineData(90)]
    [InlineData(-1031)]
    public void A_correction_that_isnt_whole_minutes_leaves_no_minute_out_and_none_twice(int seconds)
    {
        foreach (var at in (int[])[100, 140])
        {
            var folder = Path.Combine(_folder, $"{at}");
            var (outbox, clock) = (new Outbox(folder, _key), new ServerClock(_time));
            var recorder = new Recorder(_time, clock, outbox);
            recorder.SetFront(At(Asha));
            for (var i = 0; i < 400; i++)
            {
                _time.Advance(TimeSpan.FromSeconds(1));
                if (i == at)
                {
                    clock.Learn(_time.GetUtcNow().AddSeconds(seconds));
                }

                recorder.Seen(Asha, new Sample(1, 0, false, i % 40 < 20 ? Excel : Site));
                recorder.Tick();
            }

            _time.Advance(TimeSpan.FromSeconds(1));
            recorder.SetFront(null);
            for (var i = 0; i < 200; i++)
            {
                _time.Advance(TimeSpan.FromSeconds(1));
                recorder.Tick();
            }

            var parts = outbox.Waiting().Select(n => outbox.Read(n)!).ToList();
            var minutes = parts.SelectMany(p => p.Minutes).OrderBy(m => m.At).ToList();
            Assert.Equal(400, minutes.Sum(m => m.Keys));
            Assert.All(minutes, m => Assert.InRange(m.Keys, 1, 61));
            Assert.Equal(minutes.Count - 1, (minutes[^1].At - minutes[0].At).TotalMinutes);
            Assert.Equal(minutes.Count, minutes.Select(m => m.At).Distinct().Count());
            var apps = parts.SelectMany(p => p.Apps).OrderBy(a => a.From).ToList();
            Assert.All(apps.Zip(apps.Skip(1)), two => Assert.True(two.First.To <= two.Second.From));
            Assert.InRange(apps.Sum(a => (a.To - a.From).TotalSeconds), 399, 401);
        }
    }

    [Fact]
    public void A_late_answer_doesnt_turn_back_the_time()
    {
        _time.Advance(TimeSpan.FromMinutes(10));
        _clock.Learn(_time.GetUtcNow().AddSeconds(-8), took: TimeSpan.FromSeconds(8));
        Assert.Equal(_time.GetUtcNow(), _clock.ServerNow());

        // An answer that came at once and is behind says that this clock really is ahead.
        _clock.Learn(_time.GetUtcNow().AddSeconds(-1), took: TimeSpan.FromMilliseconds(80));
        Assert.Equal(_time.GetUtcNow().AddSeconds(-1), _clock.ServerNow());
    }

    /// <summary>A run of the program without internet.</summary>
    private void RunOffline()
    {
        var recorder = new Recorder(_time, new ServerClock(_time), _outbox);
        recorder.SetFront(At(Asha));
        for (var i = 0; i < 200; i++)
        {
            _time.Advance(TimeSpan.FromSeconds(1));
            recorder.Seen(Asha, new Sample(1, 0, false, Excel));
            recorder.Tick();
        }

        recorder.Stop();
    }

    [Fact]
    public void Times_that_were_guessed_before_a_restart_are_put_right_too()
    {
        RunOffline();
        _time.Advance(TimeSpan.FromHours(10));
        Assert.Empty(_outbox.Waiting());

        // The PC's clock turns out to be 17 minutes ahead.
        var clock = new ServerClock(_time);
        var recorder = new Recorder(_time, clock, _outbox);
        clock.Learn(_time.GetUtcNow().AddMinutes(-17));
        recorder.Tick();

        Assert.Equal(Start.AddMinutes(-17).AddSeconds(1), InTheOutbox().Apps[0].From);
        Assert.Equal(200, InTheOutbox().Minutes.Sum(m => m.Keys));
    }

    [Fact]
    public void Times_that_nobody_can_know_any_more_are_left_out()
    {
        RunOffline();

        // A PC whose clock begins at the same moment at each start. What it noted before would stand
        // beside what is noted now, and nobody knows on which day it was.
        var time = new FakeTimeProvider(Start);
        var clock = new ServerClock(time);
        var recorder = new Recorder(time, clock, new Outbox(_folder, _key));
        recorder.Tick();
        time.Advance(TimeSpan.FromSeconds(10));
        clock.Learn(Start.AddDays(3));
        recorder.Tick();

        Assert.True(InTheOutbox().IsEmpty);
        Assert.Empty(Directory.GetFiles(_folder));
    }

    // ---- on their way to the site

    private readonly StandInServer _server = new();
    private readonly MemoryStore _store = new() { DeviceKey = StandInServer.IssuedKey };

    private AgentLoop Loop(TimeProvider? time = null) => new(
        _server, _store, time ?? _time, new PcFacts("DEMO-PC-01", "10.0.19045", "0.3.0"), StandInServer.GoodCode, _outbox);

    private void KeepParts(int count)
    {
        for (var i = 0; i < count; i++)
        {
            var at = Start.AddMinutes(4 * i);
            var apps = Enumerable.Range(0, 100).Select(n => new AppPiece(Guid.NewGuid(), Asha.Fingerprint, at, at.AddSeconds(1), $"App {i}", null, null, false));
            _outbox.Write(Outbox.NewName(at), new ActivityPart([new MinuteRow(at, Asha.Fingerprint, MinuteState.Active, 1, 1, true)], [.. apps]), isFinished: true);
        }

        _server.ServerTime = Start.AddHours(1);
        _time.Advance(TimeSpan.FromHours(1));
        _store.AccountsNamed.Add(Asha.Fingerprint);
    }

    [Fact]
    public async Task A_file_that_windows_doesnt_open_now_holds_up_nothing_else()
    {
        KeepParts(3);

        // A folder in the place of the file can't be opened as one, on any system.
        var first = Directory.GetFiles(_folder).Order().First();
        var saved = await File.ReadAllBytesAsync(first, TestContext.Current.CancellationToken);
        File.Delete(first);
        Directory.CreateDirectory(first);
        await Loop().RunOnceAsync(CancellationToken.None);
        Assert.Equal(2, _server.Batches.Values.Sum(b => b.Minutes!.Count));

        Directory.Delete(first);
        await File.WriteAllBytesAsync(first, saved, TestContext.Current.CancellationToken);
        await Loop().RunOnceAsync(CancellationToken.None);
        Assert.Equal(3, _server.Batches.Values.Sum(b => b.Minutes!.Count));
    }

    [Fact]
    public async Task One_bad_part_among_many_doesnt_use_up_the_calls_of_an_hour()
    {
        KeepParts(600);
        _server.RefusesApp = "App 300";
        await Loop().RunOnceAsync(CancellationToken.None);

        Assert.Equal(599, _server.Batches.Values.Sum(b => b.Minutes!.Count));
        Assert.InRange(_server.Uploads, 60, 100);
    }

    /// <summary>Someone may want to watch, or the settings may have changed, while days of work are on their way.</summary>
    [Fact]
    public async Task A_long_backlog_does_not_hold_up_the_next_check_in()
    {
        KeepParts(600);
        _server.WhileUploading = () => _time.Advance(TimeSpan.FromSeconds(3));
        var loop = Loop();
        var before = _time.GetTimestamp();
        var wait = await loop.RunOnceAsync(CancellationToken.None);
        Assert.InRange(_time.GetElapsedTime(before).TotalSeconds, 3, 10);
        Assert.InRange(wait.TotalSeconds, 0, 5);

        while (wait < TimeSpan.FromMinutes(1))
        {
            wait = await loop.RunOnceAsync(CancellationToken.None);
        }

        Assert.Equal(600, _server.Batches.Values.Sum(b => b.Minutes!.Count));
    }

    [Fact]
    public async Task What_an_account_did_waits_until_the_site_has_heard_of_it()
    {
        KeepParts(2);
        _store.AccountsNamed.Clear();
        var loop = Loop();
        await loop.RunOnceAsync(CancellationToken.None);
        Assert.Empty(_server.Batches);
        Assert.Equal(2, _outbox.Waiting().Count);

        _store.AccountsNamed.Add(Asha.Fingerprint);
        await loop.RunOnceAsync(CancellationToken.None);
        Assert.Equal(2, _server.Batches.Values.Sum(b => b.Minutes!.Count));
    }

    [Fact]
    public async Task A_cancelled_pc_keeps_nothing()
    {
        KeepParts(2);
        _server.KeyCancelled = true;
        await Loop().RunOnceAsync(CancellationToken.None);

        Assert.Empty(Directory.GetFiles(_folder));
    }

    [Fact]
    public async Task What_waited_without_internet_arrives_whole_in_order_and_once()
    {
        KeepParts(12);
        _server.LoseNextReply = true;
        var loop = Loop();
        await loop.RunOnceAsync(CancellationToken.None);
        _time.Advance(TimeSpan.FromMinutes(1));
        _server.ServerTime += TimeSpan.FromMinutes(1);
        await loop.RunOnceAsync(CancellationToken.None);

        Assert.Equal([10, 2], _server.Batches.Values.Select(b => b.Minutes!.Count));
        Assert.Equal(1200, _server.Batches.Values.Sum(b => b.Apps!.Count));
        Assert.Equal(12, _server.Batches.Values.SelectMany(b => b.Minutes!).Select(m => m.At).Distinct().Count());
        Assert.Empty(Directory.GetFiles(_folder));
    }

    [Fact]
    public async Task One_part_that_the_site_refuses_blocks_nothing_else()
    {
        KeepParts(8);
        _server.RefusesApp = "App 5";
        var loop = Loop();
        await loop.RunOnceAsync(CancellationToken.None);

        Assert.Equal(7, _server.Batches.Values.Sum(b => b.Minutes!.Count));
        Assert.Equal(1, loop.Refused);
        Assert.Empty(Directory.GetFiles(_folder));
    }

    [Fact]
    public async Task A_busy_site_is_left_alone_for_ten_minutes()
    {
        KeepParts(1);
        _server.IsBusy = true;
        var loop = Loop();
        await loop.RunOnceAsync(CancellationToken.None);
        _server.IsBusy = false;
        _time.Advance(TimeSpan.FromMinutes(9));
        await loop.RunOnceAsync(CancellationToken.None);
        Assert.Empty(_server.Batches);

        _time.Advance(TimeSpan.FromMinutes(1));
        await loop.RunOnceAsync(CancellationToken.None);
        Assert.Single(_server.Batches);
    }

    // ---- before the program goes for good

    [Fact]
    public void A_program_that_goes_for_good_sends_its_last_minute_too()
    {
        _recorder.SetFront(At(Asha));
        Live(115, Asha, Excel, keys: 1);
        _recorder.Stop(forGood: true);

        var kept = InTheOutbox();
        Assert.Equal([Start, Start.AddMinutes(1)], kept.Minutes.Select(m => m.At));
        Assert.Equal(Start.AddSeconds(115), kept.Apps[^1].To);
        Assert.Null(_outbox.TakeOpenMinute());
    }

    [Theory]
    [InlineData(0, false)]
    [InlineData(1, true)]
    public void A_minute_that_had_only_begun_at_a_removal_counts_with_some_input(int keys, bool counts)
    {
        _recorder.SetFront(At(Asha));
        Live(59, Asha, Excel, keys: 1);
        Live(12, Asha, Excel, keys: keys);
        _recorder.Stop(forGood: true);

        var kept = InTheOutbox();
        Assert.Equal(counts ? [Start, Start.AddMinutes(1)] : [Start], kept.Minutes.Select(m => m.At));
        Assert.Equal(Start.AddSeconds(71), kept.Apps[^1].To);
    }

    [Fact]
    public async Task All_is_sent_only_when_nothing_waits_that_the_site_would_take()
    {
        KeepParts(2);
        var loop = Loop();
        Assert.False(loop.HasSentAll);
        _server.UploadsBroken = true;
        await loop.RunOnceAsync(CancellationToken.None);
        Assert.False(loop.HasSentAll);

        // The site would refuse what an account did of which it never heard.
        _store.AccountsNamed.Clear();
        Assert.True(loop.HasSentAll);
        _store.WaitingEvents.Add(new AgentEvent(Guid.NewGuid(), AgentEventKind.Tamper, Start));
        Assert.False(loop.HasSentAll);
        _store.WaitingEvents.Clear();
        _store.AccountsNamed.Add(Asha.Fingerprint);
        _server.UploadsBroken = false;
        loop.Hurry();
        await loop.RunOnceAsync(CancellationToken.None);
        Assert.True(loop.HasSentAll);
        Assert.Equal(2, _server.Batches.Values.Sum(b => b.Minutes?.Count ?? 0));
    }

    /// <summary>After a start the time is a guess, and what was noted with a guess isn't counted as waiting yet.</summary>
    [Fact]
    public void Before_the_first_check_in_nobody_can_say_that_all_is_sent() => Assert.False(Loop().HasSentAll);

    [Fact]
    public async Task In_a_hurry_a_failed_upload_is_tried_again_at_once_but_a_busy_site_is_left_alone()
    {
        KeepParts(1);
        _server.UploadsBroken = true;
        var loop = Loop();
        await loop.RunOnceAsync(CancellationToken.None);
        await loop.RunOnceAsync(CancellationToken.None);
        Assert.Equal(1, _server.Uploads);
        loop.Hurry();
        await loop.RunOnceAsync(CancellationToken.None);
        Assert.Equal(2, _server.Uploads);

        (_server.UploadsBroken, _server.IsBusy) = (false, true);
        loop.Hurry();
        await loop.RunOnceAsync(CancellationToken.None);
        _server.IsBusy = false;
        loop.Hurry();
        await loop.RunOnceAsync(CancellationToken.None);
        Assert.Empty(_server.Batches);
    }

    [Fact]
    public async Task The_site_hears_how_old_the_oldest_activity_is()
    {
        KeepParts(2);
        _server.UploadsBroken = true;
        var loop = Loop();
        await loop.RunOnceAsync(CancellationToken.None);
        await loop.RunOnceAsync(CancellationToken.None);
        Assert.Equal(Start, _server.CheckIns[^1].UnsentSince);
    }

    /// <summary>Whoever tries again and again without internet must not hold up the work of the day.</summary>
    [Fact]
    public async Task Activity_goes_before_the_tries_that_were_made_without_internet()
    {
        KeepParts(1);
        _store.OfflineTries.Add(new UninstallRequest(Guid.NewGuid(), "40999999", Offline: true, At: Start));
        _server.RequestsAreBusy = true;
        await Loop().RunOnceAsync(CancellationToken.None);
        Assert.Single(_server.Batches);
        Assert.Single(_store.OfflineTries);
    }

    [Theory]
    [InlineData(-5 * 365 * 24 * 60)]
    [InlineData(17)]
    public async Task A_wrong_clock_without_internet_is_put_right_when_the_site_is_reached(int minutesOff)
    {
        _server.ServerTime = Start.AddMinutes(-minutesOff);
        var loop = Loop();
        var recorder = new Recorder(_time, loop.Clock, _outbox);
        _store.AccountsNamed.Add(Asha.Fingerprint);
        loop.HelperEnded();
        recorder.SetFront(At(Asha));
        for (var i = 0; i < 330; i++)
        {
            _time.Advance(TimeSpan.FromSeconds(1));
            recorder.Seen(Asha, new Sample(1, 0, false, Excel));
            recorder.Tick();
        }

        _server.ServerTime += TimeSpan.FromSeconds(330);
        await loop.RunOnceAsync(CancellationToken.None);
        recorder.Tick();
        _time.Advance(TimeSpan.FromMinutes(1));
        _server.ServerTime += TimeSpan.FromMinutes(1);
        recorder.Tick();
        recorder.Stop();
        await loop.RunOnceAsync(CancellationToken.None);

        var right = Start.AddMinutes(-minutesOff);
        Assert.Equal(right, Assert.Single(_server.Batches.Values.SelectMany(b => b.Events)).At);
        var minutes = _server.Batches.Values.SelectMany(b => b.Minutes ?? []).ToList();
        Assert.Equal(Enumerable.Range(0, 6).Select(i => right.AddMinutes(i)), minutes.Select(m => m.At));
        Assert.Equal(right.AddSeconds(1), _server.Batches.Values.SelectMany(b => b.Apps ?? []).Min(a => a.From));
        Assert.Empty(Directory.GetFiles(_folder, "2*"));
    }

    [Fact]
    public async Task The_error_of_the_clock_is_remembered_for_a_start_without_internet()
    {
        _server.ServerTime = Start.AddMinutes(-20);
        await Loop().RunOnceAsync(CancellationToken.None);

        Assert.Equal(Start.AddMinutes(-20), new AgentLoop(
            _server, _store.Reopen(), _time, new PcFacts("DEMO-PC-01", "10.0.19045", "0.3.0"), StandInServer.GoodCode).Clock.ServerNow());
    }
}
