using DayDesk.Agent.Core;
using Microsoft.Extensions.Time.Testing;
using Xunit;

namespace DayDesk.Agent.Tests;

/// <summary>M7: removing the program needs the approval of someone at the company, and every try is told.</summary>
public sealed class RemovalTests
{
    private const string GoodApprover = StandInServer.Approver;
    private const string GoodCode = StandInServer.UninstallCode;
    private static readonly DateTimeOffset Start = new(2027, 1, 4, 4, 0, 0, TimeSpan.Zero);

    private readonly FakeTimeProvider _time = new(Start);
    private readonly StandInServer _server = new();
    private MemoryStore _store = new();
    private AgentLoop _loop;

    public RemovalTests()
    {
        _loop = NewLoop();
        _server.Settings = new AgentSettings(Version: 1, Record: true);
    }

    private AgentLoop NewLoop() => new(_server, _store, _time, new PcFacts("DEMO-PC-01", "10.0", "0.1.0", "boot 1"), StandInServer.GoodCode);

    private RemovalTalk NewTalk() => new(_server, _loop, _time, () => _nudges++);

    private int _nudges;

    private Task<TimeSpan> Round() => _loop.RunOnceAsync(CancellationToken.None);

    private static Task<RemovalNews> Type(RemovalTalk talk, string approver) => talk.AnswerAsync(new RemovalAsk(Approver: approver), CancellationToken.None);

    private static Task<RemovalNews> Enter(RemovalTalk talk, string code) => talk.AnswerAsync(new RemovalAsk(Code: code), CancellationToken.None);

    private static Task<RemovalNews> Look(RemovalTalk talk) => talk.AnswerAsync(new RemovalAsk(), CancellationToken.None);

    [Fact]
    public async Task The_right_approver_and_code_let_it_go()
    {
        await Round();
        var talk = NewTalk();
        Assert.Equal(new RemovalNews(RemovalStep.Approver), await Look(talk));
        Assert.Equal(RemovalStep.Code, (await Type(talk, GoodApprover)).Step);
        Assert.Null(_loop.Removal);
        Assert.True(_loop.MayRecord);

        Assert.Equal(RemovalStep.Removing, (await Enter(talk, GoodCode)).Step);
        Assert.Equal(_server.UninstallRequests.Single().Id, _loop.Removal);
        Assert.False(_loop.MayRecord);
    }

    /// <summary>Test 3 of M7: the window never says why.</summary>
    [Theory]
    [InlineData("40999999")]
    [InlineData("")]
    [InlineData("not a number")]
    public async Task A_wrong_approver_gets_no_hint(string typed)
    {
        await Round();
        var news = await Type(NewTalk(), typed);
        Assert.Equal(new RemovalNews(RemovalStep.Approver, RemovalWord.Refused, TriesLeft: 4), news);
        Assert.Equal("Uninstall not approved. 4 tries left this hour.", RemovalWords.For(news));
    }

    [Theory]
    [InlineData(" 4012 8338 ", "40128338")]
    [InlineData("40128338123456789", "40128338")]
    [InlineData("abc", "")]
    [InlineData("٤٠١٢٨٣٣٨", "")]
    public async Task Only_eight_digits_go_to_the_site(string typed, string sent)
    {
        await Round();
        await Type(NewTalk(), typed);
        Assert.Equal(sent, _server.UninstallRequests.Single().Approver);
    }

    [Fact]
    public async Task One_window_keeps_its_number_and_another_window_has_its_own()
    {
        await Round();
        var talk = NewTalk();
        await Type(talk, "40999999");
        await Type(talk, GoodApprover);
        await Type(NewTalk(), GoodApprover);
        var ids = _server.UninstallRequests.Select(r => r.Id).ToList();
        Assert.Equal(ids[0], ids[1]);
        Assert.NotEqual(ids[0], ids[2]);
        Assert.All(_server.UninstallRequests, r => Assert.True(r is { Offline: null, At: null }));
    }

    /// <summary>Test 4 of M7.</summary>
    [Fact]
    public async Task After_five_tries_it_says_that_all_were_reported()
    {
        await Round();
        var talk = NewTalk();
        for (var i = 0; i < 5; i++)
        {
            await Type(talk, "40999999");
        }

        var news = await Type(talk, GoodApprover);
        Assert.Equal(RemovalStep.TooMany, news.Step);
        Assert.Equal("Too many tries from this computer. Try again in an hour. Every attempt has been reported to the company.", RemovalWords.For(news));
    }

    [Fact]
    public async Task A_wrong_code_can_be_corrected_and_after_three_the_user_id_is_asked_again()
    {
        await Round();
        var talk = NewTalk();
        await Type(talk, GoodApprover);
        var news = await Enter(talk, "000000");
        Assert.Equal((RemovalStep.Code, RemovalWord.Refused, 3), (news.Step, news.Word, news.TriesLeft));
        await Enter(talk, "000001");
        Assert.Equal(RemovalStep.Approver, (await Enter(talk, "000002")).Step);
        Assert.Null(_loop.Removal);
    }

    /// <summary>The site takes a right code also after the fifth try.</summary>
    [Fact]
    public async Task A_right_code_still_counts_after_too_many_tries()
    {
        await Round();
        var talk = NewTalk();
        for (var i = 0; i < 4; i++)
        {
            await Type(talk, "40999999");
        }

        await Type(talk, GoodApprover);
        var news = await Enter(talk, "000000");
        Assert.Equal((RemovalStep.Code, RemovalWord.TooMany), (news.Step, news.Word));
        Assert.Equal(RemovalStep.Removing, (await Enter(talk, GoodCode)).Step);
    }

    [Fact]
    public async Task A_code_without_a_request_does_nothing()
    {
        await Round();
        Assert.Equal(RemovalStep.Approver, (await Enter(NewTalk(), GoodCode)).Step);
        Assert.Empty(_server.UninstallCodes);
    }

    [Fact]
    public async Task When_the_email_could_not_be_sent_the_window_says_what_the_approver_can_do()
    {
        await Round();
        _server.EmailIsDown = true;
        var news = await Type(NewTalk(), GoodApprover);
        Assert.Equal((RemovalStep.Code, RemovalWord.NotSent), (news.Step, news.Word));
        Assert.Contains("Uninstall requests", RemovalWords.For(news), StringComparison.Ordinal);
    }

    [Fact]
    public async Task While_a_window_waits_for_its_code_the_pc_checks_in_every_five_seconds_and_an_approval_on_the_site_counts()
    {
        await Round();
        var talk = NewTalk();
        await Look(talk);
        Assert.Equal(60, (await Round()).TotalSeconds);
        await Type(talk, GoodApprover);
        Assert.True(_nudges > 0);
        Assert.Equal(5, (await Round()).TotalSeconds);

        _server.Commands = [new AgentCommand(AgentCommand.Uninstall, _server.UninstallRequests.Single().Id)];
        await Round();
        Assert.Equal(RemovalStep.Removing, (await Look(talk)).Step);
        Assert.Equal(_server.UninstallRequests.Single().Id, _loop.Removal);
    }

    [Fact]
    public async Task A_window_that_closed_or_was_forgotten_does_not_keep_the_pc_busy()
    {
        await Round();
        var talk = NewTalk();
        await Type(talk, GoodApprover);
        _time.Advance(TimeSpan.FromSeconds(30));
        Assert.Equal(60, (await Round()).TotalSeconds);

        await Look(talk);
        Assert.Equal(5, (await Round()).TotalSeconds);
        _time.Advance(TimeSpan.FromHours(1));
        await Look(talk);
        Assert.Equal(60, (await Round()).TotalSeconds);
    }

    [Fact]
    public async Task An_approval_that_came_before_is_used()
    {
        await Round();
        _server.ApprovedAlready = Guid.NewGuid();
        Assert.Equal(RemovalStep.Removing, (await Type(NewTalk(), "40999999")).Step);
        Assert.Equal(_server.ApprovedAlready, _loop.Removal);
    }

    [Fact]
    public async Task An_approval_survives_a_restart()
    {
        await Round();
        var id = Guid.NewGuid();
        _server.Commands = [new AgentCommand(AgentCommand.Uninstall, id)];
        await Round();
        _store = _store.Reopen();
        _loop = NewLoop();
        Assert.Equal(id, _loop.Removal);
        Assert.False(_loop.MayRecord);
    }

    /// <summary>It belongs to no company, so nobody could approve anything. An administrator of the PC may remove it.</summary>
    [Fact]
    public async Task A_pc_of_no_company_needs_no_approval()
    {
        Assert.Equal(RemovalStep.Free, (await Look(NewTalk())).Step);
        await Round();
        var talk = NewTalk();
        Assert.Equal(RemovalStep.Approver, (await Look(talk)).Step);
        _server.KeyCancelled = true;
        Assert.Equal(RemovalStep.Free, (await Type(talk, GoodApprover)).Step);
        Assert.True(_loop.IsCancelled);
    }

    // ---- without internet

    [Fact]
    public async Task A_lost_answer_is_asked_for_again_with_the_same_number()
    {
        await Round();
        _server.LoseNextReply = true;
        Assert.Equal(RemovalStep.Code, (await Type(NewTalk(), GoodApprover)).Step);
        Assert.Equal(2, _server.UninstallRequests.Count);
        Assert.Single(_server.UninstallRequests.Select(r => r.Id).Distinct());
        Assert.Empty(_store.OfflineTries);
    }

    [Fact]
    public async Task Without_internet_it_is_refused_counted_and_told_later()
    {
        await Round();
        _server.IsOnline = false;
        _time.Advance(TimeSpan.FromMinutes(20));
        var talk = NewTalk();
        var news = await Type(talk, GoodApprover);
        Assert.Equal((RemovalStep.Approver, RemovalWord.Refused), (news.Step, news.Word));
        Assert.Equal("Uninstall not approved. 4 tries left this hour.", RemovalWords.For(news));
        for (var i = 0; i < 4; i++)
        {
            await Type(NewTalk(), "40999999");
        }

        // The window says that every attempt is reported, so the sixth is told too.
        Assert.Equal(RemovalStep.TooMany, (await Type(talk, GoodApprover)).Step);
        Assert.Equal(6, _store.OfflineTries.Count);
        _store = _store.Reopen();
        _loop = NewLoop();
        Assert.Equal(RemovalStep.TooMany, (await Type(NewTalk(), GoodApprover)).Step);

        _time.Advance(TimeSpan.FromHours(2));
        _server.IsOnline = true;
        _server.ServerTime = _time.GetUtcNow();
        await Round();
        Assert.Empty(_store.OfflineTries);
        Assert.Equal(7, _server.UninstallRequests.Select(r => r.Id).Distinct().Count());
        Assert.All(_server.UninstallRequests, r => Assert.True(r.Offline));
        Assert.All(_server.UninstallRequests, r => Assert.Equal(Start.AddMinutes(20), r.At));
        Assert.Null(_loop.Removal);
    }

    /// <summary>A moment with internet tells the tries, but it doesn't give five new ones.</summary>
    [Fact]
    public async Task Tries_that_were_told_still_count_in_their_hour()
    {
        await Round();
        for (var i = 0; i < 5; i++)
        {
            Assert.NotNull(_loop.NoteOfflineTry("40999999"));
        }

        await Round();
        Assert.Empty(_store.OfflineTries);
        Assert.Null(_loop.NoteOfflineTry("40999999"));
        _time.Advance(TimeSpan.FromMinutes(61));
        Assert.Equal(4, _loop.NoteOfflineTry("40999999"));
    }

    [Fact]
    public async Task Someone_who_never_stops_trying_cant_fill_the_pc()
    {
        await Round();
        for (var i = 0; i < 500; i++)
        {
            _loop.NoteOfflineTry("40999999");
        }

        Assert.Equal(50, _store.OfflineTries.Count);
    }

    [Fact]
    public async Task The_time_of_a_try_is_put_right_and_the_site_hears_how_old_it_is()
    {
        _server.IsOnline = false;
        _store.DeviceKey = StandInServer.IssuedKey;
        _server.ServerTime = Start.AddDays(-7);
        _loop.NoteOfflineTry("40999999");
        _time.Advance(TimeSpan.FromMinutes(30));
        (_server.IsOnline, _server.RequestsAreBusy) = (true, true);
        _server.ServerTime += TimeSpan.FromMinutes(30);
        await Round();
        Assert.Equal(Start.AddDays(-7), Assert.Single(_store.OfflineTries).At);
        await Round();
        Assert.Equal(Start.AddDays(-7), _server.CheckIns[^1].UnsentSince);
    }

    /// <summary>Otherwise a PC that joins a company again would remove itself.</summary>
    [Fact]
    public async Task An_old_approval_is_worth_nothing_after_a_new_install()
    {
        await Approve();
        _store.OfflineTries.Add(new UninstallRequest(Guid.NewGuid(), "40999999", Offline: true, At: Start));
        AgentLoop.PrepareToJoinAgain(_store);
        Assert.Null(_loop.Removal);
        Assert.Empty(_store.OfflineTries);
    }

    [Fact]
    public async Task A_code_can_not_be_checked_without_internet()
    {
        await Round();
        var talk = NewTalk();
        await Type(talk, GoodApprover);
        _server.IsOnline = false;
        var news = await Enter(talk, GoodCode);
        Assert.Equal((RemovalStep.Code, RemovalWord.Refused, null), (news.Step, news.Word, news.TriesLeft));
        Assert.Equal("Uninstall not approved.", RemovalWords.For(news));
        _server.IsOnline = true;
        Assert.Equal(RemovalStep.Removing, (await Enter(talk, GoodCode)).Step);
    }

    // ---- the removal itself

    private readonly List<string> _did = [];
    private int _unsent;

    private Farewell NewFarewell() => new(
        _server, _loop, _time, () => _store.DeviceKey,
        stopRecording: () => _did.Add("stop"),
        isAllSent: () => _unsent == 0,
        sendNow: () =>
        {
            _did.Add("send");
            _unsent--;
        },
        remove: () => _did.Add("remove"));

    private async Task Approve()
    {
        await Round();
        _server.Commands = [new AgentCommand(AgentCommand.Uninstall, Guid.NewGuid())];
        await Round();
    }

    private async Task<Task> Run(Farewell farewell, TimeSpan during)
    {
        var running = farewell.RunAsync(CancellationToken.None);
        for (var gone = TimeSpan.Zero; gone < during && !running.IsCompleted; gone += TimeSpan.FromSeconds(1))
        {
            _time.Advance(TimeSpan.FromSeconds(1));
            await Task.Delay(1);
        }

        return running;
    }

    [Fact]
    public async Task Nothing_is_removed_without_an_approval()
    {
        await Round();
        var running = await Run(NewFarewell(), TimeSpan.FromMinutes(30));
        Assert.False(running.IsCompleted);
        Assert.Empty(_did);
        Assert.Empty(_server.UninstallsDone);
    }

    [Fact]
    public async Task It_stops_recording_sends_what_is_kept_says_goodbye_and_goes()
    {
        await Approve();
        _unsent = 3;
        await (await Run(NewFarewell(), TimeSpan.FromMinutes(5)));
        Assert.Equal(["stop", "send", "send", "send", "remove"], _did);
        Assert.Equal(_loop.Removal, Assert.Single(_server.UninstallsDone));
    }

    [Fact]
    public async Task Without_internet_it_goes_all_the_same_after_a_while()
    {
        await Approve();
        _unsent = int.MaxValue;
        _server.IsOnline = false;
        var before = _time.GetTimestamp();
        await (await Run(NewFarewell(), TimeSpan.FromMinutes(30)));
        Assert.Equal("remove", _did[^1]);
        Assert.InRange(_time.GetElapsedTime(before).TotalMinutes, 9, 21);
    }

    /// <summary>The goodbye got through, but its answer didn't. After that the key is worth nothing.</summary>
    [Fact]
    public async Task A_key_that_the_site_does_not_know_any_more_ends_the_goodbye()
    {
        await Approve();
        _server.KeyCancelled = true;
        await (await Run(NewFarewell(), TimeSpan.FromMinutes(1)));
        Assert.Equal(["stop", "remove"], _did);
    }

    // ---- what the site is told about the store

    [Fact]
    public async Task The_site_hears_how_old_the_oldest_thing_is_once_that_is_fifteen_minutes()
    {
        await Round();
        DateTimeOffset? oldest = Start.AddMinutes(-10);
        _loop.OldestPicture = () => oldest;
        await Round();
        Assert.Null(_server.CheckIns[^1].UnsentSince);
        oldest = Start.AddMinutes(-16);
        await Round();
        Assert.Equal(oldest, _server.CheckIns[^1].UnsentSince);

        _loop.OldestPicture = () => null;
        _store.WaitingEvents.Add(new AgentEvent(Guid.NewGuid(), AgentEventKind.Tamper, Start.AddHours(-3)));
        _server.UploadsBroken = true;
        await Round();
        Assert.Equal(Start.AddHours(-3), _server.CheckIns[^1].UnsentSince);
    }
}
