using DayDesk.Agent.Core;
using Microsoft.Extensions.Time.Testing;
using Xunit;

namespace DayDesk.Agent.Tests;

/// <summary>M6: when a screen may be watched, when that ends, and what the site hears of it.</summary>
public sealed class LiveTests
{
    private static readonly WindowsAccount Asha = WindowsAccount.Of(@"DEMO-PC-01\asha", "S-1-5-21-1-1-1-1001");
    private static readonly WindowsAccount Ravi = WindowsAccount.Of(@"DEMO-PC-01\ravi", "S-1-5-21-1-1-1-1002");
    private static readonly DateTimeOffset Start = new(2027, 1, 4, 4, 0, 0, TimeSpan.Zero);
    private static readonly AccountRules Sharp = new(Record: true, Screenshots: new ScreenshotRules(15, Blur: false));
    private static readonly AccountRules Blurred = new(Record: true, Screenshots: new ScreenshotRules(15, Blur: true));
    private static readonly AccountRules Off = new(Record: true);
    private static readonly Guid One = Guid.Parse("00000000-0000-4000-8000-000000000001");
    private static readonly Guid Two = Guid.Parse("00000000-0000-4000-8000-000000000002");

    private readonly FakeTimeProvider _time = new(Start);
    private readonly ServerClock _clock;
    private readonly LiveDesk _desk;
    private readonly StandInServer _server = new();
    private readonly LiveSender _sender;

    public LiveTests()
    {
        _clock = new ServerClock(_time);
        _clock.Learn(Start);
        _desk = new LiveDesk(_time, _clock);
        _sender = new LiveSender(_server, _desk, _time, () => StandInServer.IssuedKey);
        Front(Asha, Sharp);
    }

    private static AgentCommand Video(Guid id, int offerNo = 1, int screen = 1, int seconds = 300, bool sound = false, bool withOffer = true) =>
        new(AgentCommand.LiveStart, id, screen, seconds, Video: true, Sound: sound, OfferNo: offerNo,
            Offer: withOffer ? $"v=0 offer {offerNo}" : null, Servers: withOffer ? [new RelayServer(["turn:relay.example"], "name", $"word {offerNo}")] : null);

    private static AgentCommand Pictures(Guid id, int screen = 1, int seconds = 300) => new(AgentCommand.LiveStart, id, screen, seconds, Video: false);

    private static byte[] WebP(int length = 5000)
    {
        var file = new byte[length];
        "RIFF"u8.CopyTo(file);
        "WEBP"u8.CopyTo(file.AsSpan(8));
        return file;
    }

    private void Front(WindowsAccount? who, AccountRules? rules, LiveRefusal? whyNot = null, bool hears = true) =>
        _desk.SetFront(who is null ? null : new SignedIn(1, who, InFront: true, IsLocked: whyNot == LiveRefusal.Locked), rules, whyNot, hears);

    private void Hear(params AgentCommand[] commands)
    {
        _desk.Follow(new Asked(commands, Asha, _time.GetTimestamp()));
        _desk.Tick();
    }

    private void Wait(double seconds)
    {
        _time.Advance(TimeSpan.FromSeconds(seconds));
        _desk.Tick();
    }

    private async Task Send()
    {
        await _sender.SayAsync(CancellationToken.None);
        await _sender.ShowAsync(CancellationToken.None);
    }

    private LiveOrder Order(WindowsAccount? who = null) => Assert.Single(_desk.OrdersFor(who ?? Asha)!);

    // ---- video

    [Fact]
    public async Task An_offer_reaches_the_helper_and_its_answer_reaches_the_site()
    {
        Hear(Video(One, sound: true));

        var order = Order();
        Assert.Equal((One, true, 1, true, 1, "v=0 offer 1"), (order.Id, order.Video, order.Screen, order.Sound, order.OfferNo, order.Offer));
        Assert.Equal("word 1", order.Servers![0].Credential);
        _desk.Take(Asha, new LiveNews(One, 1, Answer: "v=0 answer"));
        await Send();
        await Send();

        Assert.Equal(new LiveAnswer(One, Asha.Fingerprint, 1, "v=0 answer"), Assert.Single(_server.LiveAnswers));
    }

    [Fact]
    public void The_same_order_stays_the_same_so_the_helper_hears_it_once()
    {
        Hear(Video(One));
        var first = _desk.OrdersFor(Asha);
        Wait(5);
        Hear(Video(One) with { Seconds = 295, Servers = [new RelayServer(["turn:relay.example"], "name", "another word")] });
        Wait(5);
        Hear(Video(One, withOffer: false) with { Seconds = 290 });

        Assert.Same(first, _desk.OrdersFor(Asha));
    }

    [Fact]
    public void Another_screen_and_a_new_offer_change_the_order()
    {
        Hear(Video(One));
        Hear(Video(One, screen: 2, withOffer: false));
        Assert.Equal((2, 1, "v=0 offer 1"), (Order().Screen, Order().OfferNo, Order().Offer));
        Hear(Video(One, offerNo: 2, screen: 2));
        Assert.Equal((2, 2, "v=0 offer 2"), (Order().Screen, Order().OfferNo, Order().Offer));
    }

    [Fact]
    public void It_ends_when_the_site_does_not_say_it_any_more_and_when_its_time_is_over()
    {
        Hear(Video(One));
        Hear();
        Assert.Null(_desk.OrdersFor(Asha));

        Hear(Video(Two, seconds: 20));
        Wait(19);
        Assert.NotNull(_desk.OrdersFor(Asha));
        Hear(Video(Two, seconds: 300, withOffer: false));
        Wait(200);
        Assert.NotNull(_desk.OrdersFor(Asha));
        Wait(101);
        Assert.Null(_desk.OrdersFor(Asha));
    }

    [Theory]
    [InlineData(LiveRefusal.Locked)]
    [InlineData(LiveRefusal.Notice)]
    [InlineData(LiveRefusal.Person)]
    [InlineData(LiveRefusal.Private)]
    public async Task Nothing_is_shown_when_it_may_not_be_and_the_viewer_is_told_why(LiveRefusal why)
    {
        Front(why == LiveRefusal.Person ? null : Asha, null, why);
        Hear(Video(One));

        Assert.Null(_desk.OrdersFor(Asha));
        await Send();
        Assert.Equal(new LiveAnswer(One, Asha.Fingerprint, Refused: why), Assert.Single(_server.LiveAnswers));
    }

    [Fact]
    public async Task A_view_ends_when_the_screen_locks_and_does_not_come_back()
    {
        Hear(Video(One));
        Front(Asha, null, LiveRefusal.Locked);
        Assert.Null(_desk.OrdersFor(Asha));
        Front(Asha, Sharp);
        Wait(1);
        Hear(Video(One, withOffer: false));
        Assert.Null(_desk.OrdersFor(Asha));

        await Send();
        Assert.Equal(LiveRefusal.Locked, Assert.Single(_server.LiveAnswers).Refused);
    }

    [Fact]
    public async Task A_view_of_one_person_never_shows_another()
    {
        Hear(Video(One));
        Front(Ravi, Sharp);

        Assert.Null(_desk.OrdersFor(Ravi));
        Assert.Null(_desk.OrdersFor(Asha));
        await Send();
        Assert.Equal(new LiveAnswer(One, Asha.Fingerprint, Refused: LiveRefusal.Person), Assert.Single(_server.LiveAnswers));
    }

    [Fact]
    public void Nothing_is_decided_before_it_is_known_who_is_there()
    {
        var desk = new LiveDesk(_time, _clock);
        desk.Follow(new Asked([Video(One)], Asha, _time.GetTimestamp()));
        desk.Tick();
        Assert.Null(desk.OrdersFor(Asha));
        Assert.Empty(desk.ToSay());

        desk.SetFront(new SignedIn(1, Asha, true, false), Sharp, null, hears: true);
        Assert.NotNull(desk.OrdersFor(Asha));
    }

    [Fact]
    public void Sound_never_comes_from_an_employees_own_pc()
    {
        Front(Asha, Sharp, hears: false);
        Hear(Video(One, sound: true));

        Assert.False(Order().Sound);
    }

    [Fact]
    public async Task A_pc_that_can_not_make_video_says_so_and_is_asked_for_pictures()
    {
        Hear(Video(One));
        _desk.Take(Asha, new LiveNews(One, 1, NoVideo: true));
        Hear(Video(One));
        Assert.Null(_desk.OrdersFor(Asha));
        await Send();
        Assert.Equal(new LiveAnswer(One, Asha.Fingerprint, Refused: LiveRefusal.NoVideo), Assert.Single(_server.LiveAnswers));

        Hear(Pictures(One));
        Assert.False(Order().Video);
    }

    [Fact]
    public async Task What_a_helper_says_counts_only_for_its_own_account_and_for_what_was_asked()
    {
        Hear(Video(One));
        _desk.Take(Ravi, new LiveNews(One, 1, Answer: "v=0 answer"));
        _desk.Take(Asha, new LiveNews(Two, 1, Answer: "v=0 answer"));
        _desk.Take(Asha, new LiveNews(One, 2, Answer: "v=0 answer"));
        _desk.Take(Asha, new LiveNews(One, 1, Answer: "something else"));
        _desk.Take(Asha, new LiveNews(One, 1, Answer: "v=0" + new string('a', 20_000)));
        await Send();

        Assert.Empty(_server.LiveAnswers);
    }

    [Fact]
    public void A_new_helper_gets_the_offer_again_only_while_the_site_says_it()
    {
        Hear(Video(One));
        _desk.HelperEnded(Asha);
        Assert.Null(_desk.OrdersFor(Asha));
        Wait(1);
        Assert.Equal("v=0 offer 1", Order().Offer);

        Hear(Video(One, withOffer: false));
        _desk.HelperEnded(Asha);
        Wait(1);
        Assert.Null(_desk.OrdersFor(Asha));
    }

    [Fact]
    public void Two_viewers_can_watch_at_once_and_end_apart()
    {
        Hear(Video(One), Video(Two, screen: 2));
        Assert.Equal([One, Two], _desk.OrdersFor(Asha)!.Select(o => o.Id));
        Hear(Video(Two, screen: 2, withOffer: false));
        Assert.Equal(Two, Order().Id);
    }

    [Fact]
    public async Task An_answer_that_does_not_get_through_is_said_again_while_it_is_of_use()
    {
        Hear(Video(One));
        _server.IsOnline = false;
        _desk.Take(Asha, new LiveNews(One, 1, Answer: "v=0 answer"));
        var wait = await _sender.SayAsync(CancellationToken.None);
        Assert.InRange(wait.TotalSeconds, 0.5, 5);
        Wait(3);
        _server.IsOnline = true;
        await Send();
        Assert.Single(_server.LiveAnswers);

        _server.IsOnline = false;
        Front(Asha, null, LiveRefusal.Locked);
        await Send();
        Wait(90);
        _server.IsOnline = true;
        await Send();
        Assert.Single(_server.LiveAnswers);
    }

    [Fact]
    public async Task A_view_that_the_site_has_ended_stops_at_its_answer()
    {
        Hear(Video(One));
        _server.LiveEnded.Add(One);
        _desk.Take(Asha, new LiveNews(One, 1, Answer: "v=0 answer"));
        await Send();
        Assert.Null(_desk.OrdersFor(Asha));
        Wait(1);
        Assert.Null(_desk.OrdersFor(Asha));
    }

    /// <summary>A person may run a program of their own in the place of the helper. The service has full rights, so it must not fill up.</summary>
    [Fact]
    public void Only_one_answer_to_an_offer_counts()
    {
        Hear(Video(One));
        for (var i = 0; i < 100; i++)
        {
            _desk.Take(Asha, new LiveNews(One, 1, Answer: $"v=0 answer {i}"));
        }

        Assert.Equal("v=0 answer 0", Assert.Single(_desk.ToSay()).Answer);
        Hear(Video(One, offerNo: 2));
        _desk.Take(Asha, new LiveNews(One, 2, Answer: "v=0 newer"));
        Assert.Equal("v=0 newer", Assert.Single(_desk.ToSay()).Answer);

        Front(Asha, Sharp, LiveRefusal.Locked);
        Assert.Equal(LiveRefusal.Locked, Assert.Single(_desk.ToSay()).Refused);
    }

    [Fact]
    public void An_older_check_in_does_not_bring_a_view_back()
    {
        var older = new Asked([Video(One)], Asha, _time.GetTimestamp());
        Wait(5);
        Hear();
        _desk.Follow(older);
        Assert.Null(_desk.OrdersFor(Asha));
    }

    // ---- fresh screenshots

    [Fact]
    public async Task One_call_says_what_has_arrived_and_asks_for_the_next_place()
    {
        Hear(Pictures(One));
        for (var i = 0; i < 4; i++)
        {
            _desk.Take(Asha, new LiveShot(1, false, WebP()));
            Assert.True(_desk.HasPictures);
            await Send();
            Wait(1);
            Assert.False(_desk.HasPictures);
            await Send();
            Wait(1.5);
        }

        Assert.Equal([0, 1, 1, 1], _server.LivePictures.Select(p => p.Sent.Count));
    }

    [Theory]
    [InlineData("blur")]
    [InlineData("lock")]
    [InlineData("end")]
    public async Task A_picture_stays_here_when_the_rules_changed_while_its_place_was_asked_for(string change)
    {
        Hear(Pictures(One));
        _desk.Take(Asha, new LiveShot(1, false, WebP()));
        _server.WhilePlacesAreAsked = () =>
        {
            switch (change)
            {
                case "blur":
                    Front(Asha, Blurred);
                    break;
                case "lock":
                    Front(Asha, Sharp, LiveRefusal.Locked);
                    break;
                default:
                    Hear();
                    break;
            }
        };
        await Send();
        Assert.Single(_server.LivePictures);
        Assert.Empty(_server.Files);
    }

    /// <summary>On a slow line a picture takes long. Whoever waits for an answer doesn't wait for that.</summary>
    [Fact]
    public async Task An_answer_does_not_wait_for_a_picture()
    {
        Hear(Pictures(One), Video(Two));
        _desk.Take(Asha, new LiveShot(1, false, WebP()));
        var slow = new TaskCompletionSource();
        _server.SlowPlaces = slow.Task;
        var showing = _sender.ShowAsync(CancellationToken.None);
        _desk.Take(Asha, new LiveNews(Two, 1, Answer: "v=0 answer"));
        await _sender.SayAsync(CancellationToken.None);
        Assert.Single(_server.LiveAnswers);
        Assert.False(showing.IsCompleted);
        slow.SetResult();
        await showing;
    }

    [Fact]
    public async Task Fresh_pictures_go_straight_to_the_store_and_the_next_call_says_so()
    {
        Hear(Pictures(One, screen: 0));
        Assert.Equal((false, 0, false), (Order().Video, Order().Screen, Order().Blur));
        _desk.Take(Asha, new LiveShot(1, Blurred: false, WebP(4000)));
        _desk.Take(Asha, new LiveShot(2, Blurred: false, WebP(6000)));
        await Send();

        var first = Assert.Single(_server.LivePictures);
        Assert.Empty(first.Sent);
        Assert.Equal([new LivePictureSize(1, 4000), new LivePictureSize(2, 6000)], first.Pictures);
        Assert.Equal(["live 1", "live 2"], _server.Files.Keys.Order());

        Wait(2.5);
        _desk.Take(Asha, new LiveShot(1, Blurred: false, WebP(4100)));
        await Send();
        var second = _server.LivePictures[1];
        Assert.Equal([1, 2], second.Sent.Select(s => s.Screen));
        Assert.All(second.Sent, s => Assert.Equal(Start, s.At));
        Assert.Equal(4100, Assert.Single(second.Pictures).Bytes);
        Assert.Equal(4100, _server.Files["live 1"].Bytes.Length);
    }

    [Fact]
    public async Task The_newest_picture_is_the_one_that_is_sent()
    {
        Hear(Pictures(One));
        _desk.Take(Asha, new LiveShot(1, false, WebP(4000)));
        _desk.Take(Asha, new LiveShot(1, false, WebP(4001)));
        await Send();
        Assert.Equal(4001, Assert.Single(_server.LivePictures[0].Pictures).Bytes);
    }

    [Fact]
    public async Task A_picture_that_did_not_arrive_is_not_called_sent()
    {
        Hear(Pictures(One));
        _server.StoreIsDown = true;
        _desk.Take(Asha, new LiveShot(1, false, WebP()));
        await Send();
        _server.StoreIsDown = false;
        Wait(2.5);
        _desk.Take(Asha, new LiveShot(1, false, WebP()));
        await Send();

        Assert.Empty(_server.LivePictures[1].Sent);
    }

    [Fact]
    public async Task Pictures_are_blurred_when_the_settings_say_so_and_sharp_ones_never_leave()
    {
        Front(Asha, Blurred);
        Hear(Pictures(One));
        Assert.True(Order().Blur);
        _desk.Take(Asha, new LiveShot(1, Blurred: false, WebP()));
        await Send();
        Assert.Empty(_server.Files);

        Front(Asha, Sharp);
        _desk.Take(Asha, new LiveShot(1, Blurred: false, WebP()));
        Front(Asha, Blurred);
        await Send();
        Assert.Empty(_server.Files);
    }

    [Fact]
    public async Task With_screenshots_off_none_is_taken_and_the_site_ends_the_view()
    {
        Front(Asha, Off);
        Hear(Pictures(One));
        Assert.Null(_desk.OrdersFor(Asha));
        _server.LiveEnded.Add(One);
        await Send();

        Assert.Empty(Assert.Single(_server.LivePictures).Pictures);
        await Send();
        Assert.Single(_server.LivePictures);
    }

    [Fact]
    public async Task Pictures_end_when_the_site_says_that_the_view_has_ended()
    {
        Hear(Pictures(One));
        _desk.Take(Asha, new LiveShot(1, false, WebP()));
        _server.LiveEnded.Add(One);
        await Send();

        Assert.Empty(_server.Files);
        Assert.Null(_desk.OrdersFor(Asha));
    }

    [Theory]
    [InlineData(2)]
    [InlineData(0)]
    [InlineData(17)]
    public async Task A_picture_of_a_screen_that_was_not_asked_for_counts_for_nothing(int screen)
    {
        Hear(Pictures(One));
        _desk.Take(Asha, new LiveShot(screen, false, WebP()));
        _desk.Take(Asha, new LiveShot(1, false, new byte[5000]));
        _desk.Take(Ravi, new LiveShot(1, false, WebP()));
        await Send();

        Assert.Empty(_server.LivePictures);
    }

    [Fact]
    public async Task While_pictures_are_shown_the_next_round_comes_in_time_and_otherwise_it_waits_to_be_woken()
    {
        Assert.True(await _sender.ShowAsync(CancellationToken.None) >= TimeSpan.FromMinutes(1));
        Hear(Pictures(One));
        _desk.Take(Asha, new LiveShot(1, false, WebP()));
        Assert.InRange((await _sender.ShowAsync(CancellationToken.None)).TotalSeconds, 2, 3);
    }

    [Fact]
    public async Task Without_a_key_nothing_is_said()
    {
        var sender = new LiveSender(_server, _desk, _time, () => null);
        Hear(Pictures(One));
        _desk.Take(Asha, new LiveShot(1, false, WebP()));
        await sender.SayAsync(CancellationToken.None);
        await sender.ShowAsync(CancellationToken.None);
        Assert.Empty(_server.LivePictures);
    }

    /// <summary>A key that was cancelled belongs to no company. The check-in deals with that.</summary>
    [Fact]
    public async Task A_refused_key_ends_everything()
    {
        Hear(Pictures(One));
        _desk.Take(Asha, new LiveShot(1, false, WebP()));
        _server.KeyCancelled = true;
        await Send();
        Assert.Null(_desk.OrdersFor(Asha));
    }
}
