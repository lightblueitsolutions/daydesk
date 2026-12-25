using DayDesk.Agent.Core;
using Microsoft.Extensions.Time.Testing;
using Xunit;

namespace DayDesk.Agent.Tests;

/// <summary>M1 tests 1 and 4, stories B1 and B10, and section 19 points 3 to 5.</summary>
public sealed class JoiningTests
{
    private readonly StandInServer _server = new();
    private MemoryStore _store = new();
    private readonly FakeTimeProvider _time = new(new DateTimeOffset(2027, 1, 4, 4, 0, 0, TimeSpan.Zero));

    /// <summary>Starts the program afresh: it knows only what was saved.</summary>
    private AgentLoop NewAgent(string code = StandInServer.GoodCode) =>
        new(_server, _store = _store.Reopen(), _time, new PcFacts("DEMO-PC-01", "10.0.19045", "0.1.0"), code);

    [Fact]
    public async Task First_run_enrols_and_checks_in_well_inside_two_minutes()
    {
        var wait = await NewAgent().RunOnceAsync(CancellationToken.None);

        Assert.Equal("DEMO-PC-01", Assert.Single(_server.Enrolments).PcName);
        Assert.Single(_server.CheckIns);
        Assert.Equal(StandInServer.IssuedKey, _store.DeviceKey);
        Assert.Equal(TimeSpan.FromMinutes(1), wait);
    }

    [Fact]
    public async Task A_PC_that_joins_says_by_which_codes_it_can_be_known_again()
    {
        var codes = new PcIdentity(System: new string('a', 64), Network: new string('b', 64));
        var agent = new AgentLoop(_server, _store, _time, new PcFacts("DEMO-PC-01", "10.0.19045", "0.1.0"), StandInServer.GoodCode) { Identity = () => codes };
        await agent.RunOnceAsync(CancellationToken.None);
        Assert.Equal(codes, Assert.Single(_server.Enrolments).Identity);
    }

    [Fact]
    public async Task Restarting_does_not_enrol_the_same_pc_twice()
    {
        await NewAgent().RunOnceAsync(CancellationToken.None);
        await NewAgent().RunOnceAsync(CancellationToken.None);

        Assert.Single(_server.Enrolments);
        Assert.Equal(2, _server.CheckIns.Count);
    }

    [Fact]
    public async Task Installed_without_internet_joins_once_online()
    {
        _server.IsOnline = false;
        var agent = NewAgent();
        Assert.Equal(TimeSpan.FromSeconds(10), await agent.RunOnceAsync(CancellationToken.None));
        Assert.Null(_store.DeviceKey);

        _server.IsOnline = true;
        await agent.RunOnceAsync(CancellationToken.None);

        Assert.Single(_server.Enrolments);
    }

    [Fact]
    public async Task Retries_double_from_ten_seconds_and_stop_growing_at_fifteen_minutes()
    {
        _server.IsOnline = false;
        var agent = NewAgent();
        var waits = new List<double>();
        for (var i = 0; i < 9; i++)
        {
            waits.Add((await agent.RunOnceAsync(CancellationToken.None)).TotalSeconds);
        }

        Assert.Equal([10, 20, 40, 80, 160, 320, 640, 900, 900], waits);
    }

    [Fact]
    public async Task An_unassigned_pc_records_nothing()
    {
        var agent = NewAgent();
        await agent.RunOnceAsync(CancellationToken.None);

        Assert.False(agent.MayRecord);
    }

    [Fact]
    public async Task A_cancelled_key_stops_recording_and_tries_again_hourly()
    {
        _server.Settings = new AgentSettings(Version: 2, Record: true);
        var agent = NewAgent();
        await agent.RunOnceAsync(CancellationToken.None);
        Assert.True(agent.MayRecord);

        _server.KeyCancelled = true;
        var wait = await agent.RunOnceAsync(CancellationToken.None);

        Assert.False(agent.MayRecord);
        Assert.Equal(TimeSpan.FromHours(1), wait);
        Assert.Single(_server.Enrolments);
    }

    [Theory]
    [InlineData(12, true)]
    [InlineData(-12, true)]
    [InlineData(5, false)]
    [InlineData(0, false)]
    public async Task A_clock_more_than_five_minutes_wrong_is_flagged_and_server_time_is_used(int minutesOff, bool flagged)
    {
        _server.ServerTime = _time.GetUtcNow().AddMinutes(-minutesOff);
        var agent = NewAgent();
        await agent.RunOnceAsync(CancellationToken.None);

        Assert.Equal(TimeSpan.FromMinutes(minutesOff), agent.Clock.Offset);
        Assert.Equal(flagged, agent.Clock.IsFlagged);
        Assert.Equal(_server.ServerTime, agent.Clock.ServerNow());
    }

    [Fact]
    public async Task A_cancelled_enrolment_code_joins_nothing_and_tries_again_hourly()
    {
        var wait = await NewAgent(code: "DEMO-CANCELLED-CODE").RunOnceAsync(CancellationToken.None);

        Assert.Empty(_server.Enrolments);
        Assert.Null(_store.DeviceKey);
        Assert.Equal(TimeSpan.FromHours(1), wait);
    }

    [Fact]
    public async Task A_lost_join_reply_does_not_make_a_second_pc()
    {
        _server.LoseNextEnrolReply = true;
        await NewAgent().RunOnceAsync(CancellationToken.None);
        await NewAgent().RunOnceAsync(CancellationToken.None);

        Assert.Equal(2, _server.Enrolments.Count);
        Assert.Single(_server.Pcs);
    }

    [Fact]
    public async Task A_pc_that_joins_again_records_nothing_until_the_server_says_so()
    {
        _server.Settings = new AgentSettings(Version: 2, Record: true);
        await NewAgent().RunOnceAsync(CancellationToken.None);
        AgentLoop.PrepareToJoinAgain(_store);
        _store.Save();

        _server.IsOnline = false;
        var again = NewAgent();
        await again.RunOnceAsync(CancellationToken.None);

        Assert.False(again.MayRecord);
        Assert.Null(_store.DeviceKey);
    }

    [Fact]
    public async Task A_cancelled_key_still_stops_recording_after_a_restart_without_internet()
    {
        _server.Settings = new AgentSettings(Version: 2, Record: true);
        await NewAgent().RunOnceAsync(CancellationToken.None);
        _server.KeyCancelled = true;
        await NewAgent().RunOnceAsync(CancellationToken.None);

        _server.IsOnline = false;
        var restarted = NewAgent();
        await restarted.RunOnceAsync(CancellationToken.None);

        Assert.False(restarted.MayRecord);
    }

    /// <summary>Someone opens an installer on a PC: what becomes of the company that it belongs to.</summary>
    [Theory]
    [InlineData("key", false, null, "OTHER-COMPANY", InstallEnd.Stays)]
    [InlineData("key", false, null, null, InstallEnd.Stays)]
    [InlineData(null, false, null, "A-COMPANY", InstallEnd.Joins)]
    [InlineData("key", true, null, "OTHER-COMPANY", InstallEnd.Joins)]
    [InlineData(null, false, "A-COMPANY", "B-COMPANY", InstallEnd.Joins)]
    [InlineData(null, false, "A-COMPANY", null, InstallEnd.Waits)]
    [InlineData("key", true, null, null, InstallEnd.NoCompany)]
    [InlineData(null, false, null, null, InstallEnd.NoCompany)]
    public void Only_a_pc_that_belongs_to_no_company_joins_one(string? key, bool isRefused, string? waiting, string? code, InstallEnd end) =>
        Assert.Equal(end, Joining.With(new MemoryStore { DeviceKey = key, KeyRefused = isRefused }, waiting, code));

    [Theory]
    [InlineData(false, InstallEnd.Leaves)]
    [InlineData(true, InstallEnd.Joins)]
    public void A_pc_whose_removal_is_approved_is_on_its_way_out(bool isRefused, InstallEnd end) =>
        Assert.Equal(end, Joining.With(new MemoryStore { DeviceKey = "key", KeyRefused = isRefused, Removal = Guid.NewGuid() }, null, "OTHER-COMPANY"));

    [Fact]
    public async Task What_happened_under_one_company_is_never_told_to_the_next()
    {
        await NewAgent().RunOnceAsync(CancellationToken.None);
        _server.IsOnline = false;
        NewAgent().Stopped(StopReason.ServiceStoppedByPerson);
        Assert.NotEmpty(_store.WaitingEvents);

        AgentLoop.PrepareToJoinAgain(_store);
        Assert.Empty(_store.WaitingEvents);
    }

    [Fact]
    public void Who_opens_an_installer_on_a_pc_of_a_company_reads_that_it_stays_there()
    {
        var said = InstallWords.StaysWith("Demo Exports", "0.1.36");
        Assert.Contains("already on this computer", said, StringComparison.Ordinal);
        Assert.Contains("0.1.36", said, StringComparison.Ordinal);
        Assert.Contains("still belongs to Demo Exports", said, StringComparison.Ordinal);
        Assert.Contains("no new device", said, StringComparison.Ordinal);
        Assert.Contains("still belongs to the company that it joined before", InstallWords.StaysWith(null, "0.1.36"), StringComparison.Ordinal);
    }

    [Fact]
    public void The_device_key_never_appears_when_a_reply_is_written_out()
    {
        Assert.DoesNotContain(StandInServer.IssuedKey, new EnrolReply(StandInServer.IssuedKey).ToString());
    }
}
