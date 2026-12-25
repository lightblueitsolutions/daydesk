using System.Text.Json;
using DayDesk.Agent.Core;
using Microsoft.Extensions.Time.Testing;
using Xunit;

namespace DayDesk.Agent.Tests;

/// <summary>M2: whose account is recorded, the one-time notice, and the hardware (stories B2, B3, B5 and B11).</summary>
public sealed class MonitoredPcTests
{
    private const string Company = "Demo Exports Private Limited";
    private static readonly WindowsAccount Asha = WindowsAccount.Of(@"DEMO-PC-01\asha", "S-1-5-21-1-1-1-1001");
    private static readonly WindowsAccount Ravi = WindowsAccount.Of(@"DEMO-PC-01\ravi", "S-1-5-21-1-1-1-1002");
    private static readonly AccountRules On = new(Record: true);
    private static readonly AccountRules Off = new(Record: false);

    private static readonly NoticeOrder Shown = new(1, Company, IsOwnPc: false);

    private readonly StandInServer _server = new();
    private MemoryStore _store = new();
    private readonly FakeTimeProvider _time = new(new DateTimeOffset(2027, 1, 4, 4, 0, 0, TimeSpan.Zero));

    private AgentLoop NewAgent() =>
        new(_server, _store = _store.Reopen(), _time, new PcFacts("DEMO-PC-01", "10.0.19045", "0.2.0"), StandInServer.GoodCode);

    private async Task<AgentLoop> AgentWith(AgentSettings settings, WindowsAccount? inUse = null)
    {
        _server.Settings = settings;
        var agent = NewAgent();
        agent.AccountInUse = inUse;
        await agent.RunOnceAsync(CancellationToken.None);
        return agent;
    }

    private static AgentSettings CompanyPc(AccountRules? others = null, params NamedAccountRules[] accounts) => new(
        2, Record: true, Company, NoticeVersion: 1, WholePcSignals: true, accounts, others ?? On);

    private static AgentSettings OwnPc(params NamedAccountRules[] accounts) => new(
        2, Record: true, Company, NoticeVersion: 1, WholePcSignals: false, accounts, Off);

    /// <summary>The company's laptop, on which every account that wasn't chosen is private.</summary>
    private static AgentSettings PrivateToo(params NamedAccountRules[] accounts) => OwnPc(accounts) with { Owner = "company" };

    private static SignedIn InFront(WindowsAccount account) => new(1, account, InFront: true, IsLocked: false);

    private IEnumerable<NoticeConfirmation> NoticesSent => _server.Batches.Values.SelectMany(b => b.Notices ?? []);

    private IEnumerable<HardwareFacts> HardwareSent => _server.Batches.Values.Select(b => b.Hardware).OfType<HardwareFacts>();

    [Fact]
    public async Task What_the_site_asks_for_is_for_the_account_that_the_check_in_named()
    {
        _server.Commands = [new AgentCommand(AgentCommand.CaptureNow, Guid.NewGuid(), Screen: 1)];
        var agent = await AgentWith(CompanyPc(), Asha);
        Assert.Null(agent.Asked.Of); // The site hasn't said yet that it may be named.

        await agent.RunOnceAsync(CancellationToken.None);
        agent.AccountInUse = Ravi;
        Assert.Equal((Asha, _server.Commands[0]), (agent.Asked.Of, Assert.Single(agent.Asked.Commands)));

        _server.KeyCancelled = true;
        await agent.RunOnceAsync(CancellationToken.None);
        Assert.Empty(agent.Asked.Commands);
    }

    [Fact]
    public async Task While_someone_watches_the_pc_checks_in_every_5_seconds()
    {
        var agent = await AgentWith(CompanyPc(), Asha);
        await agent.RunOnceAsync(CancellationToken.None);
        _server.Commands = [new AgentCommand(AgentCommand.LiveStart, Guid.NewGuid(), Screen: 1, Seconds: 300)];
        Assert.Equal(TimeSpan.FromSeconds(5), await agent.RunOnceAsync(CancellationToken.None));
        _server.Commands = null;
        Assert.Equal(TimeSpan.FromMinutes(1), await agent.RunOnceAsync(CancellationToken.None));
    }

    [Fact]
    public async Task Why_a_screen_may_not_be_watched_now()
    {
        var agent = await AgentWith(CompanyPc(null, new NamedAccountRules("ravi", null, Record: false)), Asha);

        Assert.Equal(LiveRefusal.Person, agent.WhyNotShown(null));
        Assert.Equal(LiveRefusal.Person, agent.WhyNotShown(InFront(Ravi)));
        Assert.Equal(LiveRefusal.Notice, agent.WhyNotShown(InFront(Asha)));
        agent.ConfirmNotice(Asha, Shown);
        Assert.Null(agent.WhyNotShown(InFront(Asha)));
        Assert.Equal(LiveRefusal.Locked, agent.WhyNotShown(InFront(Asha) with { IsLocked = true }));
        Assert.True(agent.MayHear);
    }

    [Fact]
    public async Task An_employees_own_pc_is_never_listened_to()
    {
        var agent = await AgentWith(OwnPc(new NamedAccountRules("asha", null, Record: true)), Asha);

        Assert.False(agent.MayHear);
    }

    [Fact]
    public async Task The_way_to_be_woken_comes_with_the_check_in_and_goes_with_the_key()
    {
        _server.WakeChannel = "a-long-random-name";
        _server.WakeAddress = "wss://wake.example/realtime/v1/websocket?apikey=made-up";
        var agent = await AgentWith(CompanyPc(), Asha);
        Assert.Equal("a-long-random-name", agent.Wake!.Name);

        _server.KeyCancelled = true;
        await agent.RunOnceAsync(CancellationToken.None);
        Assert.Null(agent.Wake);
    }

    // ---- the notice (test 1 of M2, DC-3)

    [Fact]
    public async Task Nothing_is_captured_before_the_notice_is_confirmed_and_it_names_the_customer()
    {
        var agent = await AgentWith(CompanyPc());

        var orders = agent.OrdersFor(InFront(Asha))!;

        Assert.False(orders.Capture);
        Assert.Equal(new NoticeOrder(1, Company, IsOwnPc: false), orders.Notice);
    }

    [Fact]
    public async Task A_confirmed_notice_is_sent_once_and_never_shown_again()
    {
        var agent = await AgentWith(CompanyPc(), Asha);

        Assert.True(agent.ConfirmNotice(Asha, Shown));
        Assert.False(agent.ConfirmNotice(Asha, Shown));
        await agent.RunOnceAsync(CancellationToken.None);

        var sent = Assert.Single(NoticesSent);
        Assert.Equal((Asha.Fingerprint, 1, _server.ServerTime), (sent.Account, sent.Version, sent.At));
        var restarted = NewAgent();
        Assert.Equal(new HelperOrders(Capture: true, Notice: null), restarted.OrdersFor(InFront(Asha)));
        Assert.Empty(_store.WaitingNotices);
    }

    [Fact]
    public async Task Each_windows_account_reads_the_notice_for_itself()
    {
        var agent = await AgentWith(CompanyPc());
        agent.ConfirmNotice(Asha, Shown);

        Assert.NotNull(agent.OrdersFor(InFront(Ravi))!.Notice);
    }

    [Fact]
    public async Task A_notice_with_new_words_is_shown_again_before_anything_more_is_captured()
    {
        var agent = await AgentWith(CompanyPc());
        agent.ConfirmNotice(Asha, Shown);
        _server.Settings = CompanyPc() with { Version = 3, NoticeVersion = 2 };
        await agent.RunOnceAsync(CancellationToken.None);

        Assert.Equal((false, 2), (agent.OrdersFor(InFront(Asha))!.Capture, agent.OrdersFor(InFront(Asha))!.Notice!.Version));
        Assert.False(agent.ConfirmNotice(Asha, Shown)); // The window with the old words was still open.
        Assert.True(agent.ConfirmNotice(Asha, Shown with { Version = 2 }));
    }

    [Fact]
    public async Task A_notice_confirmed_without_internet_is_kept_and_sent_later()
    {
        var agent = await AgentWith(CompanyPc());
        _server.IsOnline = false;
        agent.ConfirmNotice(Asha, Shown);
        await agent.RunOnceAsync(CancellationToken.None);

        _server.IsOnline = true;
        agent = NewAgent();
        agent.AccountInUse = Asha;
        await agent.RunOnceAsync(CancellationToken.None);

        Assert.Single(NoticesSent);
    }

    [Fact]
    public async Task A_notice_waits_until_the_site_knows_its_account()
    {
        var agent = await AgentWith(CompanyPc(), Ravi);
        _server.IsOnline = false;
        agent.ConfirmNotice(Asha, Shown); // Asha confirms without internet and signs out again.
        await agent.RunOnceAsync(CancellationToken.None);

        _server.IsOnline = true;
        agent = NewAgent();
        agent.AccountInUse = Ravi;
        await agent.RunOnceAsync(CancellationToken.None);
        Assert.Empty(NoticesSent);

        agent.AccountInUse = Asha;
        await agent.RunOnceAsync(CancellationToken.None);
        Assert.Equal(Asha.Fingerprint, Assert.Single(NoticesSent).Account);
        Assert.Equal(0, agent.Refused);
    }

    [Fact]
    public async Task Settings_that_an_older_version_of_the_program_kept_are_asked_for_again()
    {
        _server.Settings = CompanyPc();
        _store.DeviceKey = StandInServer.IssuedKey;
        _store.Settings = new AgentSettings(2, Record: true); // All that the first version understood.
        _store.Save();
        var agent = NewAgent();
        await agent.RunOnceAsync(CancellationToken.None);
        await agent.RunOnceAsync(CancellationToken.None);

        Assert.Equal(Company, agent.OrdersFor(InFront(Asha))!.Notice!.Company);
        Assert.Equal([0, 2], _server.CheckIns.Select(c => c.SettingsVersion));
    }

    [Fact]
    public async Task Quiet_mode_shows_the_notice_too()
    {
        var agent = await AgentWith(CompanyPc(new AccountRules(Record: true, AccountMode.Background)));

        Assert.NotNull(agent.OrdersFor(InFront(Asha))!.Notice);
    }

    [Fact]
    public async Task A_pc_that_joins_another_company_asks_again()
    {
        var agent = await AgentWith(CompanyPc());
        agent.ConfirmNotice(Asha, Shown);
        AgentLoop.PrepareToJoinAgain(_store);
        _store.Save();
        agent = await AgentWith(CompanyPc() with { Company = "Second Test Company" });

        Assert.Equal("Second Test Company", agent.OrdersFor(InFront(Asha))!.Notice!.Company);
        Assert.Empty(NoticesSent);
    }

    [Fact]
    public async Task A_pc_that_changes_from_the_employees_own_to_the_companys_asks_again()
    {
        var agent = await AgentWith(OwnPc(new NamedAccountRules("asha", null, Record: true)));
        Assert.True(agent.ConfirmNotice(Asha, Shown with { IsOwnPc = true }));
        _server.Settings = CompanyPc() with { Version = 3 };
        await agent.RunOnceAsync(CancellationToken.None);

        Assert.Equal(new HelperOrders(Capture: false, Shown), agent.OrdersFor(InFront(Asha)));
        Assert.False(agent.ConfirmNotice(Asha, Shown with { IsOwnPc = true })); // The old words.
        Assert.True(agent.ConfirmNotice(Asha, Shown));
    }

    [Fact]
    public async Task Each_of_the_three_notices_is_read_for_itself()
    {
        var chosen = new NamedAccountRules("asha", null, Record: true);
        var ofTheCompany = Shown with { HasPrivateAccounts = true };
        var version = 2;
        foreach (var (settings, notice) in new[]
        {
            (CompanyPc(), Shown), (PrivateToo(chosen), ofTheCompany), (OwnPc(chosen), Shown with { IsOwnPc = true }),
            (PrivateToo(chosen), ofTheCompany), (CompanyPc(), Shown),
        })
        {
            var agent = await AgentWith(settings with { Version = version++ }, Asha);
            Assert.Equal(new HelperOrders(Capture: false, notice), agent.OrdersFor(InFront(Asha)));
            Assert.True(agent.ConfirmNotice(Asha, notice));
            Assert.Null(agent.OrdersFor(InFront(Asha))!.Notice);
        }
    }

    /// <summary>Confirmed with a program from before there were three. It knew two of them, and nobody is asked again.</summary>
    [Fact]
    public async Task What_was_confirmed_before_still_holds()
    {
        const string company = """{"version":1,"isOwnPc":false}""", own = """{"version":1,"isOwnPc":true}""";
        var chosen = new NamedAccountRules("asha", null, Record: true);
        foreach (var (read, settings, holds) in new[]
        {
            (company, CompanyPc(), true), (own, OwnPc(chosen), true), (company, PrivateToo(chosen), false), (own, PrivateToo(chosen), false),
        })
        {
            _store.NoticesConfirmed[Asha.Fingerprint] = JsonSerializer.Deserialize<NoticeRead>(read, Wire.Json)!;
            _store.Save();
            var agent = await AgentWith(settings);
            Assert.Equal(holds, agent.OrdersFor(InFront(Asha))!.Notice is null);
        }
    }

    [Theory]
    [InlineData(null)]
    [InlineData("")]
    public async Task Without_the_company_name_nothing_is_shown_and_nothing_captured(string? name)
    {
        var agent = await AgentWith(CompanyPc() with { Company = name });

        Assert.Null(agent.OrdersFor(InFront(Asha)));
    }

    [Fact]
    public async Task Without_a_notice_to_show_nothing_is_captured()
    {
        var agent = await AgentWith(CompanyPc() with { NoticeVersion = 0 });

        Assert.Null(agent.OrdersFor(InFront(Asha)));
    }

    [Fact]
    public void The_notice_says_what_dc_3_dc_5_and_dc_7_ask_for()
    {
        var notice = new NoticeOrder(1, Company, IsOwnPc: false);
        var own = notice with { IsOwnPc = true };

        Assert.StartsWith($"This computer belongs to {Company}", NoticeWords.Opening(notice), StringComparison.Ordinal);
        Assert.Contains("monitors", NoticeWords.Opening(notice), StringComparison.Ordinal);
        Assert.Contains("viewed live", NoticeWords.LiveView(notice), StringComparison.Ordinal);
        Assert.Contains("responsible for this data", NoticeWords.Responsible(notice), StringComparison.Ordinal);
        Assert.Contains("DayDesk Device Manager", NoticeWords.Listed, StringComparison.Ordinal);
        Assert.Contains("your own", NoticeWords.Opening(own), StringComparison.Ordinal);
        Assert.Contains("Your other accounts are not monitored", NoticeWords.Opening(own), StringComparison.Ordinal);
        var everything = string.Join(' ', [.. NoticeWords.Recorded(notice), NoticeWords.LiveView(notice)]);
        foreach (var part in new[] { "apps", "websites", "keys", "never which", "click", "Screenshots", "recording", "speakers", "microphone",
            "text on them", "copy", "print", "scan", "USB", "sign-ins", "network", "where it is",
            "too regular", "unlike your usual" })
        {
            Assert.Contains(part, everything, StringComparison.Ordinal);
        }

        // AD-13: nothing about the whole PC when it is the employee's own.
        Assert.DoesNotContain(NoticeWords.Recorded(own), line => new[] { "print", "USB", "network" }.Any(line.Contains));

        // Which accounts, in each of them.
        Assert.Contains("every Windows account", NoticeWords.Opening(notice), StringComparison.Ordinal);
        var some = notice with { HasPrivateAccounts = true };
        Assert.StartsWith($"This computer belongs to {Company}", NoticeWords.Opening(some), StringComparison.Ordinal);
        Assert.Contains("only in the Windows accounts that were chosen for work", NoticeWords.Opening(some), StringComparison.Ordinal);
        Assert.Contains("The other accounts are private", NoticeWords.Opening(some), StringComparison.Ordinal);
        Assert.All(new[] { own, some }, one => Assert.Contains("without sound", NoticeWords.LiveView(one), StringComparison.Ordinal));
        Assert.DoesNotContain("your own", NoticeWords.Opening(some), StringComparison.Ordinal);

        // The company knows what its own computer is made of. Of the rest, only what is done in the account.
        Assert.DoesNotContain(NoticeWords.Recorded(some), line => new[] { "print", "USB", "Which network", "sign-ins" }.Any(line.Contains));
        Assert.Contains(NoticeWords.Recorded(some), line => line.Contains("made of", StringComparison.Ordinal));
        Assert.Contains(NoticeWords.Recorded(some), line => line.Contains("serial numbers", StringComparison.Ordinal));
        Assert.Equal(NoticeWords.Recorded(own).Count + 2, NoticeWords.Recorded(some).Count);
    }

    // ---- whose account

    [Fact]
    public async Task An_unassigned_pc_starts_nothing_in_any_account_and_names_none()
    {
        var agent = await AgentWith(AgentSettings.RecordNothing(1), Asha);

        Assert.Null(agent.OrdersFor(InFront(Asha)));
        Assert.Null(Assert.Single(_server.CheckIns).Account);
        Assert.False(agent.ConfirmNotice(Asha, Shown));
    }

    [Fact]
    public async Task An_account_is_named_at_once_when_the_pc_is_set_up()
    {
        _server.Settings = CompanyPc();
        var agent = NewAgent();
        agent.AccountInUse = Asha;

        Assert.Equal(TimeSpan.FromSeconds(2), await agent.RunOnceAsync(CancellationToken.None));
        Assert.Equal(TimeSpan.FromMinutes(1), await agent.RunOnceAsync(CancellationToken.None));
        Assert.Equal([null, Asha], _server.CheckIns.Select(c => c.Account));
    }

    [Fact]
    public async Task On_an_employees_own_pc_the_private_account_is_never_named_and_nothing_runs_there()
    {
        var agent = await AgentWith(OwnPc(new NamedAccountRules("asha", null, Record: true)), Ravi);
        await agent.RunOnceAsync(CancellationToken.None);

        Assert.All(_server.CheckIns, c => Assert.Null(c.Account));
        Assert.Null(agent.OrdersFor(InFront(Ravi)));
        Assert.True(agent.OrdersFor(InFront(Asha))!.Notice!.IsOwnPc);
    }

    [Fact]
    public async Task On_a_companys_pc_a_private_account_is_as_private_as_on_an_own_one()
    {
        var agent = await AgentWith(PrivateToo(new NamedAccountRules("asha", null, Record: true)), Ravi);
        agent.Hardware = new HardwareFacts("Windows 11 Pro 24H2", Make: "Dell");
        await agent.RunOnceAsync(CancellationToken.None);

        Assert.All(_server.CheckIns, c => Assert.Null(c.Account));
        Assert.Null(agent.OrdersFor(InFront(Ravi)));
        Assert.Null(agent.RulesForNobody);
        Assert.Equal(LiveRefusal.Person, agent.WhyNotShown(InFront(Ravi)));

        // Nothing at all is sent meanwhile, not even that something in the computer changed.
        Assert.Empty(HardwareSent);

        // In the chosen account it is the company's computer, but not what belongs to every account of it.
        agent.AccountInUse = Asha;
        await agent.RunOnceAsync(CancellationToken.None);
        Assert.True(agent.ConfirmNotice(Asha, Shown with { HasPrivateAccounts = true }));
        await agent.RunOnceAsync(CancellationToken.None);
        Assert.Equal("Dell", Assert.Single(HardwareSent).Make);
        Assert.False(agent.MayNotePc(Asha) || agent.MayNotePrinting(Asha) || agent.MayNoteSignIns || agent.MayHear);
        Assert.True(agent.OrdersFor(InFront(Asha))!.Capture);
    }

    [Theory]
    [InlineData("asha", true)]
    [InlineData("ASHA", true)]
    [InlineData(@"DEMO-PC-01\asha", true)]
    [InlineData(@"HOME\asha", false)]
    [InlineData("ash", false)]
    public void A_work_account_that_was_typed_in_is_known_by_its_name(string typed, bool known)
    {
        Assert.Equal(known, OwnPc(new NamedAccountRules(typed, null, Record: true)).For(Asha).Record);
    }

    [Fact]
    public void A_known_account_goes_by_its_fingerprint_also_when_someone_takes_its_name()
    {
        var settings = OwnPc(new NamedAccountRules(@"DEMO-PC-01\asha", Asha.Fingerprint, Record: true));
        var renamed = Asha with { Name = @"DEMO-PC-01\asha.v" };
        var sameName = Ravi with { Name = Asha.Name };

        Assert.True(settings.For(renamed).Record);
        Assert.False(settings.For(sameName).Record);
        Assert.False(settings.MayName(sameName));
    }

    [Fact]
    public void A_named_account_goes_before_the_rule_for_all_others()
    {
        var settings = CompanyPc(On, new NamedAccountRules(Asha.Name, Asha.Fingerprint, Record: false));

        Assert.False(settings.For(Asha).Record);
        Assert.True(settings.For(Ravi).Record);
    }

    [Fact]
    public void The_security_number_stays_on_the_pc()
    {
        var account = WindowsAccount.Of(@"HOME\asha", "S-1-5-21-1004336348-1177238915-682003330-1001");

        Assert.Equal(64, account.Fingerprint.Length);
        Assert.DoesNotContain("S-1-5", account.ToString(), StringComparison.Ordinal);
        Assert.Equal(120, WindowsAccount.Of(new string('a', 300), "S-1").Name.Length);
    }

    [Theory]
    [InlineData(false, false)]
    [InlineData(true, true)]
    public async Task Only_the_account_in_front_and_unlocked_is_captured(bool inFront, bool locked)
    {
        var agent = await AgentWith(CompanyPc());
        agent.ConfirmNotice(Asha, Shown);

        Assert.False(agent.OrdersFor(new SignedIn(1, Asha, inFront, locked))!.Capture);
    }

    [Fact]
    public async Task A_cancelled_key_stops_the_helper()
    {
        var agent = await AgentWith(CompanyPc());
        _server.KeyCancelled = true;
        await agent.RunOnceAsync(CancellationToken.None);

        Assert.Null(agent.OrdersFor(InFront(Asha)));
    }

    // ---- hardware

    private static readonly HardwareFacts Tower = new(
        "Windows 11 Pro 23H2", "Dell", "OptiPlex 7010", "Intel Core i5-13500", 16384, [new Disk(512, "SSD")], "Intel UHD 770",
        [new Display(24, 1920, 1080)]);

    [Fact]
    public async Task Hardware_goes_once_after_each_start_and_when_it_changes()
    {
        var agent = await AgentWith(CompanyPc());
        agent.Hardware = Tower;
        await agent.RunOnceAsync(CancellationToken.None);
        await agent.RunOnceAsync(CancellationToken.None);
        Assert.Equal(Tower, Assert.Single(HardwareSent));

        agent.Hardware = Tower with { MemoryMb = 32768 };
        await agent.RunOnceAsync(CancellationToken.None);
        Assert.Equal(2, HardwareSent.Count());

        var restarted = NewAgent();
        restarted.Hardware = Tower;
        await restarted.RunOnceAsync(CancellationToken.None);
        Assert.Equal(3, HardwareSent.Count());
    }

    [Fact]
    public async Task An_employees_own_pc_tells_its_windows_version_only()
    {
        var agent = await AgentWith(OwnPc());
        agent.Hardware = Tower;
        await agent.RunOnceAsync(CancellationToken.None);

        Assert.Equal(new HardwareFacts(Tower.Windows), Assert.Single(HardwareSent));
    }

    [Fact]
    public async Task A_pc_that_is_not_set_up_keeps_its_hardware_to_itself()
    {
        var agent = await AgentWith(AgentSettings.RecordNothing(1));
        agent.Hardware = Tower;
        await agent.RunOnceAsync(CancellationToken.None);

        Assert.Empty(_server.Batches);
    }

    [Fact]
    public async Task One_notice_that_the_server_refuses_blocks_nothing_else()
    {
        var agent = await AgentWith(CompanyPc(), Asha);
        await agent.RunOnceAsync(CancellationToken.None);
        agent.AccountInUse = Ravi;
        agent.Hardware = Tower;
        agent.ConfirmNotice(Asha, Shown);
        agent.ConfirmNotice(Ravi, Shown);
        agent.HelperEnded();
        _server.BadPart = _store.WaitingNotices[0].Id;
        await agent.RunOnceAsync(CancellationToken.None);

        Assert.Equal(Ravi.Fingerprint, Assert.Single(NoticesSent).Account);
        Assert.Single(HardwareSent);
        Assert.Single(_server.Batches.Values.SelectMany(b => b.Events));
        Assert.Equal(1, agent.Refused);
        Assert.Empty(_store.WaitingNotices);
    }

    [Fact]
    public async Task What_an_antivirus_or_a_firewall_held_back_is_told_as_blocked()
    {
        var agent = await AgentWith(CompanyPc());
        agent.HelperEnded(TamperHow.Blocked);
        await agent.RunOnceAsync(CancellationToken.None);
        Assert.Equal(TamperHow.Blocked, Assert.Single(_server.Batches.Values.SelectMany(b => b.Events)).How);

        // A firewall on this PC. It is told once for each time, when the site is there again.
        for (var i = 0; i < 2; i++)
        {
            _server.IsHeldBack = true;
            await agent.RunOnceAsync(CancellationToken.None);
            _time.Advance(TimeSpan.FromMinutes(6));
            await agent.RunOnceAsync(CancellationToken.None);
            await agent.RunOnceAsync(CancellationToken.None);
            Assert.False(agent.IsOnline);
            _server.IsHeldBack = false;
            _time.Advance(TimeSpan.FromMinutes(1));
            await agent.RunOnceAsync(CancellationToken.None);
        }

        Assert.Equal(3, _server.Batches.Values.SelectMany(b => b.Events).Count(e => e is { Kind: AgentEventKind.Tamper, How: TamperHow.Blocked }));

        // Nor is a moment without a way out, as while Windows starts.
        _server.IsHeldBack = true;
        await agent.RunOnceAsync(CancellationToken.None);
        _time.Advance(TimeSpan.FromMinutes(1));
        await agent.RunOnceAsync(CancellationToken.None);
        Assert.Empty(_store.WaitingEvents);
        _server.IsHeldBack = false;

        // An internet that is only away is nobody's doing.
        _server.IsOnline = false;
        await agent.RunOnceAsync(CancellationToken.None);
        Assert.Empty(_store.WaitingEvents);
    }

    [Fact]
    public async Task Ending_the_helper_is_reported_like_ending_the_program()
    {
        var agent = await AgentWith(CompanyPc());
        agent.HelperEnded();
        await NewAgent().RunOnceAsync(CancellationToken.None);

        Assert.Equal(AgentEventKind.Tamper, Assert.Single(_server.Batches.Values.SelectMany(b => b.Events)).Kind);
    }

    [Fact]
    public async Task Ending_the_helper_again_and_again_is_one_event_in_ten_minutes()
    {
        var agent = await AgentWith(CompanyPc());
        for (var i = 0; i < 25; i++)
        {
            agent.HelperEnded();
            _time.Advance(TimeSpan.FromMinutes(1));
        }

        Assert.Equal(3, _store.WaitingEvents.Count);
    }
}
