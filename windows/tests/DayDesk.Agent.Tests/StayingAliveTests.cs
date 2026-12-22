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
    private readonly MemoryStore _store = new();
    private readonly FakeTimeProvider _time = new(new DateTimeOffset(2027, 1, 4, 4, 0, 0, TimeSpan.Zero));

    private AgentLoop NewAgent(string boot = "boot-1") =>
        new(_server, _store, _time, new PcFacts("DEMO-PC-01", "10.0.19045", "0.1.0", boot), StandInServer.GoodCode);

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

        await agent.RunOnceAsync(CancellationToken.None);

        Assert.Single(_server.Batches);
        Assert.Empty(_store.WaitingEvents);
    }
}
