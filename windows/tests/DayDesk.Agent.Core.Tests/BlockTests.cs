using System.Text.Json;
using DayDesk.Agent.Core;
using Microsoft.Extensions.Time.Testing;
using Xunit;

namespace DayDesk.Agent.Tests;

/// <summary>M18: what the helper does about a site or an app that is blocked, and what it says of it.</summary>
public sealed class BlockTests
{
    private const string Server = "https://monitor.daydesk.in";
    private static readonly BlockOrder Shop = new(Guid.NewGuid(), new RuleTarget(["shop.example"]), null, IsShown: true, TellsUnseen: true);
    private static readonly BlockOrder Cards = new(Guid.NewGuid(), new RuleTarget(App: "Solitaire"), null, IsShown: true, TellsUnseen: false);
    private static readonly InFront Chrome = new(1, 100, "chrome", "Google Chrome", "https://news.example/", BrowserSight.Reads);
    private static readonly InFront InShop = Chrome with { Address = "www.shop.example/shoes" };
    private static readonly InFront Solitaire = new(2, 200, "Solitaire", "Microsoft Solitaire Collection", null, BrowserSight.None);

    private readonly FakeTimeProvider _time = new();
    private readonly HashSet<long> _open = [1, 2, 3];
    private readonly HashSet<string> _running = new(["chrome", "Solitaire", "nordvpn", "odd"], StringComparer.OrdinalIgnoreCase);
    private readonly List<BlockNews> _news = [];
    private readonly BlockGuard _guard;

    public BlockTests() => _guard = new BlockGuard(_time, Server, ownProcess: 999, _open.Contains, _running.Contains, _news.Add);

    private BlockAct? Look(InFront? front, params BlockOrder[] blocks) => Look(front, tells: true, blocks);

    private BlockAct? Look(InFront? front, bool tells, params BlockOrder[] blocks)
    {
        _time.Advance(TimeSpan.FromSeconds(0.5));
        return _guard.Look(front, blocks, tells);
    }

    private List<BlockAct> Look(int seconds, InFront? front, params BlockOrder[] blocks)
    {
        var acts = new List<BlockAct>();
        for (var i = 0; i < seconds * 2; i++)
        {
            if (Look(front, blocks) is { } act)
            {
                acts.Add(act);
            }
        }

        return acts;
    }

    [Fact]
    public void A_blocked_site_is_sent_away_and_told_once_it_is_gone()
    {
        Assert.Null(Look(Chrome, Shop));
        Assert.Equal(new BlockAct(BlockStep.SendAway, 1, Shop, new ProfileName("shop.example", IsSite: true)), Look(InShop, Shop));
        Assert.Null(Look(InShop, Shop));
        Assert.Empty(_news);
        Assert.Null(Look(Chrome with { Address = null }, Shop));
        Assert.Empty(_news);
        Assert.Null(Look(Chrome with { Address = "monitor.daydesk.in/blocked?site=shop.example" }, Shop));
        Assert.Equal([new BlockNews(Shop.Rule, "shop.example", BlockResult.Done, IsSite: true)], _news);

        // Someone tries it again.
        Assert.NotNull(Look(InShop, Shop));
        _open.Remove(1);
        Look(null, Shop);
        Assert.Equal(2, _news.Count);
    }

    [Fact]
    public void New_orders_with_the_same_rule_forget_nothing()
    {
        // Each message through the pipe is read anew.
        BlockOrder again() => JsonSerializer.Deserialize<BlockOrder>(JsonSerializer.Serialize(Shop, Wire.Json), Wire.Json)! with { IsShown = false };
        Assert.Equal(Shop.Target, again().Target);
        Assert.NotNull(Look(InShop, Shop));
        Assert.Null(Look(InShop, again()));
        Look(Chrome, again());
        Assert.Equal(BlockResult.Done, Assert.Single(_news).Result);
    }

    [Fact]
    public void A_blank_page_is_no_blocked_site_any_more()
    {
        Assert.NotNull(Look(InShop, Shop));
        Look(Chrome with { Address = null }, Shop);
        Assert.Empty(_news);
        Look(Chrome with { Address = null, IsEmpty = true }, Shop);
        Assert.Equal(BlockResult.Done, Assert.Single(_news).Result);
    }

    [Fact]
    public void A_rule_whose_minutes_are_not_used_up_closes_nothing_and_still_tells_of_a_browser_that_hides()
    {
        var later = Shop with { IsOpenYet = true };
        Assert.Empty(Look(10, InShop, later));
        Look(new InFront(3, 300, "odd", "Odd Browser", null, BrowserSight.Hides), later);
        Assert.Equal([new BlockNews(Shop.Rule, "Odd Browser", BlockResult.Unseen)], _news);
        Assert.NotNull(Look(InShop, Shop));
        Look(InShop, later);
        Assert.NotNull(Look(InShop, Shop));
    }

    [Fact]
    public void A_blocked_app_with_a_question_open_is_asked_once_that_is_answered()
    {
        Assert.Empty(Look(20, Solitaire with { CanClose = false }, Cards));
        Assert.Equal(BlockStep.Close, Look(Solitaire, Cards)?.Step);
        Assert.Empty(Look(20, Solitaire, Cards));
        Look(30, Solitaire, Cards);
        Assert.Equal([BlockResult.Failed], _news.Select(n => n.Result));
    }

    [Fact]
    public void A_site_that_stays_is_tried_again_and_told_as_open()
    {
        var acts = Look(20, InShop, Shop);
        Assert.Equal(3, acts.Count);
        Assert.Equal([BlockResult.Failed], _news.Select(n => n.Result));
        Assert.InRange(Look(60, InShop, Shop).Count, 1, 3);
        Assert.Single(_news);
        Look(Chrome, Shop);
        Assert.Single(_news);
    }

    [Fact]
    public void A_site_whose_window_went_behind_another_is_dealt_with_when_it_comes_back()
    {
        Assert.NotNull(Look(InShop, Shop));
        Assert.Empty(Look(10, Solitaire, Shop));
        Assert.Empty(_news);
        Assert.NotNull(Look(InShop, Shop));
        Look(Chrome, Shop);
        Assert.Equal(BlockResult.Done, Assert.Single(_news).Result);
    }

    [Fact]
    public void A_blocked_app_is_asked_once_and_told_when_it_has_closed()
    {
        Assert.Equal(new BlockAct(BlockStep.Close, 2, Cards, new ProfileName("Microsoft Solitaire Collection")), Look(Solitaire, Cards));

        // Its own question about unsaved work is another window of the same program.
        Assert.Empty(Look(30, Solitaire with { Window = 3 }, Cards));
        Assert.Empty(_news);
        _open.Remove(2);
        Look(Solitaire with { Window = 3 }, Cards);
        Assert.Equal([new BlockNews(Cards.Rule, "Microsoft Solitaire Collection", BlockResult.Done)], _news);
    }

    [Fact]
    public void An_app_that_stays_open_is_told_after_a_minute_and_asked_again_only_when_it_comes_back()
    {
        Look(Solitaire, Cards);
        Assert.Empty(Look(59, Solitaire, Cards));
        Assert.Empty(_news);
        Assert.Empty(Look(300, Solitaire, Cards));
        Assert.Equal([BlockResult.Failed], _news.Select(n => n.Result));
        Look(Chrome, Cards);
        Assert.NotNull(Look(Solitaire, Cards));
        Look(Chrome, Cards);
        Assert.Null(Look(Solitaire, Cards));
    }

    [Theory]
    [InlineData("explorer", "Windows Explorer")]
    [InlineData("SystemSettings", "Settings")]
    [InlineData("Taskmgr", "Task Manager")]
    [InlineData("LogonUI", "Windows Logon User Interface Host")]
    [InlineData("SecHealthUI", "Windows Defender Application")]
    public void No_part_of_Windows_itself_is_ever_closed(string file, string name)
    {
        var rule = Cards with { Target = new RuleTarget(App: name) };
        Assert.Empty(Look(5, new InFront(2, 200, file, name, null, BrowserSight.None), rule));
        Assert.Empty(_news);
    }

    [Theory]
    [InlineData("https://monitor.daydesk.in/me-day")]
    [InlineData("work.daydesk.in/work-my")]
    [InlineData("https://daydesk.in")]
    public void DayDesks_own_sites_and_program_are_never_blocked(string address)
    {
        var rule = Shop with { Target = new RuleTarget(["daydesk.in", "monitor.daydesk.in"]) };
        Assert.Empty(Look(5, Chrome with { Address = address }, rule));
        Assert.Empty(Look(5, new InFront(2, 999, "DayDesk", "DayDesk", null, BrowserSight.None), Cards with { Target = new RuleTarget(App: "DayDesk") }));
        Assert.Empty(Look(5, new InFront(2, 5, "DayDesk", "DayDesk", null, BrowserSight.None), Cards with { Target = new RuleTarget(App: "DayDesk") }));
        Assert.NotNull(Look(Chrome with { Address = "notdaydesk.in" }, Shop with { Target = new RuleTarget(["notdaydesk.in"]) }));
    }

    [Fact]
    public void In_Private_time_it_stays_closed_and_nothing_is_told_not_even_afterwards()
    {
        Assert.NotNull(Look(InShop, tells: false, Shop, Cards));
        Look(Chrome, tells: false, Shop, Cards);
        Assert.NotNull(Look(Solitaire, tells: false, Shop, Cards));
        Assert.Empty(Look(70, Solitaire, Shop, Cards));
        _open.Remove(2);
        Look(Chrome, Shop, Cards);
        Assert.Empty(_news);
    }

    [Fact]
    public void An_app_that_hides_its_site_is_told_once_until_it_was_closed()
    {
        var odd = new InFront(3, 300, "odd", "Odd Browser", null, BrowserSight.Hides);
        Look(odd, tells: false, Shop);
        Assert.Empty(_news);
        Look(10, odd, Cards, Shop);
        Assert.Equal([new BlockNews(Shop.Rule, "Odd Browser", BlockResult.Unseen)], _news);
        Look(10, odd with { Process = 301 }, Shop);
        Assert.Single(_news);
        _running.Remove("odd");
        Look(20, Chrome, Shop);
        _running.Add("odd");
        Look(odd, Shop);
        Assert.Equal(2, _news.Count);
        Look(new InFront(2, 7, "NordVPN", "NordVPN", null, BrowserSight.None), Shop);
        Assert.Equal("NordVPN", _news[^1].What);
        Look(10, new InFront(2, 8, "NordVPN", "NordVPN", null, BrowserSight.None), Cards);
        Assert.Equal(3, _news.Count);
    }

    // ---- by exact names, as a profile gives them

    [Fact]
    public void A_name_from_a_profile_is_that_app_or_that_site_and_no_other()
    {
        var held = Shop with { Target = new RuleTarget(Names: [new("shop.example", IsSite: true), new("Solitaire")]) };
        Assert.Empty(Look(5, Solitaire, held));
        Assert.Empty(Look(5, InShop with { Address = "https://old.shop.example/" }, held));
        Assert.Empty(Look(5, new InFront(2, 200, "x", "shop.example", null, BrowserSight.None), held));
        Assert.Equal(new BlockAct(BlockStep.Close, 2, held, new ProfileName("Solitaire")), Look(Solitaire with { App = "SOLITAIRE" }, held));
        Assert.Equal(new BlockAct(BlockStep.SendAway, 1, held, new ProfileName("shop.example", IsSite: true)), Look(InShop, held));
        Look(Chrome, held);
        Assert.Equal([new BlockNews(held.Rule, "shop.example", BlockResult.Done, IsSite: true)], _news);
    }

    [Fact]
    public void A_longer_list_of_names_does_not_forget_the_site_that_is_being_closed()
    {
        BlockOrder held(params string[] sites) => Shop with { Target = new RuleTarget(Names: [.. sites.Select(s => new ProfileName(s, IsSite: true))]) };
        Assert.NotNull(Look(InShop, held("shop.example")));
        Assert.Null(Look(InShop, held("games.example", "shop.example")));
        Look(Chrome, held("games.example", "shop.example"));
        Assert.Equal(BlockResult.Done, Assert.Single(_news).Result);

        // Someone allowed it meanwhile, so it isn't sent away any more.
        Assert.NotNull(Look(InShop, held("games.example", "shop.example")));
        Assert.Empty(Look(10, InShop, held("games.example")));
        Assert.Single(_news);
    }

    [Fact]
    public void What_someone_closes_themselves_is_closed_once_and_nobody_is_told()
    {
        var own = new BlockOrder(Guid.NewGuid(), new RuleTarget(Names: [new("shop.example", IsSite: true)]), null, false, false, IsOnce: true);
        Assert.Equal(BlockStep.SendAway, Look(InShop, own)?.Step);
        Look(Chrome, own);
        Assert.Empty(_news);
    }

    [Fact]
    public void What_was_allowed_while_it_was_asked_to_close_is_not_told_as_open()
    {
        var held = Shop with { Target = new RuleTarget(Names: [new("Microsoft Solitaire Collection")]) };
        Assert.Single(Look(10, Solitaire, held));
        Look(60, Solitaire, held with { Target = new RuleTarget(Names: []), IsOpenYet = true });
        Assert.Empty(_news);

        // The answers can be on their way anew when it closes, and that is told.
        Look(Chrome, held);
        Assert.NotNull(Look(Solitaire, held));
        _open.Remove(2);
        Look(Chrome, held with { Target = new RuleTarget(Names: []), IsOpenYet = true });
        Assert.Equal(BlockResult.Done, Assert.Single(_news).Result);
    }

    [Theory]
    [InlineData("nordvpn", "NordVPN", true)]
    [InlineData("ProtonVPN.Client", "Proton VPN", true)]
    [InlineData("Surfshark", "Surfshark", true)]
    [InlineData("vpnui", "Cisco Secure Client", false)]
    [InlineData("openvpn-gui", "OpenVPN GUI for Windows", false)]
    [InlineData("FortiClient", "FortiClient", false)]
    [InlineData("PanGPA", "GlobalProtect", false)]
    [InlineData("SystemSettings", "Settings", false)]
    public void Only_VPNs_for_use_at_home_are_on_the_list(string file, string name, bool isOne) => Assert.Equal(isOne, HomeVpn.IsOne(file, name));

    [Fact]
    public void A_block_with_another_app_as_its_condition_holds_only_while_that_is_in_front()
    {
        var rule = Shop with { WhenApp = new RuleTarget(App: "Edge") };
        Assert.Empty(Look(3, InShop, rule));
        Assert.NotNull(Look(InShop with { File = "msedge", App = "Microsoft Edge" }, rule));
    }

    [Fact]
    public void The_page_about_a_blocked_site_is_DayDesks_or_the_programs_own_with_the_same_words()
    {
        Assert.Equal("https://monitor.daydesk.in/blocked?site=shop.example", BlockedPage.For(Shop, "shop.example", Server));
        var own = Uri.UnescapeDataString(BlockedPage.For(Shop, "shop.example", null));
        Assert.StartsWith("data:text/html", own, StringComparison.Ordinal);
        Assert.Contains("This site is blocked by your company.", own, StringComparison.Ordinal);
        Assert.Contains("DayDesk runs on this computer for your company, and didn't open <b>shop.example</b>.", own, StringComparison.Ordinal);
        Assert.Contains("If you need it for your work, ask your manager.", own, StringComparison.Ordinal);
        Assert.DoesNotContain("<script", BlockedPage.For(Shop, "<script>", null), StringComparison.Ordinal);
        Assert.Equal("about:blank", BlockedPage.For(Shop with { IsShown = false }, "shop.example", Server));
    }

    [Theory]
    [InlineData("The new\nPRICE   LIST of May", "price list", true)]
    [InlineData("the price\nlist", "price list", true)]
    [InlineData("the prices list", "price list", false)]
    [InlineData("anything", " ", false)]
    public void Words_in_a_window_are_found_as_they_stand_in_any_capitals(string read, string words, bool isThere) =>
        Assert.Equal(isThere, Words.AreIn(read.Split('\n'), words));

    [Fact]
    public void The_warning_names_the_site_or_the_app()
    {
        Assert.Equal("shop.example isn't allowed here at this time under your company's rules.", RuleWords.NotAllowed("shop.example"));
        Assert.Equal("This isn't allowed here at this time under your company's rules.", RuleWords.NotAllowed(null));
    }
}
