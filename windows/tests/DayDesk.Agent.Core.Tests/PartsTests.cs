using System.IO.Pipelines;
using DayDesk.Agent.Core;
using Microsoft.Extensions.Time.Testing;
using Xunit;

namespace DayDesk.Agent.Tests;

/// <summary>How the service and its helper talk, and how the heartbeat waits.</summary>
public sealed class PartsTests
{
    [Fact]
    public async Task Messages_arrive_whole_and_in_order()
    {
        var pipe = new Pipe();
        var writer = new Frames(pipe.Writer.AsStream());
        var reader = new Frames(pipe.Reader.AsStream());
        var orders = new HelperOrders(Capture: false, new NoticeOrder(1, "Démo Exports हिन्दी", IsOwnPc: true));

        await writer.WriteAsync(orders, CancellationToken.None);
        await writer.WriteAsync(new HelperOrders(Capture: true, Notice: null), CancellationToken.None);
        await pipe.Writer.CompleteAsync();

        Assert.Equal(orders, await reader.ReadAsync<HelperOrders>(CancellationToken.None));
        Assert.Equal(new HelperOrders(Capture: true, Notice: null), await reader.ReadAsync<HelperOrders>(CancellationToken.None));
        Assert.Null(await reader.ReadAsync<HelperOrders>(CancellationToken.None));
    }

    [Theory]
    [InlineData(new byte[] { 0xff, 0xff, 0xff, 0x7f })]
    [InlineData(new byte[] { 0xff, 0xff, 0xff, 0xff })]
    [InlineData(new byte[] { 0, 0, 0, 0 })]
    [InlineData(new byte[] { 3, 0, 0, 0, 1, 2, 3 })]
    [InlineData(new byte[] { 4, 0, 0, 0, (byte)'n', (byte)'u', (byte)'l', (byte)'l' })]
    public async Task Nonsense_from_a_helper_is_refused(byte[] bytes)
    {
        await Assert.ThrowsAsync<InvalidDataException>(
            () => new Frames(new MemoryStream(bytes)).ReadAsync<HelperReport>(CancellationToken.None));
    }

    [Fact]
    public void A_helper_that_someone_ends_comes_back_at_once_and_the_site_hears_of_it()
    {
        var care = new HelperCare(new FakeTimeProvider());
        Assert.True(care.MayStart);
        for (var i = 0; i < 20; i++)
        {
            care.Started();
            Assert.True(care.Ended(HelperEnd.ByPerson));
            Assert.True(care.MayStart);
        }

        Assert.False(care.Ended(HelperEnd.SigningOut));
    }

    [Fact]
    public void A_helper_with_trouble_rests_longer_each_time_and_is_reported_when_it_goes_on()
    {
        var time = new FakeTimeProvider();
        var care = new HelperCare(time);
        var rests = new List<int>();
        var told = new List<bool>();
        for (var i = 0; i < 9; i++)
        {
            care.Started();
            told.Add(care.Ended(HelperEnd.Trouble));
            var rest = 0;
            for (; !care.MayStart; rest++)
            {
                time.Advance(TimeSpan.FromSeconds(1));
            }

            rests.Add(rest);
        }

        Assert.Equal([10, 20, 40, 80, 160, 320, 640, 900, 900], rests);
        Assert.Equal([false, false, true, true, true, true, true, true, true], told);

        care.Started();
        time.Advance(TimeSpan.FromMinutes(30));
        Assert.False(care.Ended(HelperEnd.Trouble));

        // An antivirus that holds it back is no trouble of its own.
        Assert.True(care.Ended(HelperEnd.HeldBack));
        Assert.False(care.MayStart);
        time.Advance(TimeSpan.FromSeconds(20));
        Assert.True(care.MayStart);
    }

    [Theory]
    [InlineData(System.Net.Sockets.SocketError.AccessDenied, true)]
    [InlineData(System.Net.Sockets.SocketError.HostUnreachable, false)]
    [InlineData(System.Net.Sockets.SocketError.TimedOut, false)]
    public void Only_a_firewall_says_that_the_program_may_not_go_out(System.Net.Sockets.SocketError why, bool isHeldBack)
    {
        var problem = new HttpRequestException("No way out.", new System.Net.Sockets.SocketException((int)why));
        Assert.Equal(isHeldBack, HttpServerConnection.IsHeldBack(problem));
    }

    [Fact]
    public async Task The_heartbeat_waits_its_time_and_goes_at_once_when_asked_but_at_most_every_two_seconds()
    {
        var time = new WatchedTime();
        var pacer = new Pacer(time);
        var start = time.GetUtcNow();
        var rounds = new List<double>();
        using var stop = new CancellationTokenSource();
        var running = pacer.RunAsync(
            _ =>
            {
                rounds.Add((time.GetUtcNow() - start).TotalSeconds);
                return Task.FromResult(TimeSpan.FromMinutes(1));
            },
            stop.Token);

        await Pass(time, 61);
        var waits = time.Waits;
        pacer.Nudge();
        pacer.Nudge();
        await Until(() => time.Waits > waits);
        await Pass(time, 10);
        await stop.CancelAsync();
        await running;

        // At 0 and 60 by itself. Asked at 61, a second after the last round, so it waits until 62.
        Assert.Equal([0, 60, 62], rounds);
    }

    [Fact]
    public async Task Something_asked_during_a_round_gets_a_round_of_its_own()
    {
        var time = new WatchedTime();
        var pacer = new Pacer(time);
        var rounds = 0;
        using var stop = new CancellationTokenSource();
        var running = pacer.RunAsync(
            _ =>
            {
                if (++rounds == 1)
                {
                    pacer.Nudge();
                }

                return Task.FromResult(TimeSpan.FromMinutes(1));
            },
            stop.Token);

        await Until(() => time.Waits == 2); // The minute, and then the two seconds.
        await Pass(time, 3);
        await stop.CancelAsync();
        await running;

        Assert.Equal(2, rounds);
    }

    /// <summary>Lets time go on only once the heartbeat waits for it, however busy the machine is.</summary>
    private static async Task Pass(WatchedTime time, int seconds)
    {
        for (var second = 0; second < seconds; second++)
        {
            await Until(() => time.IsWaitedFor);
            time.Advance(TimeSpan.FromSeconds(1));
        }

        await Until(() => time.IsWaitedFor);
    }

    private static async Task Until(Func<bool> done)
    {
        for (var tries = 0; !done(); tries++)
        {
            Assert.True(tries < 2000, "The heartbeat didn't get there in 10 seconds.");
            await Task.Delay(tries < 20 ? 0 : 5, TestContext.Current.CancellationToken);
        }
    }

    /// <summary>Knows how many waits were begun, and whether one is still going on.</summary>
    private sealed class WatchedTime : FakeTimeProvider
    {
        private int _begun;
        private int _over;

        public int Waits => Volatile.Read(ref _begun);

        public bool IsWaitedFor => Volatile.Read(ref _begun) > Volatile.Read(ref _over);

        public override ITimer CreateTimer(TimerCallback callback, object? state, TimeSpan dueTime, TimeSpan period)
        {
            var wait = new Wait(this);
            wait.Timer = base.CreateTimer(
                given =>
                {
                    wait.End();
                    callback(given);
                },
                state, dueTime, period);
            Interlocked.Increment(ref _begun);
            return wait;
        }

        private sealed class Wait(WatchedTime time) : ITimer
        {
            private int _ended;

            public ITimer? Timer { get; set; }

            public void End()
            {
                if (Interlocked.Exchange(ref _ended, 1) == 0)
                {
                    Interlocked.Increment(ref time._over);
                }
            }

            public bool Change(TimeSpan dueTime, TimeSpan period) => Timer!.Change(dueTime, period);

            public void Dispose()
            {
                End();
                Timer!.Dispose();
            }

            public async ValueTask DisposeAsync()
            {
                End();
                await Timer!.DisposeAsync();
            }
        }
    }
}
