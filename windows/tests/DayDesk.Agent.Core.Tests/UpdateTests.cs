using System.Net;
using System.Security.Cryptography;
using DayDesk.Agent.Core;
using Microsoft.Extensions.Time.Testing;
using Xunit;

namespace DayDesk.Agent.Tests;

/// <summary>M9: the program gets a newer version of itself, and installs nothing but the file whose fingerprint the site gave.</summary>
public sealed class UpdateTests : IDisposable
{
    private static readonly byte[] NewProgram = [.. Enumerable.Range(0, 100_000).Select(i => (byte)(i * 7))];
    private static readonly AgentCommand Update = Command("0.2.0", NewProgram);

    private readonly string _folder = Directory.CreateTempSubdirectory("daydesk-update-").FullName;
    private readonly FakeTimeProvider _time = new(new DateTimeOffset(2027, 1, 4, 4, 0, 0, TimeSpan.Zero));
    private readonly StandInServer _server = new() { NewProgram = NewProgram };
    private readonly List<(string Version, byte[] File)> _installed = [];
    private readonly UpdateDesk _desk;
    private AgentCommand? _told = Update;
    private bool _isBusy;
    private long _free = long.MaxValue;
    private Action? _whenInstalling;

    public UpdateTests() => _desk = NewDesk("0.1.0");

    public void Dispose() => Directory.Delete(_folder, recursive: true);

    [Fact]
    public async Task A_pc_that_is_told_to_update_installs_the_file_once_its_fingerprint_is_right()
    {
        await Round();
        var (version, file) = Assert.Single(_installed);
        Assert.Equal("0.2.0", version);
        Assert.Equal(NewProgram, file);
    }

    [Fact]
    public async Task Nothing_happens_while_nobody_tells_it_to()
    {
        _told = null;
        await Round();
        Assert.Equal(0, _server.UpdateLinksAsked);
    }

    [Theory]
    [InlineData("0.1.0")]
    [InlineData("0.0.9")]
    [InlineData("0.2")]
    [InlineData("0.2.0.1")]
    [InlineData("../0.2.0")]
    [InlineData("")]
    [InlineData(null)]
    public async Task Only_a_newer_version_is_taken(string? version)
    {
        _told = Update with { Version = version };
        await Round();
        Assert.Equal(0, _server.UpdateLinksAsked);
    }

    [Theory]
    [InlineData(null)]
    [InlineData("")]
    [InlineData("abc")]
    public async Task Nothing_is_fetched_without_a_fingerprint(string? fingerprint)
    {
        _told = Update with { Sha256 = fingerprint };
        await Round();
        Assert.Equal(0, _server.UpdateLinksAsked);
    }

    [Fact]
    public async Task Version_ten_is_newer_than_version_nine()
    {
        _told = Update with { Version = "0.10.0" };
        await NewDesk("0.9.0").RunOnceAsync(CancellationToken.None);
        Assert.Single(_installed);
    }

    /// <summary>The same size, and one byte that isn't right.</summary>
    [Fact]
    public async Task A_file_with_another_fingerprint_is_never_installed_and_not_fetched_again_that_day()
    {
        _server.NewProgram = [.. NewProgram[..^1], (byte)(NewProgram[^1] ^ 1)];
        await Round();
        Assert.Empty(_installed);
        Assert.Equal(["failed.txt"], Directory.GetFiles(_folder).Select(Path.GetFileName));

        _server.NewProgram = NewProgram;
        _time.Advance(TimeSpan.FromHours(23));
        await Round();
        await NewDesk("0.1.0").RunOnceAsync(CancellationToken.None);
        Assert.Equal(1, _server.UpdateLinksAsked);

        _time.Advance(TimeSpan.FromHours(2));
        await Round();
        Assert.Single(_installed);
    }

    [Fact]
    public async Task A_newer_version_than_the_one_that_failed_is_tried_at_once()
    {
        UpdateNotes.Failed(_folder, "0.2.0", _time.GetUtcNow());
        await Round();
        Assert.Empty(_installed);
        _told = Update with { Version = "0.2.1" };
        await Round();
        Assert.Single(_installed);
    }

    [Fact]
    public async Task A_download_that_broke_off_goes_on_where_it_stopped()
    {
        _server.BreaksOffAfter = 60_000;
        Assert.Equal(TimeSpan.FromMinutes(1), await Round());
        Assert.Empty(_installed);

        // Also after a restart of the program.
        await NewDesk("0.1.0").RunOnceAsync(CancellationToken.None);
        Assert.Single(_installed);
        Assert.Equal([0, 60_000], _server.FetchedFrom);
    }

    /// <summary>A power cut can leave nothing but zeros at the end of a file.</summary>
    [Fact]
    public async Task A_part_that_was_damaged_is_fetched_once_more_from_the_beginning()
    {
        var part = Path.Combine(_folder, "0.2.0.part");
        File.WriteAllBytes(part, new byte[500]);
        await Round();
        Assert.Empty(_installed);
        await Round();
        Assert.Single(_installed);
        Assert.Equal([500, 0], _server.FetchedFrom);
    }

    [Fact]
    public async Task A_file_that_is_wrong_and_always_breaks_off_is_not_fetched_without_end()
    {
        _server.NewProgram = [.. NewProgram[..^1], (byte)(NewProgram[^1] ^ 1)];
        for (var i = 0; i < 2; i++)
        {
            _server.BreaksOffAfter = 60_000;
            await Round();
            await Round();
        }

        Assert.True(UpdateNotes.HasFailed(_folder, "0.2.0", _time.GetUtcNow()));
    }

    // ---- whether the new version works

    [Fact]
    public void A_version_that_the_site_answered_works() => Assert.True(new UpdateWatch().Look(isOn: true, hasArrived: true, () => true));

    [Fact]
    public void A_version_that_stops_twice_does_not_work()
    {
        var watch = new UpdateWatch();
        Assert.Null(Watch(watch, 5, isOn: true));
        Assert.Null(Watch(watch, 5, isOn: false));
        Assert.Null(Watch(watch, 5, isOn: true));
        Assert.False(Watch(watch, 1, isOn: false));
    }

    /// <summary>After half an hour without internet the program itself may try again only after 15 minutes.</summary>
    [Fact]
    public void A_version_gets_longer_than_its_own_longest_wait_to_reach_a_site_that_is_there()
    {
        var watch = new UpdateWatch();
        Assert.Null(Watch(watch, 16 * 60, answers: true));
        Assert.Null(Watch(watch, 60, answers: false));
        Assert.Null(Watch(watch, 16 * 60, answers: true));
        Assert.False(Watch(watch, 60, answers: true));
    }

    [Fact]
    public void Without_internet_a_version_that_stays_on_for_an_hour_may_stay()
    {
        var watch = new UpdateWatch();
        Assert.Null(Watch(watch, 3599, answers: false));
        Assert.True(Watch(watch, 1, answers: false));

        var off = new UpdateWatch();
        Assert.False(Watch(off, 3600, isOn: false));
    }

    private static bool? Watch(UpdateWatch watch, int seconds, bool isOn = true, bool answers = false)
    {
        for (var i = 1; i < seconds; i++)
        {
            Assert.Null(watch.Look(isOn, hasArrived: false, () => answers));
        }

        return watch.Look(isOn, hasArrived: false, () => answers);
    }

    [Fact]
    public async Task Without_internet_it_waits_longer_each_time()
    {
        _server.IsOnline = false;
        Assert.Equal([1, 2, 4, 8, 15, 15], await Minutes(6));
        _server.IsOnline = true;
        await Round();
        Assert.Single(_installed);
    }

    /// <summary>The scheduler may still be copying the file into the store.</summary>
    [Fact]
    public async Task It_waits_for_a_file_that_the_site_does_not_have_yet()
    {
        _server.NewProgram = null;
        Assert.Equal([1, 2], await Minutes(2));
        _server.NewProgram = NewProgram;
        await Round();
        Assert.Single(_installed);
    }

    [Fact]
    public async Task What_the_site_refuses_is_asked_again_only_later()
    {
        _server.RefusesUpdateLink = true;
        Assert.Equal([1, 2, 4], await Minutes(3));
        _server.KeyCancelled = true;
        await Round();
        Assert.Empty(_installed);
    }

    [Fact]
    public async Task A_version_that_was_held_back_meanwhile_is_not_installed()
    {
        _server.WhileFetching = () => _told = null;
        await Round();
        Assert.Empty(_installed);

        // It goes on without a second download when it is let go.
        _told = Update;
        await Round();
        Assert.Single(_installed);
        Assert.Equal([0], _server.FetchedFrom);
    }

    [Fact]
    public async Task It_does_not_cut_off_a_clip_or_a_live_view()
    {
        _isBusy = true;
        Assert.Equal(TimeSpan.FromMinutes(1), await Round());
        Assert.Empty(_installed);
        _isBusy = false;
        await Round();
        Assert.Single(_installed);
        Assert.Equal([0], _server.FetchedFrom);
    }

    [Fact]
    public async Task A_disk_without_room_is_left_alone()
    {
        _free = 200_000;
        Assert.Equal(TimeSpan.FromHours(1), await Round());
        Assert.Empty(_server.FetchedFrom);
    }

    /// <summary>The install stops this program. When it is still here, it didn't work.</summary>
    [Fact]
    public async Task An_install_that_never_came_counts_as_failed()
    {
        Assert.Equal(TimeSpan.FromMinutes(15), await Round());
        await Round();
        await Round();
        Assert.Single(_installed);
        Assert.True(UpdateNotes.HasFailed(_folder, "0.2.0", _time.GetUtcNow()));
    }

    [Fact]
    public async Task An_install_that_can_not_begin_counts_as_failed()
    {
        _whenInstalling = () => throw new IOException("An antivirus is at it.");
        await Round();
        await Round();
        Assert.Equal(1, _server.UpdateLinksAsked);
        Assert.Equal("IOException", _desk.Problem);
    }

    [Fact]
    public async Task What_is_left_of_another_version_goes()
    {
        File.WriteAllText(Path.Combine(_folder, "0.1.5.part"), "half of it");
        await Round();
        Assert.Empty(Directory.GetFiles(_folder, "*.part"));
    }

    [Fact]
    public void A_note_from_a_clock_that_ran_ahead_does_not_hold_for_years()
    {
        UpdateNotes.Failed(_folder, "0.2.0", _time.GetUtcNow().AddYears(3));
        Assert.False(UpdateNotes.HasFailed(_folder, "0.2.0", _time.GetUtcNow()));
        File.WriteAllText(Path.Combine(_folder, "failed.txt"), "not a note");
        Assert.False(UpdateNotes.HasFailed(_folder, "0.2.0", _time.GetUtcNow()));
    }

    [Fact]
    public void The_new_version_says_once_that_the_site_answered_it()
    {
        Assert.False(UpdateNotes.HasArrived(_folder, "0.2.0"));
        UpdateNotes.Arrived(_folder, "0.2.0");
        Assert.True(UpdateNotes.HasArrived(_folder, "0.2.0"));
        Assert.False(UpdateNotes.HasArrived(_folder, "0.3.0"));
        UpdateNotes.ForgetArrival(_folder);
        Assert.False(UpdateNotes.HasArrived(_folder, "0.2.0"));
    }

    [Fact]
    public async Task The_heartbeat_passes_an_update_on_for_two_minutes_and_never_during_a_removal()
    {
        var store = new MemoryStore { DeviceKey = StandInServer.IssuedKey };
        _server.Commands = [Update];
        var loop = new AgentLoop(_server, store, _time, new PcFacts("DEMO-PC-01", "10.0.19045", "0.1.0", "1"), "");
        Assert.Null(loop.Update);
        await loop.RunOnceAsync(CancellationToken.None);
        Assert.Equal(Update, loop.Update);
        _time.Advance(TimeSpan.FromMinutes(3));
        Assert.Null(loop.Update);

        await loop.RunOnceAsync(CancellationToken.None);
        Assert.False(loop.IsWatchedOrRecorded);
        _server.Commands = [Update, new AgentCommand(AgentCommand.Record, Guid.NewGuid(), Screen: 1, Seconds: 60)];
        await loop.RunOnceAsync(CancellationToken.None);
        Assert.True(loop.IsWatchedOrRecorded);
        loop.Leave(Guid.NewGuid());
        Assert.Null(loop.Update);
    }

    // ---- over the wire

    [Fact]
    public async Task A_file_is_fetched_from_where_it_broke_off_and_never_with_the_key()
    {
        var store = new Store(NewProgram);
        using var server = new HttpServerConnection(new Uri("https://stand-in.invalid"), store);
        var path = Path.Combine(_folder, "file");
        File.WriteAllBytes(path, NewProgram[..40_000]);
        Assert.True(await server.FetchAsync("https://files.invalid/x", path, NewProgram.Length, CancellationToken.None));
        Assert.Equal(NewProgram, File.ReadAllBytes(path));
        Assert.Equal((40_000, null), (store.From, store.Key));
    }

    /// <summary>A store that sends all of it again, whatever was asked.</summary>
    [Fact]
    public async Task A_file_that_comes_whole_is_not_put_behind_the_part_that_was_there()
    {
        using var server = new HttpServerConnection(new Uri("https://stand-in.invalid"), new Store(NewProgram) { SendsAll = true });
        var path = Path.Combine(_folder, "file");
        File.WriteAllBytes(path, NewProgram[..40_000]);
        Assert.True(await server.FetchAsync("https://files.invalid/x", path, NewProgram.Length, CancellationToken.None));
        Assert.Equal(NewProgram, File.ReadAllBytes(path));
    }

    [Fact]
    public async Task A_file_that_is_longer_than_was_said_does_not_fill_the_disk()
    {
        using var server = new HttpServerConnection(new Uri("https://stand-in.invalid"), new Store(NewProgram));
        var path = Path.Combine(_folder, "file");
        Assert.False(await server.FetchAsync("https://files.invalid/x", path, 50_000, CancellationToken.None));
        Assert.True(new FileInfo(path).Length <= 50_000);
    }

    [Theory]
    [InlineData("http://files.invalid/x")]
    [InlineData("file:///etc/passwd")]
    [InlineData("nonsense")]
    public async Task A_file_comes_only_over_https(string link)
    {
        using var server = new HttpServerConnection(new Uri("https://stand-in.invalid"), new Store(NewProgram));
        Assert.False(await server.FetchAsync(link, Path.Combine(_folder, "file"), NewProgram.Length, CancellationToken.None));
    }

    private static AgentCommand Command(string version, byte[] file) =>
        new(AgentCommand.UpdateProgram, Version: version, Sha256: Convert.ToHexStringLower(SHA256.HashData(file)));

    private UpdateDesk NewDesk(string version) => new(_server, _time, version, _folder, () => _told, () => StandInServer.IssuedKey, () => _isBusy, Install, () => _free);

    private void Install(string file, string version)
    {
        _whenInstalling?.Invoke();
        _installed.Add((version, File.ReadAllBytes(file)));
        File.Delete(file);
    }

    private Task<TimeSpan> Round() => _desk.RunOnceAsync(CancellationToken.None);

    private async Task<List<double>> Minutes(int rounds)
    {
        var waits = new List<double>();
        for (var i = 0; i < rounds; i++)
        {
            waits.Add((await Round()).TotalMinutes);
        }

        return waits;
    }

    private sealed class Store(byte[] file) : HttpMessageHandler
    {
        public bool SendsAll { get; init; }

        public long From { get; private set; }

        public string? Key { get; private set; }

        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
        {
            Key = request.Headers.Authorization?.ToString();
            From = SendsAll ? 0 : request.Headers.Range?.Ranges.Single().From ?? 0;
            return Task.FromResult(new HttpResponseMessage(From > 0 ? HttpStatusCode.PartialContent : HttpStatusCode.OK)
            {
                Content = new ByteArrayContent(file[(int)From..]),
            });
        }
    }
}
