using System.Buffers.Binary;
using System.Text;
using DayDesk.Agent.Core;
using Microsoft.Extensions.Time.Testing;
using Xunit;

namespace DayDesk.Agent.Tests;

/// <summary>M5: when pictures and clips are made, how they are kept, and how they reach the file store.</summary>
public sealed class MediaTests : IDisposable
{
    private static readonly WindowsAccount Asha = WindowsAccount.Of(@"DEMO-PC-01\asha", "S-1-5-21-1-1-1-1001");
    private static readonly WindowsAccount Ravi = WindowsAccount.Of(@"DEMO-PC-01\ravi", "S-1-5-21-1-1-1-1002");
    private static readonly DateTimeOffset Start = new(2027, 1, 4, 4, 0, 0, TimeSpan.Zero);
    private static readonly AccountRules Every5 = new(Record: true, Screenshots: new ScreenshotRules(5, Blur: false));
    private static readonly AccountRules Blurred = new(Record: true, Screenshots: new ScreenshotRules(5, Blur: true));
    private static readonly AccountRules Off = new(Record: true);

    private readonly string _folder = Directory.CreateTempSubdirectory("daydesk-media-").FullName;
    private readonly byte[] _key = Outbox.NewKey();
    private readonly FakeTimeProvider _time = new(Start);
    private readonly ServerClock _clock;
    private readonly MediaBox _box;
    private readonly CaptureDesk _desk;
    private readonly StandInServer _server = new();

    public MediaTests()
    {
        _clock = new ServerClock(_time);
        _clock.Learn(Start);
        _box = new MediaBox(_folder, _key, leaveFree: 0);
        _desk = new CaptureDesk(_time, _clock, _box, later: TimeSpan.FromSeconds(40));
    }

    public void Dispose() => Directory.Delete(_folder, recursive: true);

    private static SignedIn At(WindowsAccount who, bool locked = false) => new(1, who, InFront: true, locked);

    private static byte[] WebP(int length = 5000)
    {
        var file = new byte[length];
        Random.Shared.NextBytes(file);
        "RIFF"u8.CopyTo(file);
        "WEBP"u8.CopyTo(file.AsSpan(8));
        return file;
    }

    private static TakenPicture Picture(ShotOrder order, int screen = 1) => new(order.Id, screen, order.Blur, WebP(), WebP(300));

    private AgentCommand[] _heard = [];
    private bool _isOnline = true;

    /// <summary>What a check-in brings while Asha is at the PC. The site says it again each minute.</summary>
    private void Hear(params AgentCommand[] commands)
    {
        _heard = commands;
        _desk.Follow(new Asked(commands, Asha, _time.GetTimestamp()));
    }

    /// <summary>Lives through some seconds. A helper with two screens brings each picture at once.</summary>
    private void Live(int seconds, WindowsAccount who, bool brings = true)
    {
        for (var i = 0; i < seconds; i++)
        {
            _time.Advance(TimeSpan.FromSeconds(1));
            if (_time.GetUtcNow().Second == 30 && _isOnline)
            {
                Hear(_heard);
            }

            _desk.Tick();
            if (brings && _desk.OrdersFor(who).Shot is { } order)
            {
                foreach (var screen in order.Screen == 0 ? new[] { 1, 2 } : [order.Screen])
                {
                    _desk.Take(who, Picture(order, screen));
                }
            }
        }
    }

    private MediaSender Sender() => new(_server, _box, _time, _ => StandInServer.IssuedKey);

    private MediaItem Keep(DateTimeOffset at, ShotReason reason = ShotReason.Schedule, int size = 5000)
    {
        var item = new MediaItem(Guid.NewGuid(), MediaKind.Screenshot, at, Asha.Fingerprint, 1, 0, Reason: reason);
        _box.PutShot(item, WebP(size), WebP(300));
        return _box.Waiting().Single(i => i.Id == item.Id);
    }

    private static string Text(Stream file)
    {
        using var reader = new StreamReader(file, Encoding.Latin1);
        return reader.ReadToEnd();
    }

    // ---- the text on a picture (M13)

    [Theory]
    [InlineData(false, "Invoice 12\n\u0001Invoice 12\nTotal", "Invoice 12\nTotal")]
    [InlineData(false, null, null)]
    [InlineData(true, "Invoice 12", null)]
    public void The_text_of_a_picture_is_kept_but_never_that_of_a_blurred_one(bool blur, string? read, string? kept)
    {
        _desk.SetFront(At(Asha), blur ? Blurred : Every5);
        Live(1, Asha, brings: false);
        var order = _desk.OrdersFor(Asha).Shot!;
        _desk.Take(Asha, Picture(order) with { Text = read });
        Assert.Equal(kept, _box.TextOf(_box.Waiting().Single()));
    }

    // ---- when

    [Fact]
    public void A_picture_of_each_screen_is_taken_at_the_set_frequency()
    {
        _desk.SetFront(At(Asha), Every5);
        Live(3600, Asha);

        var shots = _box.Waiting();
        Assert.Equal(26, shots.Count);
        var times = shots.Where(s => s.Screen == 1).Select(s => s.At).Order().ToList();
        Assert.Equal((Start.AddSeconds(1), Start.AddSeconds(40)), (times[0], times[1]));
        Assert.All(times.Skip(1).Zip(times.Skip(2)), two => Assert.Equal(TimeSpan.FromMinutes(5), two.Second - two.First));
        Assert.Equal(times, shots.Where(s => s.Screen == 2).Select(s => s.At).Order());
        Assert.All(shots, s => Assert.Equal((Asha.Fingerprint, ShotReason.Schedule, false), (s.Account, s.Reason, s.Blurred)));
    }

    [Fact]
    public void Nothing_is_taken_of_a_locked_screen_or_when_screenshots_are_off_or_nobody_may_be_recorded()
    {
        _desk.SetFront(At(Asha, locked: true), Every5);
        Live(700, Asha);
        _desk.SetFront(At(Asha), Off);
        Live(700, Asha);
        _desk.SetFront(At(Asha), null);
        Live(700, Asha);
        _desk.SetFront(null, null);
        Live(700, Asha);

        Assert.Empty(_box.Waiting());
    }

    [Fact]
    public void Someone_who_comes_back_has_their_picture_then_and_one_for_each_stretch_only()
    {
        _desk.SetFront(At(Asha), Every5 with { Screenshots = new ScreenshotRules(60, false) });
        Live(10, Asha);
        for (var i = 0; i < 20; i++)
        {
            _desk.SetFront(At(Asha, locked: true), Every5);
            Live(10, Asha);
            _desk.SetFront(At(Asha), Every5 with { Screenshots = new ScreenshotRules(60, false) });
            Live(10, Asha);
        }

        Assert.Equal(2, _box.Waiting().Count(s => s.Screen == 1));
    }

    [Fact]
    public void What_a_helper_brings_without_an_order_counts_for_nothing()
    {
        _desk.SetFront(At(Asha), Blurred);
        _time.Advance(TimeSpan.FromSeconds(1));
        _desk.Tick();
        var order = _desk.OrdersFor(Asha).Shot!;
        Assert.Null(_desk.OrdersFor(Ravi).Shot);

        _desk.Take(Ravi, Picture(order));
        _desk.Take(Asha, Picture(order with { Id = Guid.NewGuid() }));
        _desk.Take(Asha, Picture(order) with { Blurred = false });
        _desk.Take(Asha, Picture(order) with { Picture = new byte[5000] });
        _desk.Take(Asha, Picture(order) with { Picture = WebP(800_000) });
        _desk.Take(Asha, Picture(order, screen: 17));
        Assert.Empty(_box.Waiting());

        _desk.Take(Asha, Picture(order));
        _desk.Take(Asha, Picture(order)); // The same screen again.
        Assert.True(Assert.Single(_box.Waiting()).Blurred);
    }

    [Fact]
    public void A_picture_that_was_ordered_before_the_blur_came_on_isnt_kept()
    {
        _desk.SetFront(At(Asha), Every5);
        Live(1, Asha, brings: false);
        var order = _desk.OrdersFor(Asha).Shot!;
        _desk.SetFront(At(Asha), Blurred);
        _desk.Take(Asha, Picture(order));

        Assert.Empty(_box.Waiting());
    }

    [Fact]
    public void A_screenshot_that_was_asked_for_has_the_id_of_its_command_and_is_taken_once()
    {
        var command = new AgentCommand(AgentCommand.CaptureNow, Guid.NewGuid(), Screen: 2);
        _desk.SetFront(At(Asha), Every5);
        Live(30, Asha);
        Hear(command, new AgentCommand("something_new", Guid.NewGuid()));
        Live(30, Asha, brings: false); // The first time nothing comes, so it is tried again.
        Live(30, Asha);

        Assert.Single(_box.Waiting(), s => s.Reason == ShotReason.OnDemand);
        var shot = _box.Waiting()[0]; // It goes before the others.
        Assert.Equal((command.Id, 2, ShotReason.OnDemand), (shot.Id, shot.Screen, shot.Reason));
        _box.Remove(shot.Id);
        Live(60, Asha);
        Assert.DoesNotContain(_box.Waiting(), s => s.Id == command.Id);
    }

    [Fact]
    public void Each_try_for_a_picture_is_a_new_order_so_that_the_helper_doesnt_take_it_for_the_last_one()
    {
        var command = new AgentCommand(AgentCommand.CaptureNow, Guid.NewGuid(), Screen: 1);
        _desk.SetFront(At(Asha), Every5);
        Live(30, Asha);
        Hear(command);
        var orders = new HashSet<Guid>();
        for (var i = 0; i < 30; i++)
        {
            Live(1, Asha, brings: false);
            orders.Add(_desk.OrdersFor(Asha).Shot!.Id);
        }

        Assert.InRange(orders.Count, 3, 5);
        _desk.PictureFailed("Win32Exception\nfaked line");
        Assert.Equal("no picture could be taken: Win32Exceptionfaked line", _desk.Problem);
        Live(1, Asha);
        Assert.Equal(command.Id, _box.Waiting()[0].Id);
    }

    [Fact]
    public void A_scheduled_picture_has_its_turn_after_one_that_was_asked_for()
    {
        _desk.SetFront(At(Asha), Every5);
        Live(1, Asha, brings: false);
        Hear(new AgentCommand(AgentCommand.CaptureNow, Guid.NewGuid(), Screen: 1));
        Live(5, Asha);
        Assert.Equal([ShotReason.OnDemand, ShotReason.Schedule, ShotReason.Schedule], _box.Waiting().Select(i => i.Reason));
    }

    /// <summary>The site asked for Asha. Without internet it can't say that this is over.</summary>
    [Fact]
    public void What_was_asked_for_is_for_that_person_only_and_not_for_hours_later()
    {
        Hear(_record, new AgentCommand(AgentCommand.CaptureNow, Guid.NewGuid(), Screen: 1));
        _desk.SetFront(At(Ravi), Every5);
        Live(10, Ravi);
        Assert.Null(_desk.OrdersFor(Ravi).Clip);
        Assert.All(_box.Waiting(), i => Assert.Equal(ShotReason.Schedule, i.Reason));

        _desk.SetFront(At(Asha, locked: true), Every5);
        _isOnline = false;
        Live(180, Asha);
        _desk.SetFront(At(Asha), Every5);
        Live(10, Asha);
        Assert.Null(_desk.OrdersFor(Asha).Clip);
        Assert.All(_box.Waiting(), i => Assert.Equal(ShotReason.Schedule, i.Reason));
    }

    // ---- clips

    private readonly AgentCommand _record = new(AgentCommand.Record, Guid.NewGuid(), Screen: 1, Seconds: 120);

    private ClipOrder Begin(AccountRules? rules = null)
    {
        _desk.SetFront(At(Asha), rules ?? Every5);
        Hear(_record);
        Live(1, Asha);
        var order = _desk.OrdersFor(Asha).Clip!;
        _desk.Take(Asha, new ClipNews(order.Id, Began: true));
        return order;
    }

    private void Bring(int seconds, params string[] pieces)
    {
        for (var i = 0; i < pieces.Length; i++)
        {
            _desk.Take(Asha, new ClipNews(_record.Id, Number: i, Bytes: Encoding.Latin1.GetBytes(pieces[i]), IsLast: i == pieces.Length - 1, Seconds: seconds));
        }
    }

    private MediaItem? TheClip() => _box.Waiting().SingleOrDefault(i => i.Kind == MediaKind.Clip);

    [Fact]
    public void A_clip_is_kept_with_its_start_its_length_and_its_command()
    {
        Assert.Equal(new ClipOrder(_record.Id, 1, 120, Blur: false), Begin());
        var began = _time.GetUtcNow();
        Live(120, Asha);
        Bring(120, "one", "two", "three");

        var clip = TheClip()!;
        Assert.Equal((_record.Id, began, 120, 1, 11L, Asha.Fingerprint), (clip.Id, clip.At, clip.Seconds, clip.Screen, clip.Bytes, clip.Account));
        Assert.Equal("onetwothree", Text(_box.Open(clip)!));
        Live(5, Asha);
        Assert.Null(_desk.OrdersFor(Asha).Clip); // It isn't made a second time.
    }

    [Fact]
    public void A_clip_gets_longer_and_shorter_and_ends_when_it_is_told_to()
    {
        Begin();
        Hear(_record with { Seconds = 240 });
        Live(1, Asha);
        Assert.Equal(240, _desk.OrdersFor(Asha).Clip!.Seconds);
        Live(30, Asha);
        Hear(_record with { Stop = true });
        Live(1, Asha);
        Assert.Null(_desk.OrdersFor(Asha).Clip);
        Live(3, Asha);
        Bring(500, "all"); // It can't be longer than the time that went by.

        Assert.InRange(TheClip()!.Seconds, 31, 34);
    }

    [Theory]
    [InlineData("another account")]
    [InlineData("locked")]
    [InlineData("off")]
    [InlineData("blur")]
    public void A_clip_ends_when_it_may_not_go_on_and_what_there_is_counts(string why)
    {
        Begin();
        Live(20, Asha);
        _ = why switch
        {
            "another account" => Set(At(Ravi), Every5),
            "locked" => Set(At(Asha, locked: true), Every5),
            "off" => Set(At(Asha), Off),
            _ => Set(At(Asha), Blurred),
        };
        Live(1, Ravi);
        Assert.Equal((null, null), (_desk.OrdersFor(Asha).Clip, _desk.OrdersFor(Ravi).Clip));
        Bring(20, "all");
        Assert.Equal(20, TheClip()!.Seconds);

        bool Set(SignedIn who, AccountRules rules)
        {
            _desk.SetFront(who, rules);
            return true;
        }
    }

    [Fact]
    public void No_clip_is_made_when_screenshots_are_off_and_a_blurred_one_when_they_are_blurred()
    {
        _desk.SetFront(At(Asha), Off);
        Hear(_record);
        Live(5, Asha);
        Assert.Null(_desk.OrdersFor(Asha).Clip);

        Assert.True(Begin(Blurred).Blur);
    }

    /// <summary>One check-in can bring both. What it says about blur counts at once, not only at the next look at who is in front.</summary>
    [Fact]
    public void A_command_never_goes_by_older_settings_than_those_it_came_with()
    {
        _desk.SetFront(At(Asha), Every5);
        _desk.Follow(
            new Asked([_record, new AgentCommand(AgentCommand.CaptureNow, Guid.NewGuid(), Screen: 1)], Asha, _time.GetTimestamp()),
            person => person.Account == Asha ? Blurred : null);
        _time.Advance(TimeSpan.FromSeconds(1));
        Assert.True(_desk.Tick());
        Assert.Equal((true, true), (_desk.OrdersFor(Asha).Clip!.Blur, _desk.OrdersFor(Asha).Shot!.Blur));

        _desk.Follow(new Asked([_record], Asha, _time.GetTimestamp()), _ => null);
        Assert.Equal((null, null), _desk.OrdersFor(Asha));
    }

    [Theory]
    [InlineData("locked")]
    [InlineData("stopped")]
    public void A_clip_that_is_over_before_it_began_isnt_made_whatever_the_helper_brings(string why)
    {
        _desk.SetFront(At(Asha), Every5);
        Hear(_record);
        Live(2, Asha);
        if (why == "locked")
        {
            _desk.SetFront(At(Asha, locked: true), Every5);
        }
        else
        {
            Hear(_record with { Stop = true });
        }

        Live(2, Asha);
        _desk.Take(Asha, new ClipNews(_record.Id, Began: true));
        Bring(1, "a picture");
        _desk.SetFront(At(Asha), Every5);
        Live(2, Asha);
        Assert.Equal((null, null), (TheClip(), _desk.OrdersFor(Asha).Clip));
    }

    [Fact]
    public void A_helper_that_begins_no_clip_gets_a_new_start_once()
    {
        _desk.SetFront(At(Asha), Every5);
        Hear(_record);
        Live(20, Asha);
        Assert.False(_desk.IsStuck(Asha));
        Live(20, Asha);
        Assert.False(_desk.IsStuck(Ravi));
        Assert.True(_desk.IsStuck(Asha));
        Assert.False(_desk.IsStuck(Asha));
    }

    [Fact]
    public void A_clip_that_cant_be_made_isnt_tried_again_and_the_log_says_why_in_one_line()
    {
        _desk.SetFront(At(Asha), Every5);
        Hear(_record);
        Live(2, Asha);
        var order = _desk.OrdersFor(Asha).Clip!;
        _desk.Take(Asha, new ClipNews(order.Id, Failed: true, Problem: "No encoder\r\nfaked line " + new string('x', 500)));
        Live(60, Asha);
        Assert.Null(_desk.OrdersFor(Asha).Clip);
        Assert.StartsWith("no clip could be made: No encoderfaked line xxx", _desk.Problem, StringComparison.Ordinal);
        Assert.InRange(_desk.Problem!.Length, 1, 150);
    }

    [Fact]
    public void One_that_is_stopped_before_it_began_isnt_made_and_a_second_one_waits_for_the_first()
    {
        var second = _record with { Id = Guid.NewGuid() };
        var never = _record with { Id = Guid.NewGuid(), Stop = true };
        _desk.SetFront(At(Asha), Every5);
        Hear(never, _record, second);
        Live(1, Asha);
        Assert.Equal(_record.Id, _desk.OrdersFor(Asha).Clip!.Id);
        _desk.Take(Asha, new ClipNews(_record.Id, Began: true));
        Live(30, Asha);
        Bring(30, "all");
        Hear(never with { Stop = false }, second);
        Live(1, Asha);

        Assert.Equal(second.Id, _desk.OrdersFor(Asha).Clip!.Id);
    }

    [Fact]
    public void A_clip_in_the_wrong_order_or_of_a_helper_that_ended_leaves_nothing_behind()
    {
        Begin();
        Live(10, Asha);
        _desk.Take(Asha, new ClipNews(_record.Id, Number: 0, Bytes: [1]));
        _desk.Take(Asha, new ClipNews(_record.Id, Number: 2, Bytes: [3], IsLast: true, Seconds: 5));
        Assert.NotNull(_desk.Problem);
        _box.Clear();
        Assert.Null(TheClip());

        var other = _record with { Id = Guid.NewGuid() };
        Hear(other);
        Live(1, Asha);
        _desk.Take(Asha, new ClipNews(other.Id, Began: true));
        _desk.Take(Asha, new ClipNews(other.Id, Number: 0, Bytes: [1]));
        _desk.HelperEnded(Asha);
        Assert.DoesNotContain(Directory.GetFiles(_folder), f => f.EndsWith(".whole", StringComparison.Ordinal) && f.Contains($"{other.Id:N}", StringComparison.Ordinal));
        Assert.Null(TheClip());
    }

    // ---- on the PC

    // ---- what rules ask for (M17)

    private static RuleCapture Of(RuleDo what, string? after = "part") => new(Asha, Guid.NewGuid(), what, after);

    private List<MediaItem> OfRule(Guid fire) => [.. _box.Waiting().Where(i => i.Fire == fire)];

    [Fact]
    public void A_rule_has_one_picture_of_each_screen_or_one_each_minute()
    {
        _desk.SetFront(At(Asha), Every5);
        Live(10, Asha);
        var (one, more) = (Of(new RuleDo(Screenshot: true)), Of(new RuleDo(Screenshots: 3), after: null));
        _desk.Ask(one);
        _desk.Ask(more);
        Live(600, Asha);
        var first = OfRule(one.Fire);
        Assert.Equal([1, 2], first.Select(s => s.Screen));
        Assert.All(first, s => Assert.Equal((ShotReason.Rule, "part"), (s.Reason, s.After)));
        Assert.InRange(first[0].At, Start.AddSeconds(11), Start.AddSeconds(12));
        var others = OfRule(more.Fire);
        Assert.Equal((6, null), (others.Count, others[0].After));
        Assert.True(others[^1].At - others[0].At is { TotalSeconds: >= 110 and <= 130 });

        // The scheduled ones go on as before.
        Assert.Equal(6, _box.Waiting().Count(i => i.Reason == ShotReason.Schedule));
    }

    [Fact]
    public void A_picture_for_a_rule_that_doesnt_come_is_tried_again_and_only_of_that_person()
    {
        _desk.SetFront(At(Asha), Every5);
        Live(10, Asha);
        var ask = Of(new RuleDo(Screenshot: true));
        _desk.Ask(ask);
        Live(25, Asha, brings: false);
        Live(1, Asha);
        Assert.Equal(2, OfRule(ask.Fire).Count);

        var late = Of(new RuleDo(Screenshots: 2, Record: 1));
        _desk.SetFront(At(Ravi), Every5);
        _desk.Ask(late);
        Live(300, Ravi);
        _desk.SetFront(At(Asha), Every5);
        Live(60, Asha);
        Assert.Empty(OfRule(late.Fire));
        Assert.Null(_desk.OrdersFor(Asha).Clip);
    }

    [Fact]
    public void A_picture_that_was_asked_for_and_that_of_a_rule_come_one_after_the_other()
    {
        _desk.SetFront(At(Asha), Every5);
        Live(10, Asha);
        var command = new AgentCommand(AgentCommand.CaptureNow, Guid.NewGuid(), Screen: 1);
        var ask = Of(new RuleDo(Screenshot: true));
        _desk.Ask(ask);
        Hear(command);
        var orders = new List<ShotOrder>();
        for (var i = 0; i < 20; i++)
        {
            // The helper takes 3 seconds for each.
            Live(1, Asha, brings: false);
            if (_desk.OrdersFor(Asha).Shot is { } order && orders.LastOrDefault() != order)
            {
                orders.Add(order);
            }

            if (i % 3 == 2 && orders.LastOrDefault() is { } old)
            {
                _desk.Take(Asha, new TakenPicture(old.Id, 1, false, WebP(), WebP(500)));
            }
        }

        Assert.InRange(orders.Count, 2, 3);
        Assert.Single(_box.Waiting(), i => i.Id == command.Id);
        Assert.Single(OfRule(ask.Fire));
    }

    [Theory]
    [InlineData("off")]
    [InlineData("Private time")]
    public void A_rule_takes_nothing_where_nothing_may_be_taken(string why)
    {
        _desk.SetFront(At(Asha), why == "off" ? Off : Every5);
        _desk.Ask(Of(new RuleDo(Screenshots: 5, Record: 2)));
        if (why != "off")
        {
            _desk.Forget(Asha);
        }

        Live(10, Asha);
        _desk.SetFront(At(Asha), Every5);
        Live(100, Asha, brings: why == "off");
        Assert.Null(_desk.OrdersFor(Asha).Clip);
        Assert.DoesNotContain(_box.Waiting(), i => i.Reason == ShotReason.Rule && why != "off");
    }

    [Fact]
    public void A_clip_for_a_rule_has_an_id_of_its_own_and_the_screen_that_the_helper_names()
    {
        _desk.SetFront(At(Asha), Every5);
        var ask = Of(new RuleDo(Record: 2));
        _desk.Ask(ask);
        Live(1, Asha);
        var order = _desk.OrdersFor(Asha).Clip!;
        Assert.Equal((0, 120), (order.Screen, order.Seconds));
        Assert.NotEqual(ask.Fire, order.Id);
        _desk.Take(Asha, new ClipNews(order.Id, Began: true, Screen: 2));
        Live(120, Asha);
        _desk.Take(Asha, new ClipNews(order.Id, Bytes: [1, 2], IsLast: true, Seconds: 120));
        var clip = Assert.Single(OfRule(ask.Fire), i => i.Kind == MediaKind.Clip);
        Assert.Equal((2, 120, ShotReason.Rule, "part"), (clip.Screen, clip.Seconds, clip.Reason, clip.After));
        Live(30, Asha);
        Assert.Null(_desk.OrdersFor(Asha).Clip);
    }

    [Theory]
    [InlineData(200, 40, 30, 90)]
    [InlineData(200, 12, 12, 72)]
    [InlineData(200, 0, 0, 60)]
    public void A_clip_about_words_begins_half_a_minute_before_them_when_there_are_pictures(int after, int held, int before, int seconds)
    {
        _desk.SetFront(At(Asha), Every5);
        Live(after, Asha);
        var ask = Of(new RuleDo(Record: 1)) with { Before = 30 };
        _desk.Ask(ask);
        Live(1, Asha);
        var order = _desk.OrdersFor(Asha).Clip!;
        Assert.Equal((60, 30), (order.Seconds, order.Before));
        var began = _time.GetUtcNow();
        _desk.Take(Asha, new ClipNews(order.Id, Began: true, Screen: 1, Before: held));
        Live(60, Asha);
        _desk.Take(Asha, new ClipNews(order.Id, Bytes: [1, 2], IsLast: true, Seconds: 60 + before));
        var clip = Assert.Single(OfRule(ask.Fire), i => i.Kind == MediaKind.Clip);
        Assert.Equal((began.AddSeconds(-before), seconds), (clip.At, clip.Seconds));
    }

    [Fact]
    public void Nothing_from_the_minute_in_which_this_person_came_or_screenshots_began_opens_a_clip()
    {
        // The site refuses a clip that touches a minute of someone else, or of Private time.
        _desk.SetFront(At(Ravi), Every5);
        Live(100, Ravi);
        _desk.SetFront(At(Asha), Off);
        Live(100, Asha);
        _desk.SetFront(At(Asha), Every5);
        var came = _time.GetUtcNow();
        var whole = 60 - came.Second;
        Live(whole + 9, Asha);
        _desk.Ask(Of(new RuleDo(Record: 1)) with { Before = 30 });
        Live(1, Asha);
        Assert.Equal(10, _desk.OrdersFor(Asha).Clip!.Before);

        _desk.SetFront(At(Ravi), Every5);
        Live(1, Ravi);
        _desk.SetFront(At(Ravi), Every5);
        _desk.Ask(new RuleCapture(Ravi, Guid.NewGuid(), new RuleDo(Record: 1), null, Before: 30));
        Live(1, Ravi);
        Assert.Equal(0, _desk.OrdersFor(Ravi).Clip?.Before ?? 0);
    }

    [Theory]
    [InlineData(40, true)]
    [InlineData(110, false)]
    public void A_clip_for_a_rule_waits_for_the_one_before_it_as_long_as_the_site_takes_it(int seconds, bool isMade)
    {
        Begin();
        _desk.Ask(Of(new RuleDo(Record: 1)));
        Live(seconds, Asha);
        Hear(_record with { Stop = true });
        Live(1, Asha);
        Bring(seconds, "all");
        Live(2, Asha);
        Assert.Equal(isMade, _desk.OrdersFor(Asha).Clip is not null);
    }

    [Fact]
    public async Task What_a_rule_asked_for_names_the_fire_and_goes_after_it()
    {
        _desk.SetFront(At(Asha), Every5);
        var ask = Of(new RuleDo(Screenshot: true, Record: 1));
        _desk.Ask(ask);
        Live(1, Asha);
        var order = _desk.OrdersFor(Asha).Clip!;
        _desk.Take(Asha, new ClipNews(order.Id, Began: true, Screen: 1));
        Live(60, Asha);
        _desk.Take(Asha, new ClipNews(order.Id, Bytes: [1, 2], IsLast: true, Seconds: 60));
        Assert.Equal(3, OfRule(ask.Fire).Count);
        var waits = true;
        var sender = new MediaSender(_server, _box, _time, _ => StandInServer.IssuedKey, part => part == "part" && waits);
        await sender.RunOnceAsync(CancellationToken.None);
        Assert.Equal(3, _box.Waiting().Count);
        waits = false;
        await sender.RunOnceAsync(CancellationToken.None);
        Assert.Empty(_box.Waiting());
        Assert.Equal(2, _server.LinksAsked.OfType<UploadLinkRequest>().Count(r => r.Fire == ask.Fire && r.Reason == ShotReason.Rule));
        Assert.Equal(ask.Fire, Assert.Single(_server.LinksAsked.OfType<ClipLinkRequest>()).Fire);
    }

    [Fact]
    public void What_waits_can_only_be_read_with_the_programs_key_and_only_whole()
    {
        var item = Keep(Start);
        var again = new MediaBox(_folder, _key, leaveFree: 0);
        Assert.Equal(item, Assert.Single(again.Waiting()));
        Assert.StartsWith("RIFF", Text(again.Open(item)!), StringComparison.Ordinal);
        Assert.All(Directory.GetFiles(_folder), f => Assert.DoesNotContain("RIFF", File.ReadAllText(f, Encoding.Latin1), StringComparison.Ordinal));

        var whole = Directory.GetFiles(_folder, "*.whole").Single();
        var bytes = File.ReadAllBytes(whole);
        bytes[^1] ^= 1;
        File.WriteAllBytes(whole, bytes);
        Assert.Throws<InvalidDataException>(() => Text(again.Open(item)!));

        Assert.Empty(new MediaBox(_folder, Outbox.NewKey(), leaveFree: 0).Waiting());
        Assert.Empty(Directory.GetFiles(_folder)); // What nobody can read any more goes away.
    }

    [Fact]
    public void A_large_file_is_the_same_after_it_was_sealed_and_cant_be_cut_short()
    {
        var path = Path.Combine(_folder, "large");
        var bytes = new byte[(3 << 20) + 17];
        Random.Shared.NextBytes(bytes);
        using (var writer = new SealedWriter(path, _key, "large"))
        {
            foreach (var piece in bytes.Chunk(700_001))
            {
                writer.Append(piece);
            }

            writer.Finish();
        }

        using (var reader = new SealedReader(path, _key, "large", bytes.Length))
        {
            using var copy = new MemoryStream();
            reader.CopyTo(copy);
            Assert.True(copy.ToArray().AsSpan().SequenceEqual(bytes));
        }

        var file = File.ReadAllBytes(path);
        File.WriteAllBytes(path, file[..((1 << 20) + 32)]); // Exactly after the first piece.
        using var cut = new SealedReader(path, _key, "large", bytes.Length);
        Assert.Throws<InvalidDataException>(() => cut.CopyTo(Stream.Null));
    }

    [Fact]
    public void When_there_is_no_room_the_oldest_screenshots_go_first()
    {
        var box = new MediaBox(Path.Combine(_folder, "small"), _key, most: 300_000_000, leaveFree: 1000, free: () => 1_000_000_000);
        MediaItem Put(int minute, MediaKind kind)
        {
            var item = new MediaItem(Guid.NewGuid(), kind, Start.AddMinutes(minute), Asha.Fingerprint, 1, 0);
            if (kind == MediaKind.Clip)
            {
                using var clip = box.StartClip(item.Id, 10);
                clip.Append(new byte[1000]);
                clip.Finish(item);
            }
            else
            {
                box.PutShot(item, new byte[60_000_000], new byte[10]);
            }

            return item;
        }

        var clip = Put(0, MediaKind.Clip);
        var shots = Enumerable.Range(1, 5).Select(i => Put(i, MediaKind.Screenshot).Id).ToList();
        Assert.Equal(shots.Skip(1).Prepend(clip.Id), box.Waiting().Select(i => i.Id));

        var full = new MediaBox(Path.Combine(_folder, "full"), _key, leaveFree: 1000, free: () => 900);
        Assert.Throws<IOException>(() => full.PutShot(clip with { Kind = MediaKind.Screenshot }, new byte[10], new byte[10]));
    }

    [Fact]
    public void When_deleting_wouldnt_help_nothing_is_deleted()
    {
        var free = 10_000L;
        var box = new MediaBox(Path.Combine(_folder, "filled"), _key, leaveFree: 5000, free: () => free);
        MediaItem Shot() => new(Guid.NewGuid(), MediaKind.Screenshot, Start, Asha.Fingerprint, 1, 0);
        for (var i = 0; i < 5; i++)
        {
            box.PutShot(Shot(), new byte[100], new byte[10]);
        }

        free = 1000;
        Assert.Throws<IOException>(() => box.PutShot(Shot(), new byte[100], new byte[10]));
        Assert.Throws<IOException>(() => box.StartClip(Guid.NewGuid(), 60));
        Assert.Equal(5, box.Waiting().Count);
    }

    [Fact]
    public void What_couldnt_be_written_whole_or_deleted_is_swept_away_but_not_what_is_being_written()
    {
        var kept = Keep(Start);
        var half = new MediaItem(Guid.NewGuid(), MediaKind.Screenshot, Start, Asha.Fingerprint, 1, 0);
        Directory.CreateDirectory(Path.Combine(_folder, $"{half.Id:N}.small")); // Nothing can be written there.
        Assert.ThrowsAny<Exception>(() => _box.PutShot(half, WebP(), WebP(300)));
        Assert.DoesNotContain(Directory.GetFiles(_folder), f => f.Contains($"{half.Id:N}", StringComparison.Ordinal));

        File.WriteAllText(Path.Combine(_folder, $"{Guid.NewGuid():N}.whole"), "left over");
        using var clip = _box.StartClip(Guid.NewGuid(), 10);
        clip.Append(new byte[10]);
        _box.Clean(Start);
        Assert.Equal(4, Directory.GetFiles(_folder).Length); // Three of the picture and the clip.
        Assert.Equal(kept, Assert.Single(_box.Waiting()));
    }

    [Fact]
    public void After_a_week_nothing_is_left()
    {
        Keep(Start);
        Keep(Start.AddDays(2));
        _box.Clean(Start.AddDays(8));
        Assert.Single(_box.Waiting());
    }

    [Fact]
    public void A_guessed_time_is_put_right_before_anything_is_sent()
    {
        var clock = new ServerClock(_time);
        var desk = new CaptureDesk(_time, clock, _box);
        desk.SetFront(At(Asha), Every5);
        _time.Advance(TimeSpan.FromSeconds(1));
        desk.Tick();
        desk.Take(Asha, Picture(desk.OrdersFor(Asha).Shot!));
        Assert.Empty(_box.Waiting());

        clock.Learn(_time.GetUtcNow().AddMinutes(-17));
        desk.Tick();
        Assert.Equal(Start.AddSeconds(1).AddMinutes(-17), Assert.Single(_box.Waiting()).At);
    }

    // ---- to the file store

    [Fact]
    public async Task Pictures_go_with_their_small_copies_what_was_asked_for_first_and_then_the_oldest()
    {
        var second = Keep(Start.AddMinutes(2));
        var first = Keep(Start.AddMinutes(1));
        var asked = Keep(Start.AddMinutes(3), ShotReason.OnDemand);
        await Sender().RunOnceAsync(CancellationToken.None);

        Assert.Equal([asked.Id, first.Id, second.Id], _server.MediaThere);
        Assert.Equal(new UploadLinkRequest(first.Id, MediaKind.Screenshot, first.At, Asha.Fingerprint, 1, 5000, 300, false, ShotReason.Schedule), _server.LinksAsked[1]);
        Assert.Equal(("image/webp", 5000), (_server.Files[$"{first.Id}/picture"].Type, _server.Files[$"{first.Id}/picture"].Bytes.Length));
        Assert.Equal(300, _server.Files[$"{first.Id}/small"].Bytes.Length);
        Assert.Empty(Directory.GetFiles(_folder));
    }

    [Fact]
    public async Task A_clip_goes_the_same_way()
    {
        Begin();
        Live(60, Asha, brings: false);
        Bring(60, "a clip");
        await Sender().RunOnceAsync(CancellationToken.None);

        Assert.Equal("video/mp4", _server.Files[$"{_record.Id}/clip"].Type);
        Assert.Contains(_record.Id, _server.MediaThere);
    }

    [Fact]
    public async Task What_couldnt_be_sent_stays_and_goes_later()
    {
        var item = Keep(Start);
        var sender = Sender();
        _server.IsOnline = false;
        Assert.Equal(TimeSpan.FromSeconds(10), await sender.RunOnceAsync(CancellationToken.None));
        _time.Advance(TimeSpan.FromSeconds(10));
        Assert.Equal(TimeSpan.FromSeconds(20), await sender.RunOnceAsync(CancellationToken.None));
        _time.Advance(TimeSpan.FromSeconds(20));
        _server.IsOnline = true;
        _server.IsBusy = true;
        Assert.Equal(TimeSpan.FromMinutes(10), await sender.RunOnceAsync(CancellationToken.None));
        _server.IsBusy = false;
        _time.Advance(TimeSpan.FromMinutes(9));
        var asked = _server.LinksAsked.Count;
        Assert.Equal(TimeSpan.FromMinutes(1), await sender.RunOnceAsync(CancellationToken.None));
        Assert.Equal(asked, _server.LinksAsked.Count);
        _time.Advance(TimeSpan.FromMinutes(1));
        _server.LinksHaveEnded = true;
        await sender.RunOnceAsync(CancellationToken.None);
        Assert.Equal(item, Assert.Single(_box.Waiting()));

        _time.Advance(TimeSpan.FromMinutes(1));
        _server.LinksHaveEnded = false;
        _server.GaveUp = true; // The site waited for a day. It is sent again from the start.
        await sender.RunOnceAsync(CancellationToken.None);
        Assert.Equal([item.Id], _server.MediaThere);
        Assert.Empty(_box.Waiting());
    }

    [Fact]
    public async Task One_that_never_gets_there_holds_up_no_other()
    {
        var never = Keep(Start, ShotReason.OnDemand);
        var others = Enumerable.Range(1, 10).Select(i => Keep(Start.AddMinutes(i)).Id).ToList();
        _server.NeverGetsThere.Add(never.Id);
        var sender = Sender();
        for (var minute = 0; minute < 600; minute++)
        {
            await sender.RunOnceAsync(CancellationToken.None);
            _time.Advance(TimeSpan.FromMinutes(1));
        }

        Assert.Equal(others, _server.MediaThere);
        Assert.InRange(_server.Puts - 20, 10, 20); // It is still tried, but less and less often.
    }

    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task When_the_store_takes_nothing_it_isnt_asked_for_each_picture(bool isDown)
    {
        for (var i = 0; i < 50; i++)
        {
            Keep(Start.AddSeconds(i));
        }

        (_server.StoreIsDown, _server.LinksHaveEnded) = (isDown, !isDown);
        var sender = Sender();
        Assert.Equal(TimeSpan.FromSeconds(10), await sender.RunOnceAsync(CancellationToken.None));
        Assert.InRange(_server.LinksAsked.Count, 3, 6);
        for (var second = 0; second < 3600; second++)
        {
            _time.Advance(TimeSpan.FromSeconds(1));
            await sender.RunOnceAsync(CancellationToken.None);
        }

        Assert.InRange(_server.LinksAsked.Count, 10, 80);
        (_server.StoreIsDown, _server.LinksHaveEnded) = (false, false);
        for (var minute = 0; minute < 90; minute++)
        {
            _time.Advance(TimeSpan.FromMinutes(1));
            await sender.RunOnceAsync(CancellationToken.None);
        }

        Assert.Equal(50, _server.MediaThere.Count);
    }

    [Fact]
    public async Task What_the_site_never_takes_is_deleted_and_blocks_nothing()
    {
        var never = Keep(Start);
        var good = Keep(Start.AddMinutes(1));
        _server.NeverTakes = never.Id;
        var sender = Sender();
        await sender.RunOnceAsync(CancellationToken.None);

        Assert.Equal([good.Id], _server.MediaThere);
        Assert.Equal(1, sender.Refused);
        Assert.Empty(_box.Waiting());
    }

    [Fact]
    public async Task A_damaged_picture_is_deleted_and_blocks_nothing()
    {
        Keep(Start);
        File.WriteAllBytes(Directory.GetFiles(_folder, "*.whole").Single(), new byte[100]);
        var good = Keep(Start.AddMinutes(1));
        await Sender().RunOnceAsync(CancellationToken.None);

        Assert.Equal([good.Id], _server.MediaThere);
        Assert.Empty(Directory.GetFiles(_folder));
    }

    /// <summary>The program is about to go, and what isn't sent now is lost.</summary>
    [Fact]
    public async Task In_a_hurry_it_tries_again_at_once_but_a_busy_site_is_left_alone()
    {
        Keep(Start);
        _server.HasNoStore = true;
        var sender = Sender();
        for (var i = 0; i < 8; i++)
        {
            _time.Advance(await sender.RunOnceAsync(CancellationToken.None));
        }

        Assert.Equal(15, (await sender.RunOnceAsync(CancellationToken.None)).TotalMinutes);
        _server.HasNoStore = false;
        _server.NeverGetsThere.Add(_box.Waiting()[0].Id);
        sender.Hurry();
        await sender.RunOnceAsync(CancellationToken.None);
        _server.NeverGetsThere.Clear();
        sender.Hurry();
        await sender.RunOnceAsync(CancellationToken.None);
        Assert.Empty(_box.Waiting());

        Keep(Start);
        _server.IsBusy = true;
        await sender.RunOnceAsync(CancellationToken.None);
        _server.IsBusy = false;
        sender.Hurry();
        await sender.RunOnceAsync(CancellationToken.None);
        Assert.Single(_box.Waiting());
    }

    [Fact]
    public async Task What_an_account_did_waits_until_the_site_has_heard_of_it()
    {
        Keep(Start);
        await new MediaSender(_server, _box, _time, _ => null).RunOnceAsync(CancellationToken.None);

        Assert.Empty(_server.LinksAsked);
        Assert.Single(_box.Waiting());
    }

    // ---- the index of a clip

    private static byte[] Part(string kind, params byte[][] inside)
    {
        var body = inside.SelectMany(b => b).ToArray();
        var part = new byte[8 + body.Length];
        BinaryPrimitives.WriteInt32BigEndian(part, part.Length);
        Encoding.ASCII.GetBytes(kind).CopyTo(part, 4);
        body.CopyTo(part, 8);
        return part;
    }

    private static byte[] Number(int number)
    {
        var bytes = new byte[4];
        BinaryPrimitives.WriteInt32BigEndian(bytes, number);
        return bytes;
    }

    private static byte[] Clip(int place) =>
    [
        .. Part("ftyp", "mp42"u8.ToArray()), .. Part("mdat", "the pictures"u8.ToArray()),
        .. Part("moov", Part("mvhd", Number(7)), Part("trak", Part("mdia", Part("minf", Part("stbl", Part("stco", Number(0), Number(1), Number(place))))))),
    ];

    [Fact]
    public void The_index_of_a_clip_comes_first_and_still_points_at_the_pictures()
    {
        const int place = 12 + 8;
        var clip = Clip(place);
        Assert.Equal("the pictures", Encoding.ASCII.GetString(clip, place, 12));

        var better = Mp4.IndexFirst(clip);
        Assert.Equal(["ftyp", "moov", "mdat"], Mp4.Kinds(better));
        Assert.Equal(clip.Length, better.Length);
        var at = Encoding.Latin1.GetString(better).IndexOf("stco", StringComparison.Ordinal) + 12;
        Assert.Equal("the pictures", Encoding.ASCII.GetString(better, BinaryPrimitives.ReadInt32BigEndian(better.AsSpan(at)), 12));
        Assert.Same(better, Mp4.IndexFirst(better));
    }

    [Fact]
    public void A_clip_that_is_cut_off_is_no_clip()
    {
        var clip = Clip(20);
        Assert.Throws<InvalidDataException>(() => Mp4.IndexFirst(clip[..^3]));
        Assert.Throws<InvalidDataException>(() => Mp4.IndexFirst([.. Part("ftyp"), .. Part("mdat")]));
    }
}
