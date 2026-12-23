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

    private ActivityPart Kept()
    {
        _recorder.Stop();
        var parts = new Outbox(_folder, _key).Waiting(_clock.ServerNow()).Select(n => _outbox.Read(n)!).ToList();
        return new ActivityPart([.. parts.SelectMany(p => p.Minutes)], [.. parts.SelectMany(p => p.Apps)]);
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
        var recorder = new Recorder(time, new ServerClock(time), _outbox);
        recorder.SetFront(At(Asha));
        for (var i = 0; i < 300; i++)
        {
            _time.Advance(TimeSpan.FromSeconds(1));
            recorder.Seen(Asha, new Sample(0, 0, false, i / 10 % 2 == 0 ? Excel : Site));
            recorder.Tick();
        }

        recorder.Stop();
        var apps = _outbox.Waiting(Start).SelectMany(n => _outbox.Read(n)!.Apps).ToList();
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

        var apps = Kept().Apps;
        Assert.InRange(apps.Count, 300, 330);
        Assert.Equal(3599, apps.Sum(a => (a.To - a.From).TotalSeconds));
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
    [InlineData("  ", null)]
    public void A_name_and_password_in_an_address_never_stay(string address, string? kept)
    {
        Assert.Equal(kept, new FrontWindow("Firefox", null, address).Cleaned().Address);
    }

    [Fact]
    public void What_the_site_cant_store_is_taken_out()
    {
        var odd = new FrontWindow("App\0", new string('x', 299) + "😀", new string('a', 3000)).Cleaned();

        Assert.Equal(("App", 299, 2000), (odd.App, odd.Title!.Length, odd.Address!.Length));
        Assert.Equal("Unknown program", new FrontWindow("\n").Cleaned().App);
    }

    // ---- the files that wait

    [Fact]
    public void A_part_is_finished_every_four_minutes_and_what_goes_on_is_cut()
    {
        _recorder.SetFront(At(Asha));
        Live(601, Asha, Excel);

        var names = _outbox.Waiting(_clock.ServerNow());
        Assert.Equal(2, names.Count);
        var parts = names.Select(n => _outbox.Read(n)!).ToList();
        Assert.Equal(parts[0].Apps[^1].To, parts[1].Apps[0].From);
        Assert.NotEqual(parts[0].Apps[^1].Id, parts[1].Apps[0].Id);
        var all = Kept();
        Assert.Equal(all.Minutes.Count, all.Minutes.Select(m => m.At).Distinct().Count());
        Assert.Equal(600, all.Apps.Sum(a => (a.To - a.From).TotalSeconds));
    }

    [Fact]
    public void A_power_cut_costs_a_minute_at_most()
    {
        _recorder.SetFront(At(Asha));
        Live(150, Asha, Excel, keys: 1);

        var after = new Outbox(_folder, _key);
        var part = after.Read(Assert.Single(after.Waiting(_clock.ServerNow())))!;
        Assert.Equal(2, part.Minutes.Count);
        Assert.InRange(Assert.Single(part.Apps).To, Start.AddSeconds(118), Start.AddSeconds(120));
    }

    [Fact]
    public void The_files_can_be_read_with_the_programs_own_key_only()
    {
        _recorder.SetFront(At(Asha));
        Live(120, Asha, Excel);
        _recorder.Stop();

        var file = Assert.Single(Directory.GetFiles(_folder));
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

        Assert.Single(_outbox.Waiting(Start.AddDays(9)));
        Assert.Empty(_outbox.Waiting(Start.AddDays(11)));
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
            _outbox.Write(_outbox.NewName(at), new ActivityPart([new MinuteRow(at, Asha.Fingerprint, MinuteState.Active, 1, 1, true)], [.. apps]), isFinished: true);
        }

        _server.ServerTime = Start.AddHours(1);
        _time.Advance(TimeSpan.FromHours(1));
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

    [Theory]
    [InlineData(-5 * 365 * 24 * 60)]
    [InlineData(17)]
    public async Task A_wrong_clock_without_internet_is_put_right_when_the_site_is_reached(int minutesOff)
    {
        _server.ServerTime = Start.AddMinutes(-minutesOff);
        var loop = Loop();
        var recorder = new Recorder(_time, loop.Clock, _outbox);
        loop.TimeLearned += recorder.Move;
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
        recorder.Stop();
        await loop.RunOnceAsync(CancellationToken.None);

        var right = Start.AddMinutes(-minutesOff);
        Assert.Equal(right, Assert.Single(_server.Batches.Values.SelectMany(b => b.Events)).At);
        var minutes = _server.Batches.Values.SelectMany(b => b.Minutes ?? []).ToList();
        Assert.Equal(Enumerable.Range(0, 6).Select(i => right.AddMinutes(i)), minutes.Select(m => m.At));
        Assert.Equal(right.AddSeconds(1), _server.Batches.Values.SelectMany(b => b.Apps ?? []).Min(a => a.From));
        Assert.Empty(Directory.GetFiles(_folder));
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
