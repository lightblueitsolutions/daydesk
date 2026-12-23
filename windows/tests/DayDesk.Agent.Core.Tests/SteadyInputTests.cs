using System.Text.Json;
using System.Text.Json.Nodes;
using DayDesk.Agent.Core;
using Microsoft.Extensions.Time.Testing;
using Xunit;

namespace DayDesk.Agent.Tests;

/// <summary>M19: moves and clicks that come at the same pace for 30 minutes, as no hand makes them.</summary>
public sealed class SteadyInputTests : IDisposable
{
    private static readonly WindowsAccount Asha = WindowsAccount.Of(@"DEMO-PC-01\asha", "S-1-5-21-1-1-1-1001");
    private static readonly DateTimeOffset Start = new(2027, 1, 4, 4, 0, 0, TimeSpan.Zero);

    private readonly string _folder = Directory.CreateTempSubdirectory("daydesk-steady-").FullName;
    private readonly List<(double At, SteadyNews News)> _told = [];
    private readonly SteadyWatch _watch;
    private double _now;
    private double _looked;
    private string? _app = "Notepad";
    private string[] _running = ["Notepad", "Mouse Jiggler"];

    public SteadyInputTests() => _watch = new SteadyWatch(news => _told.Add((_now, news)), () => _running);

    public void Dispose() => Directory.Delete(_folder, recursive: true);

    /// <summary>Looks each second until then, as the helper does.</summary>
    private void LiveUntil(double second)
    {
        while (_looked + 1 <= second)
        {
            _now = ++_looked;
            _watch.Look(TimeSpan.FromSeconds(_now), _app);
        }

        _now = second;
    }

    private void Move(double second, bool click = false)
    {
        LiveUntil(second);
        if (click)
        {
            _watch.Clicked(TimeSpan.FromSeconds(second));
        }
        else
        {
            _watch.Moved(TimeSpan.FromSeconds(second));
        }
    }

    private void Every(double gap, double from, double to, bool click = false)
    {
        for (var i = 0; from + (i * gap) <= to; i++)
        {
            Move(from + (i * gap), click);
        }
    }

    [Fact]
    public void The_same_gap_for_30_minutes_is_told_again_while_it_goes_on_and_once_more_at_its_end()
    {
        Every(30, from: 100, to: 100 + 1770);
        Assert.Empty(_told);
        Every(30, from: 1900, to: 1900 + 900);
        LiveUntil(3000);
        Assert.Equal(4, _told.Count);
        Assert.Single(_told.Select(t => t.News.Id).Distinct());
        var (first, last) = (_told[0], _told[^1]);
        Assert.Equal((1800, 30.0, SteadyKind.Moves, "Notepad", "Mouse Jiggler"), (first.News.Took.TotalSeconds, first.News.Gap, first.News.Input, first.News.App, first.News.Tool));
        Assert.Equal(1900, first.At - first.News.Before.TotalSeconds, 3);
        Assert.Equal(2700, last.News.Took.TotalSeconds);
        Assert.Equal(2800, last.At - last.News.Before.TotalSeconds, 3);
        Assert.InRange(_told[1].At - first.At, 290, 330);
    }

    [Fact]
    public void A_move_of_many_small_ones_is_one_move()
    {
        for (var i = 0; i <= 70; i++)
        {
            foreach (var piece in new[] { 0, 0.016, 0.4, 0.9, 1.5 })
            {
                Move((i * 30) + piece);
            }
        }

        LiveUntil(2300);
        Assert.Equal(30.0, _told[^1].News.Gap);
        Assert.Equal(2100, _told[^1].News.Took.TotalSeconds, 3);
    }

    [Fact]
    public void A_gap_that_differs_by_more_than_a_fifth_of_a_second_ends_it()
    {
        for (var i = 0; i < 60; i++)
        {
            Move((i * 30) + (i % 2 * 0.15));
        }

        Every(30, 1800.3 + 0.2, 3000);
        Assert.Empty(_told);
        LiveUntil(3100);
        Assert.Empty(_told);

        // Someone who works with the mouse, and never twice at the same pace.
        var random = new Random(7);
        var at = _now;
        while (at < 12_000)
        {
            Move(at += 1 + (random.NextDouble() * 5), click: random.Next(3) == 0);
        }

        Assert.Empty(_told);
    }

    [Fact]
    public void What_was_steady_until_then_is_told_when_it_ends()
    {
        Every(10, 0, 2000);
        Move(2003);
        Assert.Equal(2, _told.Count);
        Assert.Equal(2000, _told[^1].News.Took.TotalSeconds);
        Assert.Equal(2000, _told[^1].At - _told[^1].News.Before.TotalSeconds, 3);

        // The new pace is another one, with a number of its own. It begins later than the one before ended.
        Every(3, 2006, 4000);
        Assert.NotEqual(_told[0].News.Id, _told[^1].News.Id);
        Assert.Equal(3.0, _told[^1].News.Gap);
        Assert.Equal(2003, _told[^1].At - _told[^1].News.Before.TotalSeconds - _told[^1].News.Took.TotalSeconds, 3);
    }

    [Fact]
    public void Input_that_is_told_late_does_not_end_it()
    {
        Every(10, 0, 1000);
        _watch.Look(TimeSpan.FromSeconds(1013), _app);
        _watch.Moved(TimeSpan.FromSeconds(1010));
        _looked = 1013;
        Every(10, 1020, 1810);
        LiveUntil(1812);
        Assert.Equal(1810, Assert.Single(_told).News.Took.TotalSeconds, 15.0);
    }

    [Fact]
    public void One_key_ends_it_and_so_does_a_lock_or_Private_time()
    {
        Every(10, 0, 1700);
        _watch.Pressed(TimeSpan.FromSeconds(1705));
        Every(10, 1710, 3400);
        Assert.Empty(_told);
        Every(10, 3410, 3600);
        Assert.Single(_told);
        _watch.End(TimeSpan.FromSeconds(3603));
        Assert.Equal(2, _told.Count);
        Assert.Equal(1890, _told[^1].News.Took.TotalSeconds);
        Every(10, 3610, 5300);
        Assert.Equal(2, _told.Count);
    }

    [Fact]
    public void Clicks_count_faster_than_moves_and_the_two_never_overlap()
    {
        // A program that moves and clicks at the same moment.
        for (var second = 0; second <= 2400; second += 2)
        {
            Move(second);
            _watch.Clicked(TimeSpan.FromSeconds(second));
        }

        Assert.All(_told, t => Assert.Equal((SteadyKind.Clicks, 2.0), (t.News.Input, t.News.Gap)));
        Assert.Single(_told.Select(t => t.News.Id).Distinct());

        // Then only the moves go on. Theirs begin where the clicks ended.
        _told.Clear();
        Every(2, 2402, 4600);
        Assert.Equal(SteadyKind.Clicks, _told[0].News.Input);
        var moves = _told.Where(t => t.News.Input == SteadyKind.Moves).ToList();
        Assert.All(moves, m => Assert.True(m.At - m.News.Before.TotalSeconds - m.News.Took.TotalSeconds >= 2400));
        Assert.NotEmpty(moves);
    }

    [Theory]
    [InlineData(0.05, 0.1)]
    [InlineData(0.5, 0.5)]
    public void Fast_clicks_are_told_as_the_site_takes_them(double gap, double told)
    {
        Every(gap, 0, 1900, click: true);
        Assert.Equal(told, _told[^1].News.Gap);
    }

    [Theory]
    [InlineData(0.5)]
    [InlineData(601)]
    public void Moves_that_never_stop_or_come_too_seldom_are_none(double gap)
    {
        Every(gap, 0, 6100);
        LiveUntil(8000);
        Assert.Empty(_told);
    }

    [Fact]
    public void A_day_is_the_longest()
    {
        Every(60, 0, 2 * 86_400);
        Assert.All(_told, t => Assert.True(t.News.Took <= TimeSpan.FromDays(1)));
        Assert.True(_told.Select(t => t.News.Id).Distinct().Count() > 1);
    }

    [Fact]
    public void The_app_is_the_one_that_was_in_front_for_most_of_it()
    {
        _app = "Microsoft Excel";
        Every(10, 0, 1200);
        _app = null;
        Every(10, 1210, 1300);
        _app = "Notepad";
        _running = ["Notepad"];
        Every(10, 1310, 1900);
        Assert.Equal(("Microsoft Excel", null), (_told[^1].News.App, _told[^1].News.Tool));
    }

    [Theory]
    [InlineData("Mouse Jiggler", true)]
    [InlineData("AUTOCLICKER-3.0", true)]
    [InlineData("OP Auto Clicker", true)]
    [InlineData("Caffeine", true)]
    [InlineData("Microsoft Excel", false)]
    [InlineData("", false)]
    public void Only_a_known_tool_is_named(string name, bool isTool) => Assert.Equal(isTool ? name : null, InputTools.Find(["Google Chrome", name]));

    [Fact]
    public void The_list_of_tools_is_the_one_that_the_site_has()
    {
        var names = JsonNode.Parse(File.ReadAllText(Path.Combine(AppContext.BaseDirectory, "input-tools.json")))!["names"]!.Deserialize<string[]>()!;
        Assert.Equal(names, InputTools.Names);
    }

    // ---- at the service

    [Fact]
    public void What_the_helper_noticed_is_kept_in_server_time_with_its_last_end()
    {
        var (time, desk, kept) = NewLogs();
        var id = Guid.NewGuid();
        desk.Take(Asha, new SteadyNews(id, TimeSpan.FromSeconds(4), TimeSpan.FromMinutes(30), 30.04, SteadyKind.Moves, " Notepad ", "Mouse Jiggler"));
        time.Advance(TimeSpan.FromMinutes(5));
        desk.Take(Asha, new SteadyNews(id, TimeSpan.FromSeconds(4), TimeSpan.FromMinutes(35), 30.04, SteadyKind.Moves, "Notepad", null));
        var all = kept();
        var one = Assert.Single(all);
        Assert.Equal((id, Asha.Fingerprint, 30.0, SteadyKind.Moves, "Notepad"), (one.Id, one.Account, one.Gap, one.Input, one.App));
        Assert.Equal((Start.AddMinutes(60 - 30).AddSeconds(-4), Start.AddMinutes(65).AddSeconds(-4)), (one.From, one.To));
    }

    [Fact]
    public void What_began_in_Private_time_or_can_not_be_is_never_kept()
    {
        var (time, desk, kept) = NewLogs();
        var steady = new SteadyNews(Guid.NewGuid(), TimeSpan.FromSeconds(4), TimeSpan.FromMinutes(30), 30, SteadyKind.Moves, "Notepad", null);
        desk.Take(Asha, steady with { Took = TimeSpan.FromMinutes(29) });
        desk.Take(Asha, steady with { Took = TimeSpan.FromMinutes(1500) });
        desk.Take(Asha, steady with { Before = TimeSpan.FromHours(25) });
        desk.Take(Asha, steady with { Before = TimeSpan.FromSeconds(-9) });
        desk.Take(Asha, steady with { Gap = 0.4 });
        desk.Take(Asha, steady with { Gap = double.NaN });
        desk.Take(Asha, steady with { Id = Guid.Empty });
        Assert.Empty(kept());

        // The PC slept, and its end is told after that.
        time.Advance(TimeSpan.FromHours(2));
        desk.Take(Asha, steady with { Before = TimeSpan.FromHours(2) });
        Assert.Equal(Start.AddMinutes(60), Assert.Single(kept()).To);

        // It ended because Private time began.
        desk.SetPrivate(Asha, true);
        time.Advance(TimeSpan.FromSeconds(1));
        desk.Take(Asha, steady with { Id = Guid.NewGuid() });
        Assert.Equal(2, kept().Count);
        time.Advance(TimeSpan.FromMinutes(31));
        desk.Take(Asha, steady with { Id = Guid.NewGuid() });
        Assert.Equal(2, kept().Count);
    }

    private (FakeTimeProvider Time, LogDesk Desk, Func<List<SteadyInput>> Kept) NewLogs()
    {
        var time = new FakeTimeProvider(Start);
        var clock = new ServerClock(time);
        clock.Learn(Start);
        var outbox = new Outbox(_folder, Outbox.NewKey());
        var desk = new LogDesk(time, clock, outbox);

        // An employee's own PC: nothing of the whole PC is noted there, and this is.
        desk.SetFront(Asha, mayNote: false);
        time.Advance(TimeSpan.FromMinutes(60));
        return (time, desk, () => [.. outbox.Waiting().Select(n => outbox.Read(n)!.Logs!).Aggregate(new PcLogs(), (all, next) => all.With(next)).Steady ?? []]);
    }
}
