using DayDesk.Agent.Core;
using Microsoft.Extensions.Time.Testing;
using Xunit;

namespace DayDesk.Agent.Tests;

/// <summary>M14: storage, scans, the clipboard, networks, failed sign-ins and Private time.</summary>
public sealed class LogTests : IDisposable
{
    private static readonly WindowsAccount Asha = WindowsAccount.Of(@"DEMO-PC-01\asha", "S-1-5-21-1-1-1-1001");
    private static readonly WindowsAccount Ravi = WindowsAccount.Of(@"DEMO-PC-01\ravi", "S-1-5-21-1-1-1-1002");
    private static readonly DateTimeOffset Start = new(2027, 1, 4, 4, 0, 0, TimeSpan.Zero);
    private static readonly NetworkNow Office = new("a", ConnectionKind.Wifi, "DEX-MUM-5G");
    private static readonly NetworkNow Cable = new("b", ConnectionKind.Cable, "demo.example");
    private static readonly Dictionary<string, string> Stick = new() { ["1"] = "SanDisk Ultra 64 GB" };
    private static readonly Dictionary<string, string> NoStick = [];

    private readonly string _folder = Directory.CreateTempSubdirectory("daydesk-logs-").FullName;
    private readonly byte[] _key = Outbox.NewKey();
    private readonly FakeTimeProvider _time = new(Start);
    private readonly ServerClock _clock;
    private readonly Outbox _outbox;
    private LogDesk _desk;

    public LogTests()
    {
        _time.SetLocalTimeZone(TimeZoneInfo.CreateCustomTimeZone("IST", TimeSpan.FromHours(5.5), "IST", "IST"));
        _clock = new ServerClock(_time);
        _clock.Learn(Start);
        _outbox = new Outbox(_folder, _key);
        _desk = new LogDesk(_time, _clock, _outbox);
    }

    public void Dispose() => Directory.Delete(_folder, recursive: true);

    private PcLogs Kept() => _outbox.Waiting().Select(n => _outbox.Read(n)!.Logs!).Aggregate(new PcLogs(), (all, next) => all.With(next));

    private void Live(int seconds)
    {
        for (var i = 0; i < seconds; i++)
        {
            _time.Advance(TimeSpan.FromSeconds(1));
            _desk.Tick();
        }
    }

    private void StartAgain(ServerClock? clock = null) => _desk = new LogDesk(_time, clock ?? _clock, _outbox);

    [Fact]
    public void Nothing_is_on_the_disk_before_something_was_noted()
    {
        _desk.Usb(Stick);
        _desk.Networks([Office], hasInternet: true);
        _desk.SetFront(Asha, mayNote: false);
        Live(120);
        Assert.Empty(Directory.GetFiles(_folder));
        _desk.SetFront(Asha, mayNote: true);
        _desk.Usb(Stick);
        Live(1);
        Assert.NotEmpty(Directory.GetFiles(_folder));
    }

    // ---- storage

    [Fact]
    public void A_stick_is_told_when_it_comes_and_goes_but_not_what_was_there_already()
    {
        _desk.SetFront(Asha, mayNote: true);
        _desk.Usb(new Dictionary<string, string> { ["0"] = "Old disk 1 TB" });
        Assert.Null(Kept().Usb);
        _desk.Usb(new Dictionary<string, string> { ["0"] = "Old disk 1 TB", ["1"] = "SanDisk Ultra 64 GB" });
        Live(60);
        _desk.Usb(new Dictionary<string, string> { ["0"] = "Old disk 1 TB" });
        Assert.Equal(
            [("SanDisk Ultra 64 GB", UsbEvent.PluggedIn, Start), ("SanDisk Ultra 64 GB", UsbEvent.Removed, Start.AddMinutes(1))],
            Kept().Usb!.Select(u => (u.Device, u.Event, u.At)));
        Assert.All(Kept().Usb!, u => Assert.Equal(Asha.Fingerprint, u.Account));
    }

    [Fact]
    public void The_network_goes_on_from_the_first_full_minute_after_Private_time()
    {
        // The site counts Private time by whole minutes, and refuses a connection that begins in the last of them.
        NetworkNow[] office = [new("1", ConnectionKind.Cable, "OFFICE")];
        _desk.SetFront(Asha, mayNote: true);
        _desk.Usb(NoStick);
        _desk.Networks(office, hasInternet: true);
        Live(30);
        _desk.SetPrivate(Asha, true);
        Live(75);
        _desk.SetPrivate(Asha, false);
        _desk.Usb(NoStick);
        _desk.Networks(office, hasInternet: true);
        Live(5);

        // A stick that comes in the rest of that minute isn't forgotten.
        _desk.Usb(Stick);
        _desk.Networks(office, hasInternet: true);
        Assert.Single(Kept().Network!);
        Assert.Null(Kept().Usb);
        StartAgain();
        _desk.SetFront(Asha, mayNote: true);
        Live(5);
        _desk.Usb(Stick);
        _desk.Networks(office, hasInternet: true);
        Assert.Single(Kept().Network!);
        Live(5);
        _desk.Usb(Stick);
        _desk.Networks(office, hasInternet: true);
        Assert.Equal((Start.AddMinutes(2), null), (Kept().Network![^1].From, Kept().Network![^1].To));
        Assert.Equal((UsbEvent.PluggedIn, Start.AddMinutes(2)), (Kept().Usb!.Single().Event, Kept().Usb!.Single().At));
    }

    [Fact]
    public void A_phone_or_a_printer_is_told_like_a_stick_but_is_no_storage_for_the_rules()
    {
        var used = new List<string>();
        _desk.Used = (_, _, name) => used.Add(name);
        var keyboard = new Dictionary<string, string> { ["k"] = "USB Keyboard (keyboard)" };
        var both = new Dictionary<string, string>(keyboard) { ["p"] = "Galaxy A52 (phone or camera)" };
        _desk.SetFront(Asha, mayNote: true);
        _desk.Usb(NoStick);
        _desk.UsbDevices(null);
        _desk.UsbDevices(keyboard);
        Assert.Null(Kept().Usb);
        _desk.UsbDevices(both);
        Live(1);
        _desk.Usb(Stick);
        Live(1);
        _desk.UsbDevices(keyboard);
        Live(1);
        Assert.Equal(
            [("Galaxy A52 (phone or camera)", UsbEvent.PluggedIn), ("SanDisk Ultra 64 GB", UsbEvent.PluggedIn), ("Galaxy A52 (phone or camera)", UsbEvent.Removed)],
            Kept().Usb!.Select(u => (u.Device, u.Event)));
        Assert.Equal(["SanDisk Ultra 64 GB"], used);

        // Private time: neither what comes in it nor what goes in it is told, also later.
        _desk.SetPrivate(Asha, true);
        _desk.UsbDevices(both);
        _desk.SetPrivate(Asha, false);
        _desk.Usb(Stick);

        // The program is sure of a device after two looks, so one that came just before the end shows up after it.
        _desk.UsbDevices(keyboard);
        _desk.UsbDevices(both);
        Live(61);
        _desk.UsbDevices(both);
        Assert.Equal(3, Kept().Usb!.Count);

        // And over a restart.
        Live(60);
        StartAgain();
        _desk.SetFront(Asha, mayNote: true);
        _desk.UsbDevices(keyboard);
        Assert.Equal(UsbEvent.Removed, Kept().Usb![^1].Event);
        Assert.Equal(4, Kept().Usb!.Count);
    }

    [Fact]
    public void What_was_plugged_in_while_the_PC_was_off_is_told_once_someone_is_there()
    {
        _desk.SetFront(Asha, mayNote: true);
        _desk.Usb(NoStick);
        _desk.Tick();
        StartAgain();
        _desk.Usb(Stick);
        _desk.SetFront(null, mayNote: false);
        Assert.Null(Kept().Usb);
        _desk.SetFront(Asha, mayNote: true);
        Assert.Equal(UsbEvent.PluggedIn, Assert.Single(Kept().Usb!).Event);
        _desk.Tick();
        StartAgain();
        _desk.SetFront(Asha, mayNote: true);
        _desk.Usb(Stick);
        Assert.Single(Kept().Usb!);
    }

    [Fact]
    public void What_someone_does_whose_account_isnt_recorded_is_never_told_of_the_next_one()
    {
        _desk.SetFront(Asha, mayNote: true);
        _desk.Usb(NoStick);
        _desk.SetFront(Ravi, mayNote: false);
        _desk.Usb(Stick);
        _desk.SetFront(Asha, mayNote: true);
        _desk.Usb(Stick);
        Assert.Null(Kept().Usb);
        _desk.Usb(NoStick);
        Assert.Equal(UsbEvent.Removed, Assert.Single(Kept().Usb!).Event);
    }

    // ---- networks

    [Fact]
    public void A_connection_is_told_at_its_beginning_and_again_with_its_end()
    {
        _desk.SetFront(Asha, mayNote: true);
        _desk.Networks([Office], hasInternet: true);
        var begun = Assert.Single(Kept().Network!);
        Assert.Equal((Start, null, ConnectionKind.Wifi, "DEX-MUM-5G", Asha.Fingerprint), (begun.From, begun.To, begun.Kind, begun.Name, begun.Account));
        Live(120);
        _desk.Networks([Cable], hasInternet: true);
        var all = Kept().Network!;
        Assert.Equal(2, all.Count);
        Assert.Equal((begun.Id, Start, Start.AddMinutes(2)), all.Single(n => n.Kind == ConnectionKind.Wifi) is var office ? (office.Id, office.From, office.To!.Value) : default);
        Assert.Null(all.Single(n => n.Kind == ConnectionKind.Cable).To);
    }

    [Fact]
    public void After_a_restart_a_connection_ends_at_the_last_moment_that_is_known()
    {
        _desk.SetFront(Asha, mayNote: true);
        _desk.Networks([Office], hasInternet: true);
        Live(200);
        _time.Advance(TimeSpan.FromHours(9));
        StartAgain();
        var ended = Assert.Single(Kept().Network!);
        Assert.InRange(ended.To!.Value, Start.AddSeconds(140), Start.AddSeconds(200));
        _desk.SetFront(Asha, mayNote: true);
        _desk.Networks([Office], hasInternet: true);
        Assert.Equal(2, Kept().Network!.Count);
        Assert.Contains(Kept().Network!, n => n.To is null && n.From == _time.GetUtcNow());
    }

    [Theory]
    [InlineData(59, 0)]
    [InlineData(125, 1)]
    public void Two_minutes_without_internet_are_told_when_they_are_over(int seconds, int told)
    {
        _desk.SetFront(Asha, mayNote: true);
        _desk.Networks([Cable], hasInternet: true);
        Live(10);
        _desk.Networks([Cable], hasInternet: false);
        Live(seconds);
        Assert.DoesNotContain(Kept().Network!, n => n.Kind == ConnectionKind.Drop);
        _desk.Networks([Cable], hasInternet: true);
        var drops = Kept().Network!.Where(n => n.Kind == ConnectionKind.Drop).ToList();
        Assert.Equal(told, drops.Count);
        Assert.All(drops, d => Assert.Equal((Start.AddSeconds(10), Start.AddSeconds(10 + seconds), null), (d.From, d.To, d.Name)));
    }

    [Fact]
    public void A_PC_that_slept_was_not_without_internet()
    {
        _desk.SetFront(Asha, mayNote: true);
        _desk.Networks([], hasInternet: false);
        _desk.Tick();
        _time.Advance(TimeSpan.FromHours(8));
        _desk.Tick();
        Live(20);
        _desk.Networks([Office], hasInternet: true);
        Assert.Equal(ConnectionKind.Wifi, Assert.Single(Kept().Network!).Kind);
    }

    [Fact]
    public void When_someone_else_takes_over_the_PC_the_connection_goes_on_as_theirs()
    {
        _desk.SetFront(Asha, mayNote: true);
        _desk.Networks([Office], hasInternet: true);
        Live(60);
        _desk.SetFront(null, mayNote: false);
        Assert.Null(Assert.Single(Kept().Network!).To);
        _desk.SetFront(Ravi, mayNote: true);
        Assert.Equal([(Asha.Fingerprint, false), (Ravi.Fingerprint, true)], Kept().Network!.OrderBy(n => n.From).Select(n => (n.Account, n.To is null)));
    }

    // ---- the clipboard, scans and failed sign-ins

    [Fact]
    public void A_copy_has_its_first_1000_characters_and_a_picture_only_its_name()
    {
        _desk.SetFront(Asha, mayNote: false);
        _desk.Take(Asha, new CopyNews("Total\t4,200\r\nPaid\u0000 "));
        _desk.Take(Asha, new CopyNews(new string('x', 999) + "\uD83D\uDE00" + new string('y', 5000)));
        _desk.Take(Asha, new CopyNews(IsImage: true, Text: "never this"));
        _desk.Take(Asha, new CopyNews(" \r\n "));
        _desk.Take(Ravi, new CopyNews("not in front"));
        Assert.Equal([("Total\t4,200\nPaid", null), (new string('x', 999), null), (null, true)], Kept().Clipboard!.OrderByDescending(c => c.Text?.Length == 16).ThenBy(c => c.Image).Select(c => (c.Text, c.Image)));
    }

    [Fact]
    public void A_scan_is_told_with_what_is_known_of_it()
    {
        _desk.SetFront(Asha, mayNote: true);
        _desk.Take(Asha, new ScanNews("Port-Laser-01", "Windows Scan", "Scan_BL_draft_0001.pdf"));
        _desk.Take(Asha, new ScanNews("", null, new string('f', 400)));
        _desk.SetFront(Asha, mayNote: false);
        _desk.Take(Asha, new ScanNews("Port-Laser-01"));
        Assert.Equal(2, Kept().Scans!.Count);
        Assert.Contains(Kept().Scans!, s => (s.Scanner, s.App, s.File) == ("Port-Laser-01", "Windows Scan", "Scan_BL_draft_0001.pdf"));
        Assert.Contains(Kept().Scans!, s => s is { Scanner: "Unknown scanner", App: null, File.Length: 300 });
    }

    [Fact]
    public void A_failed_sign_in_is_told_also_when_nobody_is_signed_in()
    {
        _desk.SignInFailed("ravi", isSomeoneSignedIn: false, mayNote: true);
        _desk.SetFront(Asha, mayNote: true);
        _desk.SignInFailed(null, isSomeoneSignedIn: true, mayNote: true);
        _desk.SignInFailed("ravi", isSomeoneSignedIn: true, mayNote: false);
        _desk.SetPrivate(Asha, true);
        _desk.SignInFailed("ravi", isSomeoneSignedIn: true, mayNote: true);
        Assert.Equal([(null, "ravi"), (Asha.Fingerprint, null)], Kept().SignIns!.OrderBy(s => s.Account).Select(s => (s.Account, s.Name)));
    }

    [Fact]
    public void Nobody_can_fill_the_disk_or_use_up_what_the_site_takes()
    {
        _desk.SetFront(Asha, mayNote: true);
        for (var i = 0; i < 1000; i++)
        {
            _desk.Take(Asha, new CopyNews($"copy {i}"));
        }

        Assert.Equal(300, Kept().Clipboard!.Count);
        _desk.Take(Asha, new ScanNews("Port-Laser-01"));
        Assert.Single(Kept().Scans!);
        Live(1);
        _time.Advance(TimeSpan.FromMinutes(61));
        _desk.Take(Asha, new CopyNews("an hour later"));
        Assert.Equal(301, Kept().Clipboard!.Count);
    }

    // ---- Private time

    [Fact]
    public void In_Private_time_nothing_else_is_noted_and_only_the_person_ends_it()
    {
        _desk.SetFront(Asha, mayNote: true);
        _desk.Usb(NoStick);
        _desk.Networks([Office], hasInternet: true);
        Live(60);
        Assert.True(_desk.SetPrivate(Asha, true));
        Assert.False(_desk.SetPrivate(Asha, true));
        Assert.True(_desk.IsPrivate(Asha));
        Assert.False(_desk.IsPrivate(Ravi));

        _desk.Usb(Stick);
        _desk.Networks([Cable], hasInternet: false);
        Live(300);
        _desk.Networks([Cable], hasInternet: true);
        _desk.Take(Asha, new CopyNews("private"));
        _desk.Take(Asha, new ScanNews("Port-Laser-01"));
        var kept = Kept();
        Assert.Equal((null, null, null), (kept.Usb, kept.Clipboard, kept.Scans));
        Assert.Equal((ConnectionKind.Wifi, Start.AddMinutes(1)), Assert.Single(kept.Network!) is var office ? (office.Kind, office.To!.Value) : default);
        Assert.Equal((Start.AddMinutes(1), null), Assert.Single(kept.PrivateTimes!) is var on ? (on.From, on.To) : default);

        // Locked, signed out and signed in again, a day later: it is still on.
        _desk.SetFront(null, mayNote: false);
        Live(60);
        StartAgain();
        _time.Advance(TimeSpan.FromDays(1));
        _desk.SetFront(Asha, mayNote: true);
        _desk.Usb(Stick);
        Assert.True(_desk.IsPrivate(Asha));
        Assert.Null(Kept().Usb);

        Assert.True(_desk.SetPrivate(Asha, false));
        Assert.False(_desk.IsPrivate(Asha));
        _desk.Usb(Stick);
        _desk.Networks([Cable], hasInternet: true);
        kept = Kept();
        Assert.Null(kept.Usb);
        Assert.Equal(_time.GetUtcNow(), Assert.Single(kept.PrivateTimes!).To);
        Assert.Equal(_time.GetUtcNow(), kept.Network!.Single(n => n.Kind == ConnectionKind.Cable).From);
        _desk.Usb(NoStick);
        Assert.Equal(UsbEvent.Removed, Assert.Single(Kept().Usb!).Event);
        StartAgain();
        Assert.False(_desk.IsPrivate(Asha));
    }

    /// <summary>The program looks only every few seconds, so its last look can be from before the stick came.</summary>
    [Fact]
    public void What_came_just_before_Private_time_ended_is_never_told()
    {
        _desk.SetFront(Asha, mayNote: true);
        _desk.Usb(NoStick);
        _desk.SetPrivate(Asha, true);
        _desk.Usb(NoStick);
        _desk.Networks([Office], hasInternet: true);
        _desk.SetPrivate(Asha, false);
        Assert.Null(Kept().Network);
        _desk.Usb(Stick);
        Assert.Null(Kept().Usb);
        _desk.SetFront(Ravi, mayNote: false);
        _desk.Usb(Stick);
        _desk.SetFront(Asha, mayNote: true);
        _desk.Usb(NoStick);
        Assert.Null(Kept().Usb);
    }

    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public void A_time_without_internet_begins_for_the_site_only_when_it_may_be_noted(bool isPrivate)
    {
        _desk.SetFront(Asha, mayNote: isPrivate);
        _desk.SetPrivate(Asha, isPrivate);
        _desk.Networks([], hasInternet: false);
        Live(600);
        _desk.SetPrivate(Asha, false);
        _desk.SetFront(Asha, mayNote: true);
        Live(120);
        _desk.Networks([], hasInternet: true);
        Assert.Equal((Start.AddMinutes(10), Start.AddMinutes(12)), Assert.Single(Kept().Network!) is var drop ? (drop.From, drop.To!.Value) : default);
    }

    /// <summary>Both can be written in the same second, and then nothing says which was first.</summary>
    [Fact]
    public void The_end_of_something_is_never_lost_to_its_beginning()
    {
        var begun = new PrivateSpan(Guid.NewGuid(), Start, null, Asha.Fingerprint);
        var ended = begun with { To = Start.AddSeconds(1) };
        Assert.Equal([ended], new PcLogs(PrivateTimes: [ended]).With(new PcLogs(PrivateTimes: [begun])).PrivateTimes!);
        Assert.Equal([ended], new PcLogs(PrivateTimes: [begun]).With(new PcLogs(PrivateTimes: [ended])).PrivateTimes!);
        var on = new Connection(Guid.NewGuid(), Start, null, Asha.Fingerprint, ConnectionKind.Cable);
        var off = on with { To = Start };
        Assert.Equal([off], new PcLogs(Network: [off]).With(new PcLogs(Network: [on])).Network!);
    }

    [Fact]
    public void Nobody_hears_of_a_wrong_password_while_the_person_who_left_has_Private_time_on()
    {
        _desk.SetFront(Asha, mayNote: true);
        _desk.SetPrivate(Asha, true);
        _desk.SetFront(null, mayNote: false);
        _desk.SignInFailed("asha", isSomeoneSignedIn: false, mayNote: true);
        Assert.Null(Kept().SignIns);
        _desk.SetFront(Ravi, mayNote: true);
        _desk.SignInFailed("asha", isSomeoneSignedIn: true, mayNote: true);
        Assert.Single(Kept().SignIns!);
    }

    [Fact]
    public void A_moment_is_private_from_the_click_on_and_whenever_the_person_is_not_there()
    {
        _desk.SetFront(Asha, mayNote: true);
        Assert.False(_desk.WasPrivate(Asha, Start));
        Live(60);
        _desk.SetPrivate(Asha, true);
        Assert.Equal((false, true), (_desk.WasPrivate(Asha, Start.AddSeconds(59)), _desk.WasPrivate(Asha, Start.AddSeconds(60))));
        _desk.SetFront(Ravi, mayNote: true);
        Assert.True(_desk.WasPrivate(Asha, Start));
        Assert.False(_desk.WasPrivate(Ravi, Start));
    }

    /// <summary>The site takes nothing of a PC between the beginning and the end of a Private time, whoever is there.</summary>
    [Fact]
    public void While_someone_else_works_there_the_Private_time_waits()
    {
        _desk.SetFront(Asha, mayNote: true);
        _desk.SetPrivate(Asha, true);
        Live(60);
        _desk.SetFront(Ravi, mayNote: true);
        _desk.Networks([Office], hasInternet: true);
        Live(60);
        Assert.True(_desk.IsPrivate(Asha));
        Assert.Equal(Start.AddMinutes(1), Assert.Single(Kept().PrivateTimes!).To);
        Assert.Equal(Ravi.Fingerprint, Assert.Single(Kept().Network!).Account);
        _desk.SetFront(Asha, mayNote: true);
        Assert.Equal([(Start, false), (Start.AddMinutes(2), true)], Kept().PrivateTimes!.OrderBy(p => p.From).Select(p => (p.From, p.To is null)));
        Assert.NotNull(Assert.Single(Kept().Network!).To);
    }

    [Fact]
    public void The_window_says_how_long_it_was_on_today()
    {
        _desk.SetFront(Asha, mayNote: true);
        _desk.Tick();
        Assert.Equal(TimeSpan.Zero, _desk.PrivateToday(Asha));
        _desk.SetPrivate(Asha, true);
        Live(120);
        _desk.SetPrivate(Asha, false);
        Live(60);
        _desk.SetPrivate(Asha, true);
        Live(60);

        // As on the site, each minute with some of it counts: 0 to 2, and 3 to 4.
        Assert.Equal(TimeSpan.FromMinutes(5), _desk.PrivateToday(Asha));
        _desk.SetFront(null, mayNote: false);
        Live(600);
        _desk.SetFront(Asha, mayNote: false);
        StartAgain();
        Assert.Equal(TimeSpan.FromMinutes(5), _desk.PrivateToday(Asha));
        Assert.Equal(TimeSpan.Zero, _desk.PrivateToday(Ravi));
        _desk.SetFront(Asha, mayNote: false);
        Live(1);
        Assert.Equal(TimeSpan.FromMinutes(6), _desk.PrivateToday(Asha));

        // In India the next day begins at 18:30.
        _time.SetUtcNow(new DateTimeOffset(2027, 1, 4, 18, 29, 0, TimeSpan.Zero));
        Assert.NotEqual(TimeSpan.Zero, _desk.PrivateToday(Asha));
        _time.SetUtcNow(new DateTimeOffset(2027, 1, 4, 18, 31, 0, TimeSpan.Zero));
        Assert.Equal(TimeSpan.Zero, _desk.PrivateToday(Asha));
    }

    [Fact]
    public void What_was_noted_with_a_guessed_time_is_put_right()
    {
        var clock = new ServerClock(_time);
        var recorder = new Recorder(_time, clock, _outbox);
        StartAgain(clock);
        _desk.SetFront(Asha, mayNote: true);
        _desk.Networks([Office], hasInternet: true);
        _desk.SetPrivate(Asha, true);
        Live(60);
        Assert.Empty(_outbox.Waiting());
        clock.Learn(_time.GetUtcNow().AddDays(-3));
        recorder.Tick();
        Live(60);
        _desk.SetPrivate(Asha, false);
        var span = Assert.Single(Kept().PrivateTimes!);
        Assert.Equal((Start.AddDays(-3), Start.AddDays(-3).AddMinutes(2)), (span.From, span.To!.Value));
        Assert.Equal(Start.AddDays(-3), Kept().Network!.First().From);
    }

    [Fact]
    public void A_full_disk_loses_nothing_and_never_ends_Private_time()
    {
        _desk.SetFront(Asha, mayNote: true);
        Directory.Delete(_folder, recursive: true);
        File.WriteAllText(_folder, "in the way");
        Assert.True(_desk.SetPrivate(Asha, true));
        Assert.NotNull(_desk.Problem);
        File.Delete(_folder);
        Directory.CreateDirectory(_folder);
        Live(1);
        Assert.Single(Kept().PrivateTimes!);
        StartAgain();
        Assert.True(_desk.IsPrivate(Asha));
    }
}
