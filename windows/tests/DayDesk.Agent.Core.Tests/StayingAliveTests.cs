using DayDesk.Agent.Core;
using Microsoft.Extensions.Time.Testing;
using Xunit;

namespace DayDesk.Agent.Tests;

/// <summary>
/// M1 test 3, story B6. The program reports every stop. Grouping them into one alert per
/// 10 minutes is the server's job and is tested with the database functions after M0.3.
/// </summary>
public sealed class StayingAliveTests
{
    private readonly StandInServer _server = new();
    private MemoryStore _store = new();
    private readonly FakeTimeProvider _time = new(new DateTimeOffset(2027, 1, 4, 4, 0, 0, TimeSpan.Zero));

    private AgentLoop NewAgent(string boot = "boot-1") =>
        new(_server, _store = _store.Reopen(), _time, new PcFacts("DEMO-PC-01", "10.0.19045", "0.1.0", boot), StandInServer.GoodCode);

    private IEnumerable<AgentEvent> Sent => _server.Batches.Values.SelectMany(b => b.Events);

    [Fact]
    public async Task First_start_is_not_tampering()
    {
        var agent = NewAgent();
        agent.Started();
        await agent.RunOnceAsync(CancellationToken.None);

        Assert.Empty(Sent);
    }

    [Fact]
    public async Task A_killed_program_reports_tampering_when_it_restarts()
    {
        NewAgent().Started();

        // No Stopped() call: the process was ended from outside.
        var restarted = NewAgent();
        restarted.Started();
        await restarted.RunOnceAsync(CancellationToken.None);

        Assert.Equal(AgentEventKind.Tamper, Assert.Single(Sent).Kind);
    }

    [Theory]
    [InlineData(StopReason.WindowsShutdown, 0)]
    [InlineData(StopReason.Update, 0)]
    [InlineData(StopReason.ApprovedRemoval, 0)]
    [InlineData(StopReason.ServiceStoppedByPerson, 1)]
    public async Task Only_a_stop_by_a_person_counts_as_tampering(StopReason reason, int expected)
    {
        var first = NewAgent();
        first.Started();
        first.Stopped(reason);

        var second = NewAgent();
        second.Started();
        await second.RunOnceAsync(CancellationToken.None);

        Assert.Equal(expected, Sent.Count(e => e.Kind == AgentEventKind.Tamper));
    }

    [Fact]
    public async Task A_tamper_event_made_offline_is_kept_and_sent_once()
    {
        NewAgent().Started();
        _server.IsOnline = false;
        var agent = NewAgent();
        agent.Started();
        await agent.RunOnceAsync(CancellationToken.None);
        Assert.Single(_store.WaitingEvents);

        _server.IsOnline = true;
        await agent.RunOnceAsync(CancellationToken.None);
        await agent.RunOnceAsync(CancellationToken.None);

        Assert.Single(Sent);
        Assert.Empty(_store.WaitingEvents);
    }

    [Fact]
    public async Task A_power_cut_is_not_reported_as_tampering()
    {
        NewAgent("boot-1").Started();

        var afterPowerCut = NewAgent("boot-2");
        afterPowerCut.Started();
        await afterPowerCut.RunOnceAsync(CancellationToken.None);

        Assert.Empty(Sent);
    }

    [Fact]
    public async Task A_batch_whose_reply_was_lost_is_sent_again_under_the_same_number()
    {
        NewAgent().Started();
        var agent = NewAgent();
        agent.Started();
        _server.LoseNextReply = true;
        await agent.RunOnceAsync(CancellationToken.None);
        Assert.Single(_store.WaitingEvents);

        // Restarted in between: the number must have been saved.
        await NewAgent("boot-2").RunOnceAsync(CancellationToken.None);

        Assert.Single(_server.Batches);
        Assert.Empty(_store.WaitingEvents);
    }

    [Fact]
    public async Task A_stop_by_a_person_is_reported_even_if_windows_restarts_first()
    {
        var first = NewAgent("boot-1");
        first.Started();
        first.Stopped(StopReason.ServiceStoppedByPerson);

        var second = NewAgent("boot-2");
        second.Started();
        await second.RunOnceAsync(CancellationToken.None);

        Assert.Single(Sent);
    }

    [Fact]
    public async Task Events_carry_server_time_even_when_the_pc_clock_is_wrong()
    {
        _server.ServerTime = _time.GetUtcNow().AddMinutes(-12);
        NewAgent().Started();
        var agent = NewAgent();
        agent.Started();
        await agent.RunOnceAsync(CancellationToken.None);

        Assert.Equal(_server.ServerTime, Assert.Single(Sent).At);
    }

    [Fact]
    public async Task A_broken_upload_does_not_slow_the_check_in()
    {
        NewAgent().Started();
        var agent = NewAgent();
        agent.Started();
        _server.UploadsBroken = true;
        for (var minute = 0; minute < 6; minute++)
        {
            Assert.Equal(TimeSpan.FromMinutes(1), await agent.RunOnceAsync(CancellationToken.None));
            _time.Advance(TimeSpan.FromMinutes(1));
        }

        Assert.Equal(6, _server.CheckIns.Count);
        Assert.Single(_store.WaitingEvents);
    }

    [Fact]
    public async Task An_upload_that_failed_while_the_clock_was_years_ahead_is_tried_again_once_it_is_right()
    {
        var time = new WrongableClock(_time) { WrongBy = TimeSpan.FromDays(5 * 365) };
        NewAgent().Started();
        NewAgent();
        var agent = new AgentLoop(_server, _store, time, new PcFacts("DEMO-PC-01", "10.0.19045", "0.1.0"), StandInServer.GoodCode);
        agent.Started();
        _server.UploadsBroken = true;
        await agent.RunOnceAsync(CancellationToken.None);

        time.WrongBy = TimeSpan.Zero;
        _time.Advance(TimeSpan.FromMinutes(1));
        _server.UploadsBroken = false;
        await agent.RunOnceAsync(CancellationToken.None);

        Assert.Single(Sent);
    }

    [Fact]
    public async Task One_event_the_server_refuses_does_not_block_the_others()
    {
        NewAgent().Started();
        NewAgent().Started();
        var agent = NewAgent();
        agent.Started();
        _server.BadEvent = _store.WaitingEvents[0].Id;
        await agent.RunOnceAsync(CancellationToken.None);

        Assert.Equal(1, agent.EventsRefused);
        Assert.Single(Sent);
        Assert.Empty(_store.WaitingEvents);
    }

    /// <summary>As in Windows: someone can change the clock, but not how long Windows has been running.</summary>
    private sealed class WrongableClock(FakeTimeProvider real) : TimeProvider
    {
        public TimeSpan WrongBy { get; set; }

        public override long TimestampFrequency => real.TimestampFrequency;

        public override DateTimeOffset GetUtcNow() => real.GetUtcNow() + WrongBy;

        public override long GetTimestamp() => real.GetTimestamp();
    }
}
