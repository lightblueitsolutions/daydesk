using DayDesk.Agent.Core;
using Microsoft.Extensions.Time.Testing;
using Xunit;

namespace DayDesk.Agent.Tests;

/// <summary>M16: an alert on someone's own PC, what they say to it, and the question about idle time.</summary>
public sealed class AlertTests : IDisposable
{
    private static readonly WindowsAccount Asha = WindowsAccount.Of(@"DEMO-PC-01\asha", "S-1-5-21-1-1-1-1001");
    private static readonly WindowsAccount Ravi = WindowsAccount.Of(@"DEMO-PC-01\ravi", "S-1-5-21-1-1-1-1002");

    /// <summary>A Monday, 10:52 in India.</summary>
    private static readonly DateTimeOffset Start = new(2027, 1, 4, 5, 22, 0, TimeSpan.Zero);
    private static readonly Sample Nothing = new(0, 0, false, null);
    private static readonly Sample Mouse = new(0, 0, true, null);

    private readonly string _folder = Directory.CreateTempSubdirectory("daydesk-alerts-").FullName;
    private readonly byte[] _key = Outbox.NewKey();
    private readonly FakeTimeProvider _time = new(Start);
    private readonly ServerClock _clock;
    private readonly Outbox _outbox;
    private int _said;
    private AlertDesk _desk;

    public AlertTests()
    {
        _time.SetLocalTimeZone(TimeZoneInfo.CreateCustomTimeZone("IST", TimeSpan.FromHours(5.5), "IST", "IST"));
        _clock = new ServerClock(_time);
        _clock.Learn(Start);
        _outbox = new Outbox(_folder, _key);
        _desk = NewDesk();
        Front(Asha);
    }

    public void Dispose() => Directory.Delete(_folder, recursive: true);

    private AlertDesk NewDesk() => new(_time, _clock, _outbox) { Said = () => _said++ };

    private void Front(WindowsAccount? who, AccountMode mode = AccountMode.Interactive, bool isPrivate = false, bool isLocked = false, bool record = true, int? idleAfter = 5) =>
        _desk.SetFront(who is null ? null : new SignedIn(1, who, InFront: true, isLocked), record ? new AccountRules(true, mode) : null, isPrivate, idleAfter);

    private static AgentCommand Alert(string title = "Long idle", Guid? id = null) =>
        new(AgentCommand.Alert, id ?? Guid.NewGuid(), At: Start, Title: title, Text: "Idle for 40 minutes (limit 30)");

    private void Hear(WindowsAccount of, params AgentCommand[] commands)
    {
        _desk.Follow(new Asked(commands, of, _time.GetTimestamp()));
        _desk.Tick();
    }

    /// <summary>Each second something is seen, as while the screen is unlocked.</summary>
    private void Live(int seconds, Sample? sample = null)
    {
        for (var i = 0; i < seconds; i++)
        {
            _time.Advance(TimeSpan.FromSeconds(1));
            _desk.Seen(Asha, sample ?? Nothing);
            _desk.Tick();
        }
    }

    /// <summary>The program lives on, and nothing is seen.</summary>
    private void Unseen(int seconds)
    {
        for (var i = 0; i < seconds; i++)
        {
            _time.Advance(TimeSpan.FromSeconds(1));
            _desk.Tick();
        }
    }

    private AlertOrder? Shown => _desk.OrdersFor(Asha)?.Alert;

    private IdleOrder? Asks => _desk.OrdersFor(Asha)?.Idle;

    private DisputeAnswer? Answer => _desk.OrdersFor(Asha)?.Answer;

    private RuleNews Waiting => _outbox.Waiting().Select(n => _outbox.Read(n)!.Said!).Aggregate(new RuleNews(), (all, next) => all.With(next));

    // ---- an alert

    [Fact]
    public void An_alert_shows_until_the_window_is_there_and_never_again()
    {
        var alert = Alert();
        Hear(Asha, alert);
        Assert.Equal(new AlertOrder(alert.Id, "Long idle", "Idle for 40 minutes (limit 30)"), Shown);
        Hear(Asha, alert);
        Assert.NotNull(Shown);

        _desk.Take(Asha, new AlertNews(alert.Id));
        Assert.Null(Shown);
        Hear(Asha, alert);
        Assert.Null(Shown);

        // The site says it for 10 minutes, and the program can start again in them.
        _desk = NewDesk();
        Front(Asha);
        Hear(Asha, alert);
        Assert.Null(Shown);
    }

    [Fact]
    public void Several_alerts_show_one_after_the_other()
    {
        var (first, second) = (Alert("Late start"), Alert("Long idle"));
        Hear(Asha, first, second);
        Assert.Equal("Late start", Shown!.Title);
        _desk.Take(Asha, new AlertNews(first.Id));
        Assert.Equal("Long idle", Shown!.Title);
    }

    [Fact]
    public void An_alert_is_only_for_whom_it_is_about()
    {
        Hear(Ravi, Alert());
        Assert.Null(Shown);
        Assert.Null(_desk.OrdersFor(Ravi));

        // Someone else came before it was shown: it is thrown away, also for later.
        Hear(Asha, Alert());
        Front(Ravi);
        Assert.Null(_desk.OrdersFor(Ravi));
        Assert.Null(Shown);
        Front(Asha);
        _desk.Tick();
        Assert.Null(Shown);
    }

    [Theory]
    [InlineData(AccountMode.Background, true)]
    [InlineData(AccountMode.Interactive, false)]
    public void Nothing_shows_in_Background_mode_or_where_nothing_is_recorded(AccountMode mode, bool record)
    {
        Front(Asha, mode, record: record);
        Hear(Asha, Alert());
        Live(1, Mouse);
        Live(600);
        Live(1, Mouse);
        Assert.Null(_desk.OrdersFor(Asha));

        // Nor what was asked before the company changed it.
        Front(Asha);
        Hear(Asha, Alert());
        Assert.NotNull(Shown);
        Front(Asha, mode, record: record);
        Assert.Null(_desk.OrdersFor(Asha));
    }

    [Fact]
    public void An_alert_without_words_or_that_was_heard_long_ago_does_not_show()
    {
        Hear(Asha, Alert() with { Title = " " }, Alert() with { Text = null }, Alert() with { Id = Guid.Empty });
        Assert.Null(Shown);
        var asked = new Asked([Alert()], Asha, _time.GetTimestamp());
        _time.Advance(TimeSpan.FromMinutes(3));
        _desk.Follow(asked);
        _desk.Tick();
        Assert.Null(Shown);
    }

    // ---- a dispute

    [Fact]
    public void A_dispute_goes_at_once_and_the_person_hears_what_became_of_it()
    {
        var alert = Alert();
        Hear(Asha, alert);
        _desk.Take(Asha, new AlertNews(alert.Id));
        _desk.Take(Asha, new AlertNews(alert.Id, "  I was at the bank\r\nfor the deposit.  "));
        Assert.Equal(1, _said);
        var dispute = Assert.Single(Waiting.Disputes!);
        Assert.Equal((Asha.Fingerprint, alert.Id, "I was at the bank\nfor the deposit."), (dispute.Account, dispute.Alert, dispute.Comment));
        Assert.Null(Answer);

        _desk.Sent([dispute], []);
        Assert.Equal(new DisputeAnswer(alert.Id, DisputeState.Sent), Answer);
    }

    [Fact]
    public void A_dispute_that_the_site_does_not_take_is_told_too()
    {
        var alert = Alert();
        Hear(Asha, alert);
        _desk.Take(Asha, new AlertNews(alert.Id));
        _desk.Take(Asha, new AlertNews(alert.Id, "I was at the bank."));
        _desk.Sent(Waiting.Disputes!, [Waiting.Disputes![0].Id]);
        Assert.Equal(new DisputeAnswer(alert.Id, DisputeState.Refused), Answer);
    }

    [Fact]
    public void Without_internet_the_person_hears_that_it_waits_and_later_that_it_went()
    {
        var alert = Alert();
        Hear(Asha, alert);
        _desk.Take(Asha, new AlertNews(alert.Id));
        _desk.Take(Asha, new AlertNews(alert.Id, "I was at the bank."));
        Unseen(5);
        Assert.Null(Answer);
        Unseen(10);
        Assert.Equal(new DisputeAnswer(alert.Id, DisputeState.Waits), Answer);
        _desk.Sent(Waiting.Disputes!, []);
        Assert.Equal(new DisputeAnswer(alert.Id, DisputeState.Sent), Answer);
    }

    [Fact]
    public void Whoever_comes_back_to_the_window_hears_what_became_of_it_meanwhile()
    {
        var alert = Alert();
        Hear(Asha, alert);
        _desk.Take(Asha, new AlertNews(alert.Id));
        _desk.Take(Asha, new AlertNews(alert.Id, "I was at the bank."));
        Front(Ravi);
        Unseen(20);
        Assert.Null(_desk.OrdersFor(Ravi));
        Front(Asha);
        Assert.Equal(new DisputeAnswer(alert.Id, DisputeState.Waits), Answer);
        Front(null, record: false);
        _desk.Sent(Waiting.Disputes!, []);
        Front(Asha);
        Assert.Equal(new DisputeAnswer(alert.Id, DisputeState.Sent), Answer);
    }

    [Fact]
    public void The_answer_is_about_the_window_that_is_open()
    {
        var (first, second) = (Alert("Late start"), Alert("Long idle"));
        Hear(Asha, first, second);
        foreach (var alert in new[] { first, second })
        {
            _desk.Take(Asha, new AlertNews(alert.Id));
            _desk.Take(Asha, new AlertNews(alert.Id, "I was at the bank."));
        }

        // Both went while there was no internet, and the older one was answered last.
        _desk.Sent([.. Waiting.Disputes!.OrderByDescending(d => d.Alert == second.Id)], []);
        Assert.Equal(new DisputeAnswer(second.Id, DisputeState.Sent), Answer);
    }

    [Fact]
    public void Only_an_alert_that_was_shown_there_can_be_disputed_and_only_with_words()
    {
        var alert = Alert();
        Hear(Asha, alert);
        _desk.Take(Asha, new AlertNews(alert.Id, "Not shown yet."));
        _desk.Take(Asha, new AlertNews(alert.Id));
        _desk.Take(Ravi, new AlertNews(alert.Id, "It isn't mine."));
        _desk.Take(Asha, new AlertNews(Guid.NewGuid(), "Nobody knows it."));
        _desk.Take(Asha, new AlertNews(alert.Id, " \n "));
        Assert.Empty(_outbox.Waiting());

        // Written while someone else was in front for a moment, and longer than the site takes.
        Front(Ravi);
        _desk.Take(Asha, new AlertNews(alert.Id, new string('x', 600)));
        Assert.Equal(500, Assert.Single(Waiting.Disputes!).Comment.Length);
        _desk.Take(Asha, new AlertNews(alert.Id, "Once more."));
        Assert.Single(Waiting.Disputes!);
    }

    // ---- the idle question

    [Fact]
    public void Whoever_comes_back_is_asked_what_they_were_doing()
    {
        Live(1, Mouse);
        Live(14 * 60);
        Assert.Null(Asks);
        Live(1, Mouse);
        var question = Asks!;
        Assert.Equal(("14m", "10:52–11:06"), (question.Took, question.Between));
        Live(30, Mouse);
        Assert.Same(question, Asks);

        _desk.Take(Asha, new IdleNews(question.Id, IdleAnswer.Meeting, " Weekly stock review "));
        Assert.Null(Asks);
        Assert.Equal(1, _said);
        var told = Assert.Single(Waiting.IdleAnswers!);
        Assert.Equal(
            (Asha.Fingerprint, Start.AddSeconds(1), Start.AddSeconds((14 * 60) + 2), IdleAnswer.Meeting, "Weekly stock review"),
            (told.Account, told.From, told.To, told.Answer, told.Note));
        _desk.Take(Asha, new IdleNews(question.Id, IdleAnswer.Break));
        Assert.Single(Waiting.IdleAnswers!);
    }

    [Fact]
    public void Skip_sends_nothing_and_an_empty_note_is_none()
    {
        Live(1, Mouse);
        Live(300);
        Live(1, Mouse);
        _desk.Take(Asha, new IdleNews(Asks!.Id));
        Assert.Null(Asks);
        Assert.Empty(_outbox.Waiting());
        Live(300);
        Live(1, Mouse);
        _desk.Take(Asha, new IdleNews(Asks!.Id, IdleAnswer.PhoneCall, "  "));
        Assert.Null(Assert.Single(Waiting.IdleAnswers!).Note);
    }

    [Fact]
    public void A_shorter_pause_gives_no_question_and_neither_does_a_company_without_one()
    {
        Live(1, Mouse);
        Live(298);
        Live(1, Mouse);
        Assert.Null(Asks);
        Front(Asha, idleAfter: null);
        Live(3600);
        Live(1, Mouse);
        Assert.Null(Asks);
    }

    [Fact]
    public void A_locked_screen_counts_and_the_question_comes_after_it()
    {
        Live(1, Mouse);
        Live(60);
        Front(Asha, isLocked: true);
        Unseen(600);
        Assert.Null(Asks);
        Front(Asha);
        Live(1);
        Assert.Null(Asks);
        Live(1, new Sample(1, 0, false, null));
        Assert.Equal("11m", Asks!.Took);

        // Not over a screen that is locked once more.
        Front(Asha, isLocked: true);
        Assert.Null(Asks);
        Front(Asha);
        Assert.NotNull(Asks);
    }

    [Fact]
    public void Nobody_is_asked_about_Private_time_or_a_time_with_someone_else()
    {
        Live(1, Mouse);
        Front(Asha, isPrivate: true);
        Unseen(600);
        Front(Asha);
        Live(1, Mouse);
        Assert.Null(Asks);

        Front(Ravi);
        Unseen(600);
        Front(Asha);
        Live(1, Mouse);
        Assert.Null(Asks);

        Front(null, record: false);
        Unseen(600);
        Front(Asha);
        Live(1, Mouse);
        Assert.Null(Asks);
        Live(600);
        Live(1, Mouse);
        Assert.NotNull(Asks);
    }

    [Fact]
    public void A_PC_that_slept_was_idle_until_then()
    {
        Live(1, Mouse);
        Live(10 * 60);
        _time.Advance(TimeSpan.FromMinutes(40));
        Live(20);
        Live(1, Mouse);
        Assert.Equal(("10m", "10:52–11:02"), (Asks!.Took, Asks!.Between));
        _desk.Take(Asha, new IdleNews(Asks!.Id, IdleAnswer.Break));
        Live(3);
        _time.Advance(TimeSpan.FromMinutes(40));
        Live(1, Mouse);
        Assert.Null(Asks);
    }

    [Fact]
    public void After_a_sleep_the_next_pause_counts_from_the_next_input()
    {
        Live(1, Mouse);
        Live(60);
        _time.Advance(TimeSpan.FromMinutes(40));

        // The helper is heard before the program itself notices that it slept.
        _desk.Seen(Asha, Mouse);
        _desk.Tick();
        Live(300);
        Live(1, Mouse);
        Assert.Equal("5m", Asks!.Took);
    }

    [Fact]
    public void A_program_that_is_slow_for_some_seconds_did_not_sleep()
    {
        Live(1, Mouse);
        Live(120);
        _time.Advance(TimeSpan.FromSeconds(20));
        Live(600);
        Live(1, Mouse);
        Assert.Equal("12m", Asks!.Took);
    }

    [Fact]
    public void A_time_in_which_nothing_could_be_seen_is_not_idle()
    {
        // The part of the program that sees input was away, and the screen was not locked.
        Live(1, Mouse);
        Live(60);
        Unseen(600);
        Live(1, Mouse);
        Assert.Null(Asks);
        Live(300);
        Live(1, Mouse);
        Assert.Equal("5m", Asks!.Took);
    }

    [Fact]
    public void Nobody_is_asked_about_the_night()
    {
        Live(1, Mouse);
        Live(8 * 3600);
        Live(1, Mouse);
        Assert.Null(Asks);
    }

    [Fact]
    public void A_new_question_takes_the_place_of_one_that_nobody_touched()
    {
        Live(1, Mouse);
        Live(300);
        Live(1, Mouse);
        var first = Asks!;
        Live(400);
        Live(1, Mouse);
        Assert.NotEqual(first.Id, Asks!.Id);

        // Whoever was writing in the first one can still send it.
        _desk.Take(Asha, new IdleNews(first.Id, IdleAnswer.Away));
        Assert.Equal(Start.AddSeconds(1), Assert.Single(Waiting.IdleAnswers!).From);
        Assert.NotNull(Asks);
        _desk.Take(Ravi, new IdleNews(Asks!.Id, IdleAnswer.Away));
        Assert.Single(Waiting.IdleAnswers!);
    }

    [Fact]
    public void An_answer_from_before_the_time_was_known_is_put_right()
    {
        // The PC's clock is an hour ahead of the site's.
        var clock = new ServerClock(_time);
        _desk = new AlertDesk(_time, clock, _outbox);
        var rules = new RuleDesk(_time, clock, _outbox, _ => null);
        Front(Asha);
        Live(1, Mouse);
        Live(300);
        Live(1, Mouse);
        _desk.Take(Asha, new IdleNews(Asks!.Id, IdleAnswer.Break));
        Assert.Empty(_outbox.Waiting());
        clock.Learn(_time.GetUtcNow().AddHours(-1));
        rules.Tick();
        var told = Assert.Single(Waiting.IdleAnswers!);
        Assert.Equal(Start.AddSeconds(1).AddHours(-1), told.From, TimeSpan.FromSeconds(1));
        Assert.Equal(TimeSpan.FromSeconds(301), told.To - told.From);
    }

    [Theory]
    [InlineData(5, "5m")]
    [InlineData(60, "1h 00m")]
    [InlineData(74, "1h 14m")]
    public void The_time_away_is_written_as_on_the_site(int minutes, string written) => Assert.Equal(written, AlertWords.Took(TimeSpan.FromMinutes(minutes)));

    // ---- on the way to the site

    [Fact]
    public async Task What_someone_said_goes_with_the_next_upload_and_a_refusal_comes_back()
    {
        var server = new StandInServer { ServerTime = Start, Settings = new AgentSettings(1, true, "Demo Exports Private Limited", 1, true, OtherAccounts: new AccountRules(true, AccountMode.Interactive)) };
        var store = new MemoryStore { DeviceKey = StandInServer.IssuedKey };
        store.AccountsNamed.Add(Asha.Fingerprint);
        var loop = new AgentLoop(server, store, _time, new PcFacts("DEMO-PC-01", "10.0", "0.1.0"), StandInServer.GoodCode, ruleNews: _outbox);
        var heard = new List<(Guid Alert, bool Refused)>();
        loop.DisputesSent = (disputes, refused) => heard.AddRange(disputes.Select(d => (d.Alert, refused.Contains(d.Id))));
        var alerts = Enumerable.Range(0, 60).Select(_ => Alert()).ToArray();
        foreach (var alert in alerts)
        {
            Hear(Asha, alert);
            _desk.Take(Asha, new AlertNews(alert.Id));
            _desk.Take(Asha, new AlertNews(alert.Id, "I was at the bank."));
        }

        var last = Waiting.Disputes!.Single(d => d.Alert == alerts[^1].Id);
        server.RefusesDispute = last.Id;
        for (var i = 0; i < 3; i++)
        {
            loop.Hurry();
            await loop.RunOnceAsync(CancellationToken.None);
        }

        Assert.All(server.Batches.Values, b => Assert.True(b.Disputes is null or { Count: <= 50 }));
        Assert.Equal(60, server.Batches.Values.Sum(b => b.Disputes?.Count ?? 0));
        Assert.Equal(alerts.Select(a => a.Id).Order(), heard.Select(h => h.Alert).Order());
        Assert.Equal([last.Alert], heard.Where(h => h.Refused).Select(h => h.Alert));

        // The site takes the whole batch or none: what it never takes counts as refused.
        heard.Clear();
        Hear(Asha, alerts[0] with { Id = Guid.NewGuid() });
        var bad = Shown!.Id;
        _desk.Take(Asha, new AlertNews(bad));
        _desk.Take(Asha, new AlertNews(bad, "I was at the bank."));
        server.BadPart = Waiting.Disputes!.Single().Id;
        loop.Hurry();
        await loop.RunOnceAsync(CancellationToken.None);
        Assert.Equal([(bad, true)], heard);
    }
}
