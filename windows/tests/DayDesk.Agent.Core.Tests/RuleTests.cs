using System.Text.Json;
using System.Text.Json.Nodes;
using DayDesk.Agent.Core;
using Microsoft.Extensions.Time.Testing;
using Xunit;

namespace DayDesk.Agent.Tests;

/// <summary>M17 and M18: when a rule fires on this PC, what is blocked, and what the site hears of it.</summary>
public sealed class RuleTests : IDisposable
{
    private static readonly WindowsAccount Asha = WindowsAccount.Of(@"DEMO-PC-01\asha", "S-1-5-21-1-1-1-1001");
    private static readonly WindowsAccount Ravi = WindowsAccount.Of(@"DEMO-PC-01\ravi", "S-1-5-21-1-1-1-1002");

    /// <summary>A Monday, 10:30 in India.</summary>
    private static readonly DateTimeOffset Start = new(2027, 1, 4, 5, 0, 0, TimeSpan.Zero);
    private static readonly TimeZoneInfo India = TimeZoneInfo.CreateCustomTimeZone("IST", TimeSpan.FromHours(5.5), "IST", "IST");
    private static readonly RuleHours Shift = new([1, 2, 3, 4, 5, 6], "09:30", "18:30");
    private static readonly RuleHours Night = new([1], "22:00", "06:00");
    private static readonly FrontWindow Shop = new("Google Chrome", "Shoes", "https://www.shop.example/shoes?size=9");
    private static readonly FrontWindow Excel = new("Microsoft Excel", "Price list.xlsx");

    private readonly string _folder = Directory.CreateTempSubdirectory("daydesk-rules-").FullName;
    private readonly byte[] _key = Outbox.NewKey();
    private readonly FakeTimeProvider _time = new(Start);
    private readonly ServerClock _clock;
    private readonly Outbox _outbox;
    private readonly List<RuleCapture> _captured = [];
    private RuleDesk _desk;
    private PcRule[] _rules = [];

    public RuleTests()
    {
        _clock = new ServerClock(_time);
        _clock.Learn(Start);
        _outbox = new Outbox(_folder, _key);
        _desk = NewDesk();
    }

    public void Dispose() => Directory.Delete(_folder, recursive: true);

    private RuleDesk NewDesk() => new(_time, _clock, _outbox, zone => zone == "Asia/Kolkata" ? India : null) { Capture = _captured.Add };

    private static PcRule Rule(string type, RuleDo? what = null) => new(Guid.NewGuid(), type, Do: what ?? new RuleDo(), Zone: "Asia/Kolkata");

    private static PcRule Site(int minutes, RuleDo? what = null) => Rule("web", what) with { Minutes = minutes, Sites = ["shop.example"] };

    private void Front(params PcRule[] rules) => Front(Asha, rules);

    private void Front(WindowsAccount who, PcRule[] rules, bool isPrivate = false, AccountMode mode = AccountMode.Interactive, bool isLocked = false)
    {
        _rules = rules;
        _desk.SetFront(new SignedIn(1, who, InFront: true, isLocked), new AccountRules(true, mode) { Rules = rules }, isPrivate);
    }

    private void See(FrontWindow? window, int seconds = 1, int keys = 0)
    {
        for (var i = 0; i < seconds; i++)
        {
            _time.Advance(TimeSpan.FromSeconds(1));
            _desk.Seen(Asha, new Sample(keys, 0, false, window));
            _desk.Tick();
        }
    }

    /// <summary>The program lives on, and nobody is seen: a locked screen.</summary>
    private void Lock(int seconds)
    {
        for (var i = 0; i < seconds; i++)
        {
            _time.Advance(TimeSpan.FromSeconds(1));
            _desk.Tick();
        }
    }

    private List<BlockOrder> Closed => [.. (_desk.OrdersFor(Asha)?.Blocks ?? []).Where(b => !b.IsOpenYet)];

    private List<RuleFire> Fired => [.. _outbox.Waiting().SelectMany(n => _outbox.Read(n)!.Said!.Fires ?? [])];

    // ---- the messages

    [Fact]
    public void The_rules_are_read_as_the_site_writes_them()
    {
        var all = JsonNode.Parse(File.ReadAllText(Path.Combine(AppContext.BaseDirectory, "captured-data.json")))!["rules"]!;
        var rules = JsonSerializer.Deserialize<AccountRules>(new JsonObject { ["record"] = true, ["rules"] = all["inTheSettings"]!.DeepClone() }, Wire.Json)!.Rules!;
        Assert.Equal(["web", "web", "word", "idle", "hours", "usb", "signin", "clip"], rules.Select(r => r.Type));
        Assert.Equal((2, "shop.example", true), (rules[0].Minutes, rules[0].Sites!.Single(), rules[0].NoTimer));
        Assert.Equal(new RuleDo(Screenshot: true, Record: 2, Warn: true, Block: true), rules[0].Do);
        Assert.Equal(("09:30", "18:30", 6), (rules[0].During!.Single().From, rules[0].During!.Single().To, rules[0].During!.Single().Days.Count));
        Assert.Equal(("Solitaire", true), (rules[1].App, rules[1].Do.Lock));
        Assert.Equal(("price list", "Excel", "portal.example", 5), (rules[2].Words, rules[2].In![0].App, rules[2].In![1].Sites!.Single(), rules[2].Do.Screenshots));
        Assert.Equal([6, 7], rules[3].Days!);
        Assert.Equal(("22:00", "06:00"), (rules[4].From, rules[4].To));
        Assert.Equal((2, new DateTimeOffset(2026, 12, 31, 18, 30, 0, TimeSpan.Zero)), (rules[5].Kinds!.Count, rules[5].Until));
        Assert.Equal((3, 10), (rules[6].Tries, rules[6].Minutes));
        Assert.Equal("Excel", rules[7].WhenApp!.App);
        var command = all["command"].Deserialize<AgentCommand>(Wire.Json)!;
        Assert.Equal((AgentCommand.Rule, "late", new RuleDo(Screenshot: true)), (command.Name, command.Type, command.Do));
    }

    // ---- a site or an app for so many minutes

    [Fact]
    public void A_site_fires_after_its_minutes_in_a_row_and_again_only_after_it_was_over()
    {
        var rule = Site(2, new RuleDo(Screenshot: true, Record: 2));
        Front(rule);
        See(Shop, 100);
        See(Excel, 25);
        Assert.Empty(Fired);
        See(Shop, 10);
        var fire = Assert.Single(Fired);
        Assert.Equal((rule.Id, Asha.Fingerprint, "shop.example", null), (fire.Rule, fire.Account, fire.What, fire.Block));
        Assert.InRange(fire.At, Start.AddSeconds(120), Start.AddSeconds(130));
        var capture = Assert.Single(_captured);
        Assert.Equal((Asha, fire.Id, rule.Do), (capture.Account, capture.Fire, capture.Do));
        Assert.True(_outbox.Has(capture.After!));

        See(Shop, 600);
        Assert.Single(Fired);
        See(Excel, 31);
        See(Shop, 115);
        Assert.Single(Fired);
        See(Shop, 10);
        Assert.Equal(2, Fired.Count);
    }

    [Fact]
    public void A_shorter_visit_never_adds_up_and_a_sleep_is_no_visit()
    {
        Front(Site(2));
        See(Shop, 100);
        See(null, 31);
        See(Shop, 100);
        _time.Advance(TimeSpan.FromHours(8));
        See(Shop, 60);
        Assert.Empty(Fired);
    }

    [Theory]
    [InlineData("https://shop.example", true)]
    [InlineData("shop.example/cart", true)]
    [InlineData("HTTP://WWW.Shop.Example:8080/", true)]
    [InlineData("https://user:pw@shop.example/", true)]
    [InlineData("https://shop.example./cart", true)]
    [InlineData("www.shop.example.", true)]
    [InlineData("https://notshop.example/", false)]
    [InlineData("https://shop.example.evil.test/", false)]
    [InlineData("https://other.example/?q=shop.example", false)]
    [InlineData("shop.example is nice", false)]
    [InlineData(null, false)]
    public void A_site_counts_with_everything_under_it_and_nothing_else(string? address, bool isIt)
    {
        var rule = Site(0);
        Front(rule);
        See(new FrontWindow("Google Chrome", null, address));
        Assert.Equal(isIt ? 1 : 0, Fired.Count);
    }

    [Fact]
    public void An_app_is_meant_when_its_name_has_the_words_in_it()
    {
        Front(Rule("web") with { Minutes = 0, App = "excel" });
        See(Shop, 5);
        Assert.Empty(Fired);
        See(Excel, 5);
        Assert.Equal("Microsoft Excel", Assert.Single(Fired).What);
    }

    // ---- when a rule counts

    [Theory]
    [InlineData("10:30", 1, true, false)]
    [InlineData("09:29", 1, false, true)]
    [InlineData("18:30", 1, false, true)]
    [InlineData("10:30", 7, false, true)]
    public void Working_hours_are_read_in_the_zone_of_the_rule(string clock, int day, bool during, bool outside)
    {
        MoveTo(day, clock);
        Front(Site(0) with { During = [Shift] }, Site(0) with { Outside = [Shift] }, Site(0) with { Days = [1] });
        See(Shop);
        Assert.Equal((during, outside, day == 1), (HasFired(0), HasFired(1), HasFired(2)));
    }

    [Theory]
    [InlineData(1, "22:00", true)]
    [InlineData(2, "05:59", true)]
    [InlineData(2, "06:00", false)]
    [InlineData(1, "05:00", false)]
    [InlineData(2, "23:00", false)]
    public void Hours_that_end_on_the_next_day_belong_to_the_day_on_which_they_begin(int day, string clock, bool holds)
    {
        MoveTo(day, clock);
        Front(Site(0) with { During = [Night] });
        See(Shop);
        Assert.Equal(holds, Fired.Count == 1);
    }

    [Fact]
    public void A_rule_that_is_over_or_whose_app_is_not_in_front_never_fires()
    {
        Front(Site(0) with { Until = Start }, Rule("hours") with { From = "09:00", To = "18:00", WhenApp = new RuleTarget(App: "Excel") });
        See(Shop, 3, keys: 1);
        Assert.Empty(Fired);
        See(Excel, 3, keys: 1);
        Assert.Single(Fired);
    }

    [Theory]
    [InlineData(null, 0)]
    [InlineData(true, 0)]
    [InlineData(false, 1)]
    public void Without_a_task_timer_means_that_the_site_said_so(bool? runs, int fires)
    {
        Front(Site(0) with { NoTimer = true });
        _desk.Follow(new Asked([], Asha, _time.GetTimestamp(), runs));
        See(Shop);
        Assert.Equal(fires, Fired.Count);
    }

    [Fact]
    public void Nothing_fires_in_Private_time_and_its_minutes_dont_count()
    {
        var rules = new[] { Site(2), Rule("idle") with { Minutes = 5 }, Rule("usb") with { Kinds = [UsbKind.Storage] }, Rule("clip") with { Words = "price" } };
        Front(rules);
        See(Shop, 100);
        Front(Asha, rules, isPrivate: true);
        See(Shop, 600);
        _desk.Used(Asha, UsbKind.Storage, "SanDisk Ultra 64 GB");
        _desk.Copied(Asha, "price list");
        Front(rules);
        See(Shop, 100);
        Assert.Empty(Fired);
    }

    [Fact]
    public void What_another_account_does_is_never_someone_elses()
    {
        Front(Site(0));
        _desk.Seen(Ravi, new Sample(0, 0, false, Shop));
        _desk.Copied(Ravi, "price");
        See(Shop, 1);
        Front(Ravi, []);
        See(Shop, 5);
        Assert.Equal(Asha.Fingerprint, Assert.Single(Fired).Account);
        Assert.Null(_desk.OrdersFor(Asha));
    }

    // ---- the other kinds

    [Fact]
    public void A_pause_fires_once_also_when_the_screen_locks_in_it()
    {
        var rule = Rule("idle") with { Minutes = 5 };
        Front(rule);
        See(Excel, 1, keys: 3);
        See(Excel, 200);
        Front(Asha, [rule], isLocked: true);
        for (var i = 0; i < 200; i++)
        {
            _time.Advance(TimeSpan.FromSeconds(1));
            _desk.Tick();
        }

        Assert.Single(Fired);
        Front(rule);
        See(Excel, 600);
        Assert.Single(Fired);
        See(Excel, 1, keys: 1);
        See(Excel, 301);
        Assert.Equal(2, Fired.Count);
    }

    [Fact]
    public void Input_in_the_forbidden_hours_fires_once_in_each_of_them()
    {
        MoveTo(1, "21:59");
        var rule = Rule("hours") with { From = "22:00", To = "06:00" };
        Front(rule);
        See(Excel, 10, keys: 1);
        Assert.Empty(Fired);
        See(Excel, 60);
        Assert.Empty(Fired);
        See(Excel, 10, keys: 1);
        _time.Advance(TimeSpan.FromHours(3));
        See(Excel, 10, keys: 1);
        Assert.Single(Fired);

        // Someone else, a Private time and a restart in between don't make it another night.
        Front(Ravi, []);
        Front(Asha, [rule], isPrivate: true);
        _desk = NewDesk();
        Front(rule);
        See(Excel, 10, keys: 1);
        Assert.Single(Fired);
        _time.Advance(TimeSpan.FromHours(21.5));
        See(Excel, 10, keys: 1);
        Assert.Equal(2, Fired.Count);
    }

    [Fact]
    public void Storage_printing_and_scanning_fire_each_time_for_their_own_kind()
    {
        Front(Rule("usb") with { Kinds = [UsbKind.Storage, UsbKind.Printing] });
        See(Excel);
        _desk.Used(Asha, UsbKind.Storage, "SanDisk Ultra 64 GB");
        _desk.Used(Asha, UsbKind.Scanning, "Canon LiDE 300");
        _desk.Used(Asha, UsbKind.Printing, "Port-Laser-01");
        Assert.Equal(["Port-Laser-01", "SanDisk Ultra 64 GB"], Fired.Select(f => f.What).Order());
    }

    [Fact]
    public void Failed_sign_ins_fire_when_so_many_come_together_also_with_nobody_there()
    {
        var rules = new AccountRules(true) { Rules = [Rule("signin") with { Tries = 3, Minutes = 10 }] };
        _desk.SetFront(null, rules, isPrivate: false);
        _desk.SignInFailed();
        _time.Advance(TimeSpan.FromMinutes(6));
        _desk.SignInFailed();
        _time.Advance(TimeSpan.FromMinutes(6));
        _desk.SignInFailed();
        Assert.Empty(Fired);
        _desk.SignInFailed();
        Assert.Null(Assert.Single(Fired).Account);
        _desk.SignInFailed();
        _desk.SignInFailed();
        Assert.Single(Fired);
        Assert.Empty(_captured);
        _desk.SignInFailed();
        Assert.Equal(2, Fired.Count);
    }

    [Fact]
    public void Only_a_rule_that_makes_a_clip_of_words_holds_the_half_minute_before_them()
    {
        var (clip, picture) = (Rule("word") with { Words = "one", Do = new RuleDo(Record: 2) }, Rule("word") with { Words = "two", Do = new RuleDo(Screenshot: true) });
        var other = Rule("clip") with { Words = "three", Do = new RuleDo(Record: 2) };
        Front(clip, picture, other);
        See(Excel);
        Assert.Equal([true, false], _desk.OrdersFor(Asha)!.Words!.Select(w => w.HoldsPictures));
        _desk.Take(Asha, new WordNews(clip.Id, IsThere: true));
        _desk.Copied(Asha, "three");
        Assert.Equal([30, 0], _captured.Select(c => c.Before));
    }

    [Fact]
    public void Words_that_are_copied_or_seen_fire_and_are_never_sent()
    {
        var seen = Rule("word") with { Words = "Price List", In = [new RuleTarget(App: "Excel")] };
        Front(Rule("clip") with { Words = "price list" }, seen);
        See(Shop);
        Assert.Null(_desk.OrdersFor(Asha)?.Words);
        _desk.Copied(Asha, "the new PRICE LIST of today");
        _desk.Copied(Asha, "price  list");
        Assert.Null(Assert.Single(Fired).What);
        See(Excel);
        Assert.Equal((seen.Id, "Price List"), Assert.Single(_desk.OrdersFor(Asha)!.Words!) is var order ? (order.Rule, order.Words) : default);
        _desk.Take(Asha, new WordNews(seen.Id, IsThere: true));
        _desk.Take(Asha, new WordNews(seen.Id, IsThere: true));
        _desk.Take(Asha, new WordNews(seen.Id, IsThere: false));
        See(Excel, 10);
        _desk.Take(Asha, new WordNews(seen.Id, IsThere: true));
        Assert.Equal(2, Fired.Count);
        _desk.Take(Asha, new WordNews(seen.Id, IsThere: false));
        See(Excel, 61);
        _desk.Take(Asha, new WordNews(seen.Id, IsThere: true));
        Assert.Equal(3, Fired.Count);
        Assert.All(Fired, f => Assert.Null(f.What));
        _desk.Take(Asha, new WordNews(Guid.NewGuid(), IsThere: true));
        Assert.Equal(3, Fired.Count);
    }

    // ---- what the PC does

    [Fact]
    public void A_warning_and_a_lock_are_ordered_once_for_each_time_and_the_answer_goes_to_the_site()
    {
        Front(Site(0, new RuleDo(Warn: true, Lock: true)));
        _desk.Tick();
        _desk.Seen(Asha, new Sample(0, 0, false, Shop));
        Assert.True(_desk.Tick());
        Assert.False(_desk.Tick());
        var fire = Assert.Single(Fired).Id;
        Assert.Equal((new WarnOrder(fire, "shop.example"), fire), (_desk.OrdersFor(Asha)!.Warn, _desk.OrdersFor(Asha)!.Lock));
        _desk.Answer(Asha, new WarnAnswer(Guid.NewGuid(), "not shown"));
        _desk.Answer(Asha, new WarnAnswer(fire, " Boxes for\u0000 the samples "));
        _desk.Answer(Asha, new WarnAnswer(fire, "twice"));
        var answer = Assert.Single(_outbox.Waiting().SelectMany(n => _outbox.Read(n)!.Said!.Answers ?? []));
        Assert.Equal((Asha.Fingerprint, fire, "Boxes for the samples"), (answer.Account, answer.Fire, answer.Note));

        // A helper that starts anew much later must not show it, or lock Windows, once more.
        See(Shop, 31);
        Assert.Null(_desk.OrdersFor(Asha));
    }

    [Fact]
    public void In_Background_mode_nothing_is_ever_shown()
    {
        Front(Asha, [Site(0, new RuleDo(Warn: true, Block: true))], mode: AccountMode.Background);
        See(Excel);
        Assert.False(Assert.Single(_desk.OrdersFor(Asha)!.Blocks!).IsShown);
        _desk.Take(Asha, new BlockNews(_desk.OrdersFor(Asha)!.Blocks![0].Rule, "shop.example", BlockResult.Done));
        Assert.Single(Fired);
        Assert.Null(_desk.OrdersFor(Asha)!.Warn);
    }

    [Fact]
    public void What_the_site_judged_is_done_once_and_in_Private_time_only_shown()
    {
        Front();
        var late = new AgentCommand(AgentCommand.Rule, Guid.NewGuid(), Type: "late", Do: new RuleDo(Screenshot: true, Warn: true));
        _desk.Follow(new Asked([late], Ravi, _time.GetTimestamp()));
        _desk.Tick();
        Assert.Empty(_captured);
        _desk.Follow(new Asked([late], Asha, _time.GetTimestamp()));
        _desk.Tick();
        _desk.Tick();
        var capture = Assert.Single(_captured);
        Assert.Equal((late.Id, null), (capture.Fire, capture.After));
        Assert.Equal(new WarnOrder(late.Id, null), _desk.OrdersFor(Asha)!.Warn);
        Assert.Empty(Fired);

        Front(Asha, [], isPrivate: true);
        var second = late with { Id = Guid.NewGuid(), Do = new RuleDo(Screenshots: 3, Lock: true) };
        _desk.Follow(new Asked([late, second], Asha, _time.GetTimestamp()));
        _desk.Tick();
        Assert.Single(_captured);
        Assert.Equal(second.Id, _desk.OrdersFor(Asha)!.Lock);
    }

    // ---- blocking (M18)

    [Fact]
    public void A_site_that_never_opens_is_blocked_from_the_start_and_each_try_is_told_once_a_minute()
    {
        var rule = Site(0, new RuleDo(Screenshot: true, Block: true));
        Front(rule);
        _desk.Tick();
        var block = Assert.Single(_desk.OrdersFor(Asha)!.Blocks!);
        Assert.Equal((rule.Id, "shop.example", null, true), (block.Rule, block.Target.Sites!.Single(), block.WhenApp, block.IsShown));
        See(Shop, 5);
        Assert.Empty(Fired);
        _desk.Take(Asha, new BlockNews(rule.Id, "shop.example", BlockResult.Done));
        _desk.Take(Asha, new BlockNews(rule.Id, "shop.example", BlockResult.Done));
        Assert.Equal(("shop.example", BlockResult.Done), Assert.Single(Fired) is var fire ? (fire.What, fire.Block) : default);
        Assert.Single(_captured);
        _time.Advance(TimeSpan.FromSeconds(61));
        _desk.Take(Asha, new BlockNews(rule.Id, "shop.example", BlockResult.Failed));
        Assert.Equal([BlockResult.Done, BlockResult.Failed], Fired.Select(f => f.Block!.Value));

        // Closed, and open after all: that is news, and it doesn't wait for a minute. Once.
        _time.Advance(TimeSpan.FromSeconds(61));
        foreach (var how in new[] { BlockResult.Done, BlockResult.Failed, BlockResult.Failed, BlockResult.Done, BlockResult.Failed })
        {
            _desk.Take(Asha, new BlockNews(rule.Id, "shop.example", how));
        }

        Assert.Equal([BlockResult.Done, BlockResult.Failed], Fired.Skip(2).Select(f => f.Block!.Value).Order());
        _desk.Take(Asha, new BlockNews(Guid.NewGuid(), "shop.example", BlockResult.Done));
        _desk.Take(Ravi, new BlockNews(rule.Id, "shop.example", BlockResult.Done));
        Assert.Equal(4, Fired.Count);
    }

    [Fact]
    public void After_its_minutes_a_site_stays_closed_until_midnight_also_over_a_restart()
    {
        var rule = Site(2, new RuleDo(Block: true, Warn: true));
        Front(rule);
        See(Shop, 60);
        Assert.Empty(Closed);
        See(Shop, 65);
        Assert.Single(Closed);
        Assert.Empty(Fired);
        _desk.Take(Asha, new BlockNews(rule.Id, "shop.example", BlockResult.Done));
        var first = Assert.Single(Fired);
        Assert.Equal(BlockResult.Done, first.Block);
        Assert.InRange(first.At, Start.AddSeconds(120), Start.AddSeconds(122));

        _desk = NewDesk();
        Front(rule);
        _desk.Tick();
        Assert.Single(Closed);
        _desk.Take(Asha, new BlockNews(rule.Id, "shop.example", BlockResult.Done));
        Assert.Equal([BlockResult.Done, BlockResult.Again], Fired.Select(f => f.Block!.Value));

        // 23:59:59 in India, and then the next day.
        _time.SetUtcNow(Start.Date.AddHours(18.5).AddSeconds(-1));
        _desk.Tick();
        Assert.Single(Closed);
        _time.Advance(TimeSpan.FromSeconds(1));
        Assert.True(_desk.Tick());
        Assert.Empty(Closed);
        See(Shop, 60);
        Assert.Empty(Closed);
    }

    [Fact]
    public void A_block_ends_as_soon_as_its_rule_no_longer_counts()
    {
        MoveTo(1, "18:29");
        var rule = Site(0, new RuleDo(Block: true)) with { During = [Shift] };
        Front(rule);
        _desk.Tick();
        Assert.Single(_desk.OrdersFor(Asha)!.Blocks!);
        _time.Advance(TimeSpan.FromMinutes(1));
        _desk.Tick();
        Assert.Null(_desk.OrdersFor(Asha)?.Blocks);
        Front(Site(0, new RuleDo(Block: true)));
        _desk.Tick();
        Assert.Single(_desk.OrdersFor(Asha)!.Blocks!);
        Front();
        Assert.Null(_desk.OrdersFor(Asha)?.Blocks);
    }

    [Fact]
    public void In_Private_time_a_block_stays_and_nobody_hears_of_a_try()
    {
        var rule = Site(0, new RuleDo(Block: true));
        Front(Asha, [rule], isPrivate: true);
        _desk.Tick();
        Assert.Single(_desk.OrdersFor(Asha)!.Blocks!);
        _desk.Take(Asha, new BlockNews(rule.Id, "shop.example", BlockResult.Done));
        Front(rule);
        See(Excel, 100);
        Assert.Empty(Fired);
    }

    [Fact]
    public void When_the_helper_never_says_how_it_went_it_could_not_be_blocked()
    {
        var rule = Site(1, new RuleDo(Block: true));
        Front(rule);
        See(Shop, 60 + 75);
        var fire = Assert.Single(Fired);
        Assert.Equal((BlockResult.Failed, "shop.example"), (fire.Block, fire.What));
    }

    [Theory]
    [InlineData("another app")]
    [InlineData("a locked screen")]
    public void Who_went_elsewhere_before_the_helper_acted_did_not_get_past_the_block(string where)
    {
        Front(Site(1, new RuleDo(Block: true)));
        See(Shop, 62);
        if (where == "another app")
        {
            See(Excel, 75);
        }
        else
        {
            Lock(75);
        }

        Assert.Equal(BlockResult.Done, Assert.Single(Fired).Block);
    }

    [Fact]
    public void What_fired_just_before_Private_time_is_still_told()
    {
        var rule = Site(1, new RuleDo(Block: true, Screenshot: true));
        Front(rule);
        See(Shop, 62);
        Assert.True(_desk.IsPending(_captured[0].After!));
        var before = _time.GetUtcNow();
        Front(Asha, [rule], isPrivate: true);
        var fire = Assert.Single(Fired);
        Assert.Equal((_captured[0].Fire, BlockResult.Done), (fire.Id, fire.Block));
        Assert.True(fire.At <= before);
        Assert.False(_desk.IsPending(_captured[0].After!));
        Assert.Single(Closed);
    }

    [Fact]
    public void A_block_goes_by_what_the_rule_says_now()
    {
        var rule = Site(1, new RuleDo(Block: true));
        Front(rule);
        See(Shop, 62);
        Assert.Single(Closed);
        Front(rule with { Do = new RuleDo(Block: true, Warn: true) });
        Assert.Single(Closed);
        Front(rule with { Minutes = 60 });
        Assert.Empty(Closed);
        Front(rule with { Sites = ["other.example"] });
        Assert.Empty(Closed);
        Front(rule);
        Assert.Single(Closed);
    }

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public void A_wrong_clock_of_the_PC_keeps_no_site_closed_on_the_next_day(bool startsAgain)
    {
        // The PC's clock is a day ahead, and nobody has told the program yet.
        var clock = new ServerClock(_time);
        var desk = _desk = new RuleDesk(_time, clock, _outbox, _ => India);
        var rule = Site(1, new RuleDo(Block: true));
        Front(rule);
        See(Shop, 62);
        Assert.Single(Closed);
        clock.Learn(_time.GetUtcNow().AddDays(-1));
        if (startsAgain)
        {
            _desk = new RuleDesk(_time, clock, _outbox, _ => India);
            Front(rule);
        }

        Lock(1);
        Assert.Equal(startsAgain ? 0 : 1, Closed.Count);
        _time.Advance(TimeSpan.FromHours(15));
        Lock(1);
        Assert.Empty(Closed);
    }

    [Fact]
    public void Who_comes_back_to_a_locked_screen_isnt_locked_out_again()
    {
        var (site, word) = (Site(0, new RuleDo(Lock: true)), Rule("word", new RuleDo(Lock: true)) with { Words = "price" });
        Front(site, word);
        See(Shop);
        _desk.Take(Asha, new WordNews(word.Id, IsThere: true));
        Assert.Equal(2, Fired.Count);
        for (var i = 0; i < 3; i++)
        {
            Lock(600);
            See(Shop, 3);
            _desk.Take(Asha, new WordNews(word.Id, IsThere: true));
        }

        Assert.Equal(2, Fired.Count);
        See(Excel, 65);
        See(Shop);
        _desk.Take(Asha, new WordNews(word.Id, IsThere: true));
        Assert.Equal(4, Fired.Count);
    }

    [Fact]
    public void A_locked_screen_is_no_visit()
    {
        Front(Site(10));
        See(Shop, 300);
        Lock(3600);
        See(Shop, 300);
        Assert.Empty(Fired);
        See(Shop, 310);
        Assert.Single(Fired);
    }

    [Fact]
    public void What_waits_on_a_PC_without_internet_goes_after_a_week()
    {
        Front(Rule("clip") with { Words = "a" });
        _desk.Copied(Asha, "a");
        _time.Advance(TimeSpan.FromDays(6));
        Lock(1);
        Assert.Single(Fired);
        _time.Advance(TimeSpan.FromDays(1.1));
        Lock(1);
        Assert.Empty(Fired);
    }

    [Fact]
    public void What_was_plugged_in_with_nobody_there_fires_for_who_comes()
    {
        var logs = new LogDesk(_time, _clock, _outbox) { Used = _desk.Used };
        logs.SetFront(Asha, mayNote: true);
        logs.Usb(new Dictionary<string, string>());
        logs.SetFront(null, mayNote: false);
        logs.Usb(new Dictionary<string, string> { ["1"] = "SanDisk Ultra 64 GB" });
        Front(Rule("usb") with { Kinds = [UsbKind.Storage] });
        logs.SetFront(Asha, mayNote: true);
        Assert.Equal("SanDisk Ultra 64 GB", Assert.Single(_outbox.Waiting().Select(n => _outbox.Read(n)!.Said).OfType<RuleNews>()).Fires!.Single().What);
    }

    [Fact]
    public void An_app_that_hides_its_site_is_told_for_a_rule_that_only_blocks_later()
    {
        var (later, second) = (Site(30, new RuleDo(Block: true)), Site(30, new RuleDo(Block: true)));
        Front(later, second);
        _desk.Tick();
        Assert.Equal((later.Id, true, true), Assert.Single(_desk.OrdersFor(Asha)!.Blocks!) is var order ? (order.Rule, order.TellsUnseen, order.IsOpenYet) : default);
        _desk.Take(Asha, new BlockNews(later.Id, "Odd Browser", BlockResult.Unseen));
        Assert.Equal((BlockResult.Unseen, "Odd Browser"), Assert.Single(Fired) is var fire ? (fire.Block, fire.What) : default);
    }

    [Fact]
    public void An_app_that_hides_its_site_is_told_for_a_rule_about_sites_and_with_its_name_only()
    {
        var site = Site(0, new RuleDo(Block: true));
        var app = Rule("web", new RuleDo(Block: true)) with { Minutes = 0, App = "Solitaire" };
        Front(site, app);
        _desk.Tick();
        _desk.Take(Asha, new BlockNews(app.Id, "NordVPN", BlockResult.Unseen));
        Assert.Empty(Fired);
        _desk.Take(Asha, new BlockNews(site.Id, new string('x', 200), BlockResult.Unseen));
        Assert.Equal(60, Assert.Single(Fired).What!.Length);
        Assert.Equal([true, false], _desk.OrdersFor(Asha)!.Blocks!.Select(b => b.TellsUnseen));
    }

    // ---- amounts, and the way to the site

    [Fact]
    public void Nobody_can_make_a_rule_fire_more_often_than_the_site_takes()
    {
        Front(Rule("clip") with { Words = "a" });
        for (var i = 0; i < 1000; i++)
        {
            _desk.Copied(Asha, "a");
        }

        Assert.Equal(250, Fired.Count);
        _time.Advance(TimeSpan.FromMinutes(61));
        _desk.Copied(Asha, "a");
        Assert.Equal(251, Fired.Count);
    }

    [Fact]
    public async Task What_rules_did_goes_at_once_alone_and_waits_alone()
    {
        var server = new StandInServer { ServerTime = Start, Settings = new AgentSettings(1, true, "Demo Exports Private Limited", 1, true, OtherAccounts: new AccountRules(true)) };
        var store = new MemoryStore { DeviceKey = StandInServer.IssuedKey };
        store.AccountsNamed.Add(Asha.Fingerprint);
        var others = new Outbox(Path.Combine(_folder, "others"), _key);
        var loop = new AgentLoop(server, store, _time, new PcFacts("DEMO-PC-01", "10.0", "0.1.0"), StandInServer.GoodCode, others, _outbox);
        await loop.RunOnceAsync(CancellationToken.None);
        Assert.True(loop.IsOnline);
        Front(Rule("clip") with { Words = "a" });
        var logs = new LogDesk(_time, loop.Clock, others);
        logs.SetFront(Asha, mayNote: true);
        logs.Take(Asha, new CopyNews("a"));
        for (var i = 0; i < 130; i++)
        {
            _desk.Copied(Asha, "a");
        }

        Assert.False(loop.HasSentAll);
        server.IsOnline = false;
        await loop.RunOnceAsync(CancellationToken.None);
        server.IsOnline = true;
        _time.Advance(TimeSpan.FromSeconds(30));
        server.BusyWithRules = true;
        await loop.RunOnceAsync(CancellationToken.None);
        Assert.Single(server.Batches.Values.SelectMany(b => b.Clipboard ?? []));
        Assert.Empty(server.Batches.Values.SelectMany(b => b.RuleFires ?? []));
        logs.SetPrivate(Asha, true);
        await loop.RunOnceAsync(CancellationToken.None);
        Assert.Single(server.Batches.Values.SelectMany(b => b.PrivateTimes ?? []));
        server.BusyWithRules = false;
        _time.Advance(TimeSpan.FromMinutes(9));
        await loop.RunOnceAsync(CancellationToken.None);
        Assert.Empty(server.Batches.Values.SelectMany(b => b.RuleFires ?? []));
        _time.Advance(TimeSpan.FromMinutes(1));
        await loop.RunOnceAsync(CancellationToken.None);
        var sent = server.Batches.Values.Where(b => b.RuleFires is not null).ToList();
        Assert.Equal([100, 30], sent.Select(b => b.RuleFires!.Count).OrderDescending());
        Assert.All(sent, b => Assert.True(b is { Clipboard: null, Minutes: null or { Count: 0 }, Apps: null or { Count: 0 } }));
        Assert.True(loop.HasSentAll);

        // The next one goes 75 seconds after the last, and the program wakes for it.
        _desk.Copied(Asha, "a");
        _time.Advance(TimeSpan.FromSeconds(40));
        var wait = await loop.RunOnceAsync(CancellationToken.None);
        Assert.False(loop.HasSentAll);
        Assert.Equal(35, wait.TotalSeconds, 0.1);
        _time.Advance(wait);
        Assert.Equal(TimeSpan.FromMinutes(1), await loop.RunOnceAsync(CancellationToken.None));
        Assert.True(loop.HasSentAll);
        server.IsOnline = false;
        await loop.RunOnceAsync(CancellationToken.None);
        Assert.False(loop.IsOnline);
    }

    private bool HasFired(int which) => Fired.Exists(f => f.Rule == _rules[which].Id);

    private void MoveTo(int day, string clock)
    {
        var to = new DateTimeOffset(2027, 1, 3 + day, 0, 0, 0, TimeSpan.FromHours(5.5)) + TimeOnly.Parse(clock, System.Globalization.CultureInfo.InvariantCulture).ToTimeSpan();
        _time.SetUtcNow(to < _time.GetUtcNow() ? to.AddDays(7) : to);
        _clock.Learn(_time.GetUtcNow());
    }
}
