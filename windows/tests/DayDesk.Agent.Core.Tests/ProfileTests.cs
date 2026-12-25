using DayDesk.Agent.Core;
using Microsoft.Extensions.Time.Testing;
using Xunit;

namespace DayDesk.Agent.Tests;

/// <summary>M18: rules by productivity profile. What the program asks the site, what it keeps, and what it does with the answer.</summary>
public sealed class ProfileTests : IDisposable
{
    private const string Server = "https://monitor.daydesk.in";
    private static readonly WindowsAccount Asha = WindowsAccount.Of(@"DEMO-PC-01\asha", "S-1-5-21-1-1-1-1001");
    private static readonly WindowsAccount Ravi = WindowsAccount.Of(@"DEMO-PC-01\ravi", "S-1-5-21-1-1-1-1002");

    /// <summary>A Monday, 10:30 in India.</summary>
    private static readonly DateTimeOffset Start = new(2027, 1, 4, 5, 0, 0, TimeSpan.Zero);
    private static readonly TimeZoneInfo India = TimeZoneInfo.CreateCustomTimeZone("IST", TimeSpan.FromHours(5.5), "IST", "IST");
    private static readonly ProfileName Album = new("Stamp Album");
    private static readonly ProfileName Tally = new("Tally");
    private static readonly ProfileName Shop = new("shop.example", IsSite: true);

    private readonly string _folder = Directory.CreateTempSubdirectory("daydesk-profile-").FullName;
    private readonly byte[] _key = Outbox.NewKey();
    private readonly FakeTimeProvider _time = new(Start);
    private readonly ServerClock _clock;
    private readonly Outbox _outbox;
    private readonly StandInServer _server = new();
    private readonly List<RuleCapture> _captured = [];
    private ProfileDesk _profiles;
    private RuleDesk _desk;
    private int _wanted;

    public ProfileTests()
    {
        _clock = new ServerClock(_time);
        _clock.Learn(Start);
        _outbox = new Outbox(_folder, _key);
        (_profiles, _desk) = Restart();
    }

    public void Dispose() => Directory.Delete(_folder, recursive: true);

    private (ProfileDesk Profiles, RuleDesk Desk) Restart()
    {
        _profiles = new ProfileDesk(_time, _outbox, Server) { Wanted = () => _wanted++ };
        _desk = new RuleDesk(_time, _clock, _outbox, zone => zone == "Asia/Kolkata" ? India : null, _profiles) { Capture = _captured.Add };
        return (_profiles, _desk);
    }

    private static PcRule Hold(int minutes = 0, bool block = true, bool ask = true) =>
        new(Guid.NewGuid(), PcRule.Profile, Do: new RuleDo(Block: block, Ask: ask), Zone: "Asia/Kolkata") { Minutes = minutes };

    private void Say(PcRule rule, ProfileName name, string answer) =>
        _server.Profile[name] = name.IsSite ? new ProfileAnswer(rule.Id, Site: name.Name, Answer: answer) : new ProfileAnswer(rule.Id, App: name.Name, Answer: answer);

    private void Front(params PcRule[] rules) => Front(Asha, rules);

    private void Front(WindowsAccount who, PcRule[] rules, bool isPrivate = false, AccountMode mode = AccountMode.Interactive) =>
        _desk.SetFront(new SignedIn(1, who, InFront: true, IsLocked: false), new AccountRules(true, mode) { Rules = rules }, isPrivate);

    private Task<TimeSpan> Judge() => _profiles.RunOnceAsync(_server, StandInServer.IssuedKey, CancellationToken.None);

    /// <summary>The site answers in the same second.</summary>
    private void See(ProfileName? name, int seconds = 1, WindowsAccount? who = null, bool isNew = false)
    {
        var window = name is null ? null : name.IsSite ? new FrontWindow("Google Chrome", "Shoes", $"https://www.{name.Name}/x") : new FrontWindow(name.Name, "Main");
        for (var i = 0; i < seconds; i++)
        {
            _time.Advance(TimeSpan.FromSeconds(1));
            _desk.Seen(who ?? Asha, new Sample(0, 0, false, window, name, isNew && i == 0));
            Assert.True(Judge().IsCompletedSuccessfully);
            _desk.Tick();
        }
    }

    private void Said(PcRule rule, ProfileName name, BlockResult result = BlockResult.Done) => _desk.Take(Asha, new BlockNews(rule.Id, name.Name, result, name.IsSite));

    private void CheckIn(string? version, WindowsAccount? of = null) => _desk.Follow(new Asked([], of ?? Asha, _time.GetTimestamp(), ProfileVersion: version));

    private RuleOrders? Now => _desk.OrdersFor(Asha);

    private List<ProfileName> Closed => [.. (Now?.Blocks ?? []).Where(b => !b.IsOpenYet).SelectMany(b => b.Target.Names ?? [])];

    private List<RuleNews> News => [.. _outbox.Waiting().Select(n => _outbox.Read(n)!.Said).OfType<RuleNews>()];

    private List<RuleFire> Fired => [.. News.SelectMany(n => n.Fires ?? []).OrderBy(f => f.At)];

    private List<string> AskedFor => [.. _server.Judged.SelectMany(r => r.Items).Select(i => i.Site ?? i.App!)];

    // ---- the names

    [Theory]
    [InlineData("excel", "Microsoft Excel", false, null, "Microsoft Excel", false)]
    [InlineData("chrome", "Google Chrome", true, "https://www.Shop.example/shoes?size=9", "shop.example", true)]
    [InlineData("chrome", "Google Chrome", true, "old.shop.example", "old.shop.example", true)]
    [InlineData("chrome", "Google Chrome", true, "https://shop.example:8443/", "shop.example", true)]
    [InlineData("chrome", "Google Chrome", true, null, null, false)]
    [InlineData("chrome", "Google Chrome", true, "chrome://settings", null, false)]
    [InlineData("chrome", "Google Chrome", true, "shoes in my size", null, false)]
    [InlineData("chrome", "Google Chrome", true, "localhost", null, false)]
    [InlineData("explorer", "Windows Explorer", false, null, null, false)]
    [InlineData("DayDesk", "DayDesk", false, null, null, false)]
    [InlineData("SystemPropertiesPerformance", "Change Computer Performance Settings", false, null, null, false)]
    [InlineData("PickerHost", "File Picker UI Host", false, null, null, false)]
    [InlineData("DayDeskDeviceManager", "DayDesk Device Manager", false, null, null, false)]
    [InlineData("odd", " ", false, null, null, false)]
    public void A_profile_is_asked_about_the_app_or_for_a_browser_about_the_site(string file, string app, bool isBrowser, string? address, string? name, bool isSite) =>
        Assert.Equal(name is null ? null : new ProfileName(name, isSite), ProfileName.Of(file, app, isBrowser, address));

    // ---- asking

    [Fact]
    public async Task Each_name_is_asked_for_once_together_and_what_has_no_answer_is_fine()
    {
        var rule = Hold();
        Say(rule, Shop, ProfileAnswer.Block);
        Front(rule);
        _desk.Seen(Asha, new Sample(0, 0, false, null, Tally));
        _desk.Seen(Asha, new Sample(0, 0, false, null, Shop));
        _desk.Seen(Asha, new Sample(0, 0, false, null, Shop));
        Assert.Equal(2, _wanted);
        await Judge();
        var request = Assert.Single(_server.Judged);
        Assert.Equal(Asha.Fingerprint, request.Account);
        Assert.Equal([new JudgeItem(App: "Tally"), new JudgeItem(Site: "shop.example")], request.Items);

        See(Tally, 100);
        See(new ProfileName("TALLY"));
        See(Shop);
        Assert.Single(_server.Judged);
        Assert.Equal([Shop], Closed);
        Assert.Null(_profiles.Of(rule.Id, Tally));
        Assert.Null(_profiles.Of(Guid.NewGuid(), Shop));
    }

    [Fact]
    public void Nothing_is_asked_without_such_a_rule_in_Private_time_or_about_DayDesk_itself()
    {
        Front(new PcRule(Guid.NewGuid(), PcRule.Web, Do: new RuleDo()) { Minutes = 1, Sites = ["shop.example"] });
        See(Shop);
        Front(Asha, [Hold()], isPrivate: true);
        See(Shop);
        Front(Hold() with { During = [new RuleHours([7], "09:30", "18:30")] });
        See(Shop);
        Front(Hold());
        See(new ProfileName("monitor.daydesk.in", IsSite: true));
        See(new ProfileName("daydesk.in", IsSite: true));
        See(null);
        Assert.Empty(_server.Judged);
        Assert.Equal(0, _wanted);
        See(new ProfileName("notdaydesk.in", IsSite: true));
        Assert.Single(_server.Judged);
    }

    [Fact]
    public async Task What_waits_to_be_asked_is_dropped_when_Private_time_begins_or_someone_else_comes()
    {
        var rule = Hold();
        Front(rule);
        _desk.Seen(Asha, new Sample(0, 0, false, null, Shop));
        Front(Asha, [rule], isPrivate: true);
        await Judge();
        Front(rule);
        await Judge();
        _desk.Seen(Asha, new Sample(0, 0, false, null, Shop));
        Front(Ravi, [rule]);
        await Judge();
        Assert.Empty(_server.Judged);
    }

    [Fact]
    public async Task An_answer_belongs_to_the_account_that_it_was_asked_for()
    {
        var rule = Hold();
        Say(rule, Shop, ProfileAnswer.Block);
        Front(rule);
        _desk.Seen(Asha, new Sample(0, 0, false, null, Shop));
        _server.WhileJudging = () => Front(Ravi, [rule]);
        await Judge();
        Assert.Null(_profiles.Of(rule.Id, Shop));
        _server.WhileJudging = null;
        Front(rule);
        Assert.Equal(ProfileAnswer.Block, _profiles.Of(rule.Id, Shop)?.Answer);
    }

    [Fact]
    public async Task Without_internet_it_stays_open_and_is_asked_again()
    {
        var rule = Hold();
        Say(rule, Shop, ProfileAnswer.Block);
        Front(rule);
        _server.IsOnline = false;
        _desk.Seen(Asha, new Sample(0, 0, false, null, Shop));
        var wait = await Judge();
        Assert.InRange(wait, TimeSpan.FromSeconds(1), TimeSpan.FromSeconds(30));
        Assert.Empty(Closed);
        _server.IsOnline = true;
        await Judge();
        Assert.Empty(_server.Judged);
        _time.Advance(wait);
        _server.IsBusy = true;
        Assert.Equal(TimeSpan.FromMinutes(1), await Judge());
        _server.IsBusy = false;
        _time.Advance(TimeSpan.FromSeconds(59));
        await Judge();
        Assert.Single(_server.Judged);
        _time.Advance(TimeSpan.FromSeconds(1));
        await Judge();
        _desk.Tick();
        Assert.Equal([Shop], Closed);
        Assert.Equal(TimeSpan.FromMinutes(1), await _profiles.RunOnceAsync(_server, null, CancellationToken.None));
    }

    [Fact]
    public async Task An_empty_version_means_keep_what_there_is_and_ask_later()
    {
        var rule = Hold();
        Say(rule, Shop, ProfileAnswer.Block);
        Front(rule);
        See(Shop);
        _server.ProfileVersion = "";
        See(Tally);
        Assert.Equal([Shop], Closed);
        _server.ProfileVersion = "one";
        Say(rule, Tally, ProfileAnswer.Block);
        _time.Advance(TimeSpan.FromSeconds(30));
        await Judge();
        _desk.Tick();
        Assert.Equal([Tally, Shop], Closed.OrderBy(n => n.IsSite));
    }

    [Fact]
    public void Another_version_throws_the_answers_away_and_asks_again_for_what_is_in_front()
    {
        var rule = Hold();
        Say(rule, Shop, ProfileAnswer.Block);
        Front(rule);
        See(Shop);
        CheckIn("one");
        See(Shop);
        CheckIn(null);
        CheckIn("two", Ravi);
        See(Shop);
        Assert.Single(_server.Judged);

        // Someone allowed it.
        _server.Profile.Clear();
        _server.ProfileVersion = "two";
        CheckIn("two");
        _desk.Tick();
        Assert.Empty(Closed);
        See(Shop, 5);
        Assert.Equal(2, _server.Judged.Count);
        Assert.Empty(Closed);
    }

    [Fact]
    public void An_answer_with_another_version_takes_the_place_of_all_older_ones()
    {
        var rule = Hold();
        Say(rule, Shop, ProfileAnswer.Block);
        Front(rule);
        See(Shop);
        _server.ProfileVersion = "two";
        See(Tally);
        Assert.Empty(Closed);
        See(Shop);
        Assert.Equal([Shop], Closed);
        Assert.Equal(["shop.example", "Tally", "shop.example"], AskedFor);
    }

    [Fact]
    public async Task An_answer_that_was_on_its_way_when_the_version_changed_does_not_count()
    {
        var rule = Hold();
        Say(rule, Shop, ProfileAnswer.Block);
        Front(rule);
        CheckIn("one");
        _desk.Seen(Asha, new Sample(0, 0, false, null, Shop));
        _server.WhileJudging = () => CheckIn("two");
        Assert.Equal(TimeSpan.Zero, await Judge());
        _desk.Tick();
        Assert.Empty(Closed);
        _server.WhileJudging = null;
        _server.ProfileVersion = "two";
        await Judge();
        _desk.Tick();
        Assert.Equal([Shop], Closed);
        Assert.Equal(2, _server.Judged.Count);
    }

    [Fact]
    public async Task A_question_that_the_site_refuses_is_dropped_and_holds_up_no_other()
    {
        var rule = Hold();
        Say(rule, Shop, ProfileAnswer.Block);
        Front(rule);
        _server.WhileJudging = () => throw new BatchRefusedException();
        _desk.Seen(Asha, new Sample(0, 0, false, null, Album));
        await Judge();
        Assert.NotNull(_profiles.Problem);
        _server.WhileJudging = null;
        See(Album, 5);
        See(Shop);
        Assert.Equal(["Stamp Album", "shop.example"], AskedFor);
        Assert.Equal([Shop], Closed);
        Assert.Null(_profiles.Problem);
        _server.ProfileVersion = "two";
        CheckIn("two");
        See(Album);
        Assert.Equal("Stamp Album", AskedFor[^1]);
    }

    // ---- what is kept

    [Fact]
    public void Answers_hold_over_a_restart_without_internet_and_for_each_account_by_itself()
    {
        var rule = Hold();
        Say(rule, Shop, ProfileAnswer.Block);
        Front(rule);
        See(Shop);
        See(Tally);
        _server.IsOnline = false;
        Restart();
        Front(rule);
        _desk.Tick();
        Assert.Equal([Shop], Closed);
        See(Tally);
        Assert.Equal(2, _server.Judged.Count);
        Assert.DoesNotContain(Tally, Closed);
        Front(Ravi, [rule]);
        _desk.Tick();
        Assert.Null(_profiles.Of(rule.Id, Shop));
        Assert.DoesNotContain("shop.example", string.Concat(Directory.EnumerateFiles(_folder, "*", SearchOption.AllDirectories).Select(File.ReadAllText)), StringComparison.Ordinal);
    }

    [Fact]
    public void At_most_2000_names_are_kept_and_the_oldest_go_first()
    {
        var rule = Hold();
        Say(rule, Shop, ProfileAnswer.Block);
        Front(rule);
        See(Shop);
        for (var i = 0; i < 2000; i++)
        {
            _desk.Seen(Asha, new Sample(0, 0, false, null, new ProfileName($"App {i}")));
            if (i % 50 == 49)
            {
                Assert.True(Judge().IsCompletedSuccessfully);
            }
        }

        Assert.Equal(2001, AskedFor.Count);
        _desk.Tick();
        Assert.Empty(Closed);
        See(new ProfileName("App 0"));
        Assert.Equal(2001, AskedFor.Count);
        Assert.All(_server.Judged, r => Assert.InRange(r.Items.Count, 1, 100));
    }

    [Fact]
    public void Nothing_is_kept_once_no_rule_goes_by_a_profile()
    {
        var rule = Hold();
        Say(rule, Shop, ProfileAnswer.Block);
        Front(rule);
        See(Shop);
        Front(Asha, [rule], isPrivate: true);
        Assert.Single(_outbox.ReadProfiles()!);
        Front();
        Assert.Empty(_outbox.ReadProfiles()!);
        Front(rule);
        _desk.Tick();
        Assert.Empty(Closed);
    }

    // ---- block

    [Fact]
    public void What_is_not_on_the_profile_closes_and_each_name_is_told_and_shown_by_itself()
    {
        var rule = Hold();
        Say(rule, Shop, ProfileAnswer.Block);
        Say(rule, Album, ProfileAnswer.Block);
        Front(rule);
        See(Shop);
        See(Album);
        var order = Assert.Single(Now!.Blocks!);
        Assert.Equal((rule.Id, true, true, true, false), (order.Rule, order.IsShown, order.HasOwnWindow, order.TellsUnseen, order.IsOpenYet));
        Assert.Equal([Shop, Album], Closed);

        Said(rule, Shop);
        var first = Assert.Single(Fired);
        Assert.Equal((rule.Id, Asha.Fingerprint, "shop.example", true, BlockResult.Done), (first.Rule, first.Account, first.What, first.Site, first.Block));
        Assert.Equal(new AskOrder(first.Id, Shop, WasClosed: true, IsShared: false), Now!.Ask);
        _time.Advance(TimeSpan.FromSeconds(1));
        Said(rule, Album);
        var second = Fired[1];
        Assert.Equal(("Stamp Album", null, BlockResult.Done), (second.What, second.Site, second.Block));
        Assert.Equal(new AskOrder(second.Id, Album, WasClosed: true, IsShared: false), Now!.Ask);

        // The same one again counts once a minute, but nothing ever closes without a word.
        See(null, 32);
        Assert.Null(Now!.Ask);
        Said(rule, Shop);
        Assert.Equal(2, Fired.Count);
        Assert.Equal(new AskOrder(first.Id, Shop, WasClosed: true, IsShared: false, Again: 1), Now!.Ask);
        _time.Advance(TimeSpan.FromSeconds(31));
        Said(rule, Shop, BlockResult.Failed);
        Assert.Equal(BlockResult.Failed, Fired[2].Block);
        Assert.Equal(new AskOrder(Fired[2].Id, Shop, WasClosed: false, IsShared: false), Now!.Ask);
    }

    [Fact]
    public void After_its_minutes_only_that_name_stays_closed_until_midnight_also_over_a_restart()
    {
        var rule = Hold(minutes: 2);
        Say(rule, Shop, ProfileAnswer.Block);
        Say(rule, Album, ProfileAnswer.Block);
        Front(rule);
        See(Shop, 100);
        See(Album, 100);
        Assert.Empty(Closed);
        Assert.True(Assert.Single(Now!.Blocks!).IsOpenYet);
        See(Album, 25);
        Assert.Equal([Album], Closed);
        Assert.Empty(Fired);
        Assert.Null(Now!.Ask);
        Said(rule, Album);
        var fire = Assert.Single(Fired);
        Assert.Equal(("Stamp Album", BlockResult.Done), (fire.What, fire.Block));
        Assert.Equal(new AskOrder(fire.Id, Album, WasClosed: true, IsShared: false), Now!.Ask);

        Restart();
        Front(rule);
        _desk.Tick();
        Assert.Equal([Album], Closed);
        _time.Advance(TimeSpan.FromSeconds(1));
        Said(rule, Album);
        Assert.Equal(BlockResult.Again, Fired[1].Block);

        _time.SetUtcNow(Start.Date.AddHours(18.5).AddSeconds(-1));
        _desk.Tick();
        Assert.Equal([Album], Closed);
        _time.Advance(TimeSpan.FromSeconds(1));
        _desk.Tick();
        Assert.Empty(Closed);
    }

    [Fact]
    public void Two_names_whose_minutes_end_together_each_hear_how_it_went()
    {
        var rule = Hold(minutes: 1);
        Say(rule, Shop, ProfileAnswer.Block);
        Say(rule, Album, ProfileAnswer.Block);
        Front(rule);
        See(Shop, 62);
        See(Album, 62);
        Assert.Equal([Shop, Album], Closed);
        Said(rule, Album);
        Assert.Equal(("Stamp Album", BlockResult.Done), Assert.Single(Fired) is var fire ? (fire.What, fire.Block) : default);

        // The helper never said how it went with the other, and it isn't in front.
        See(null, 10);
        Assert.Equal(("shop.example", BlockResult.Done), (Fired[0].What, Fired[0].Block));
    }

    [Fact]
    public void In_Private_time_it_stays_closed_and_nothing_is_shown_asked_or_told()
    {
        var rule = Hold();
        Say(rule, Shop, ProfileAnswer.Block);
        Front(rule);
        See(Shop);
        Front(Asha, [rule], isPrivate: true);
        See(Album);
        Assert.Equal([Shop], Closed);
        Said(rule, Shop);
        Assert.Null(Now!.Ask);
        Assert.Empty(Fired);
        Assert.Single(_server.Judged);

        // Its minutes ended just before.
        var later = Hold(minutes: 1);
        Say(later, Shop, ProfileAnswer.Block);
        Front(later);
        _server.ProfileVersion = "two";
        CheckIn("two");
        See(Shop, 65);
        Front(Asha, [later], isPrivate: true);
        Assert.Equal(BlockResult.Done, Assert.Single(Fired).Block);
        Assert.Null(Now!.Ask);
    }

    [Fact]
    public void An_app_that_hides_its_site_is_told_once_and_only_for_a_rule_that_blocks()
    {
        var (rule, asks) = (Hold(), Hold(block: false));
        Front(rule, asks);
        _desk.Tick();
        Assert.Equal(rule.Id, Assert.Single(Now!.Blocks!).Rule);
        _desk.Take(Asha, new BlockNews(rule.Id, "Odd Browser", BlockResult.Unseen));
        _desk.Take(Asha, new BlockNews(asks.Id, "Odd Browser", BlockResult.Unseen));
        var fire = Assert.Single(Fired);
        Assert.Equal(("Odd Browser", null, BlockResult.Unseen), (fire.What, fire.Site, fire.Block));
        Assert.Null(Now!.Ask);
    }

    [Fact]
    public async Task Ask_for_it_before_the_first_check_in_after_a_start_goes_with_its_firing()
    {
        var server = new StandInServer { ServerTime = Start.AddHours(-1), Settings = new AgentSettings(1, true, "Demo Exports Private Limited", 1, true, OtherAccounts: new AccountRules(true)) };
        var store = new MemoryStore { DeviceKey = StandInServer.IssuedKey };
        store.AccountsNamed.Add(Asha.Fingerprint);
        var loop = new AgentLoop(server, store, _time, new PcFacts("DEMO-PC-01", "10.0", "0.2.0"), StandInServer.GoodCode, new Outbox(Path.Combine(_folder, "others"), _key), _outbox);
        var rule = Hold();
        Say(rule, Shop, ProfileAnswer.Block);
        Front(rule);
        See(Shop);
        // Windows starts anew without internet: the kept answers hold, and the time is a guess.
        _profiles = new ProfileDesk(_time, _outbox, Server);
        _desk = new RuleDesk(_time, loop.Clock, _outbox, _ => India, _profiles);
        Front(rule);
        _desk.Tick();
        Said(rule, Shop);
        _desk.Answer(Asha, new WarnAnswer(Now!.Ask!.Fire, "Boxes", Ask: true));
        _time.Advance(TimeSpan.FromSeconds(30));
        await loop.RunOnceAsync(CancellationToken.None);
        _desk.Tick();
        _time.Advance(TimeSpan.FromMinutes(2));
        await loop.RunOnceAsync(CancellationToken.None);
        var sent = Assert.Single(server.Batches.Values, b => b.RuleFires is not null || b.RuleAnswers is not null);
        Assert.Equal(Assert.Single(sent.RuleFires!).Id, Assert.Single(sent.RuleAnswers!).Fire);
    }

    // ---- the window: when it needn't come again

    [Fact]
    public void A_window_that_was_answered_comes_again_only_after_that_app_or_site_was_closed()
    {
        HashSet<long> open = [1, 2, 3];
        var answered = new AnsweredNames(_time, open.Contains);
        Assert.True(answered.MayShow(Album));
        answered.See(Album, 1);
        Assert.True(answered.MayShow(Album));
        answered.Answer(Album);
        Assert.False(answered.MayShow(new ProfileName("stamp album")));
        Assert.True(answered.MayShow(Tally));
        // A second window of the same app is no new visit.
        Assert.False(answered.See(Album, 2));
        _time.Advance(TimeSpan.FromHours(3));
        answered.See(Album, 2);
        Assert.False(answered.MayShow(Album));
        open.Remove(2);
        Assert.False(answered.See(Album, 1));
        open.Remove(1);
        open.Add(2);
        Assert.True(answered.See(Album, 2));
        Assert.False(answered.See(Album, 2));
        Assert.True(answered.MayShow(Album));
        Assert.Equal(2, answered.WindowOf(Album));
        Assert.Null(answered.WindowOf(Tally));
        open.Add(1);
        Assert.True(answered.MayShow(Album));

        Assert.False(answered.See(Shop, 3));
        answered.Closed(Shop);
        Assert.True(answered.MayShow(Shop));
        // Its tab takes a moment to go. That is still the visit that was closed.
        Assert.False(answered.See(Shop, 3));
        answered.See(null, 3);
        Assert.True(answered.See(Shop, 3));
        Assert.False(answered.See(Shop, 3));
        answered.Answer(Shop);
        _time.Advance(TimeSpan.FromMinutes(9));
        answered.See(null, 3);
        answered.See(Shop, 3);
        _time.Advance(TimeSpan.FromMinutes(9));
        Assert.False(answered.MayShow(Shop));
        // Nobody can see that a tab was closed, so a site that was out of sight for ten minutes counts as closed.
        _time.Advance(TimeSpan.FromMinutes(1));
        answered.See(Shop, 3);
        Assert.True(answered.MayShow(Shop));
    }

    [Theory]
    [InlineData(false, "isn't on your productivity profile at Demo Exports Private Limited.")]
    [InlineData(true, "isn't on the productivity profile of this computer at Demo Exports Private Limited.")]
    public void The_window_names_the_company_and_on_a_shared_device_the_computer(bool isShared, string words) =>
        Assert.Equal(" " + words, RuleWords.NotOnProfile("Demo Exports Private Limited", isShared));

    // ---- ask

    [Fact]
    public void What_is_only_asked_about_stays_open_and_its_window_comes_once_for_each_visit()
    {
        var rule = Hold() with { Do = new RuleDo(Screenshot: true, Block: true, Ask: true) };
        Say(rule, Album, ProfileAnswer.Ask);
        Front(rule);
        See(Album, 5);
        Assert.Empty(Closed);
        var fire = Assert.Single(Fired);
        Assert.Equal(("Stamp Album", null, BlockResult.Ask), (fire.What, fire.Site, fire.Block));
        Assert.Equal(new AskOrder(fire.Id, Album, WasClosed: false, IsShared: false), Now!.Ask);
        Assert.Equal(fire.Id, Assert.Single(_captured).Fire);
        See(Album, 31);
        Assert.Null(Now!.Ask);
        See(Tally, 10);
        See(Album, 10);
        Assert.Single(Fired);
        See(Tally, 31);
        See(Album);
        Assert.Equal(2, Fired.Count);
        Assert.Equal(Fired[1].Id, Now!.Ask!.Fire);

        // Closed, and there again ten seconds later: that is a visit of its own.
        See(null, 10);
        See(Album, isNew: true);
        Assert.Equal(3, Fired.Count);
        See(Album, 5);
        Assert.Equal(3, Fired.Count);
    }

    [Fact]
    public void After_its_minutes_it_is_asked_about_at_once_until_midnight()
    {
        var rule = Hold(minutes: 2, block: false);
        Say(rule, Shop, ProfileAnswer.Ask);
        Front(rule);
        See(Shop, 115);
        Assert.Empty(Fired);
        Assert.Null(Now?.Ask);
        See(Shop, 10);
        Assert.Equal(("shop.example", true, BlockResult.Ask), Assert.Single(Fired) is var fire ? (fire.What, fire.Site, fire.Block) : default);
        Restart();
        Front(rule);
        See(Shop);
        Assert.Equal(2, Fired.Count);
        _time.SetUtcNow(Start.Date.AddHours(19));
        See(Shop, 60);
        Assert.Equal(2, Fired.Count);
    }

    [Fact]
    public void Who_sees_no_window_is_told_about_all_the_same_and_a_shared_device_speaks_of_the_computer()
    {
        var quiet = Hold(ask: false);
        Say(quiet, Album, ProfileAnswer.Ask);
        Front(Asha, [quiet], mode: AccountMode.Background);
        See(Album, 2);
        Assert.Equal(BlockResult.Ask, Assert.Single(Fired).Block);
        Assert.Null(Now?.Ask);

        var shared = Hold();
        Say(shared, Shop, ProfileAnswer.Ask);
        Front(Asha, [shared], mode: AccountMode.Background);
        See(Shop, 2);
        Assert.Equal((true, Shop), (Now!.Ask!.IsShared, Now.Ask.What));
        Assert.Null(Now.Warn);
    }

    [Fact]
    public void Ask_for_it_goes_with_what_was_typed_once_and_only_for_a_window_that_was_shown()
    {
        var rule = Hold();
        Say(rule, Shop, ProfileAnswer.Block);
        Say(rule, Album, ProfileAnswer.Ask);
        Front(rule);
        See(Shop);
        Said(rule, Shop);
        See(Album, 2);
        var fires = Fired;
        _desk.Answer(Ravi, new WarnAnswer(fires[0].Id, "x", Ask: true));
        _desk.Answer(Asha, new WarnAnswer(Guid.NewGuid(), "x", Ask: true));
        Assert.Empty(News.SelectMany(n => n.Answers ?? []));
        _desk.Answer(Asha, new WarnAnswer(fires[0].Id, " Boxes for the samples ", Ask: true));
        _desk.Answer(Asha, new WarnAnswer(fires[0].Id, "again", Ask: true));
        _desk.Answer(Asha, new WarnAnswer(fires[1].Id, null, Ask: true));
        var answers = News.SelectMany(n => n.Answers ?? []).ToDictionary(a => a.Fire);
        Assert.Equal(2, answers.Count);
        Assert.Equal((Asha.Fingerprint, "Boxes for the samples", true, true), answers[fires[0].Id] is var one ? (one.Account, one.Note, one.Ask, one.Site) : default);
        Assert.Equal((null, true, null), answers[fires[1].Id] is var two ? (two.Note, two.Ask, two.Site) : default);
    }

    [Fact]
    public void A_warning_is_no_request()
    {
        var rule = new PcRule(Guid.NewGuid(), PcRule.Clip, Do: new RuleDo(Warn: true)) { Words = "a" };
        Front(rule);
        _desk.Copied(Asha, "a");
        _desk.Answer(Asha, new WarnAnswer(Fired[0].Id, null, Ask: true));
        Assert.Empty(News.SelectMany(n => n.Answers ?? []));
        _desk.Answer(Asha, new WarnAnswer(Fired[0].Id, null));
        Assert.Equal((null, null), News.SelectMany(n => n.Answers ?? []).Single() is var answer ? (answer.Ask, answer.Site) : default);
    }
}
