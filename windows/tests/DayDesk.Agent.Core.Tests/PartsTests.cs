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
    }

    [Fact]
    public async Task The_heartbeat_waits_its_time_and_goes_at_once_when_asked_but_at_most_every_two_seconds()
    {
        var time = new FakeTimeProvider();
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
        pacer.Nudge();
        pacer.Nudge();
        await Pass(time, 10);
        await stop.CancelAsync();
        await running;

        // At 0 and 60 by itself. Asked at 61, a second after the last round, so it waits until 62.
        Assert.Equal([0, 60, 62], rounds);
    }

    [Fact]
    public async Task Something_asked_during_a_round_gets_a_round_of_its_own()
    {
        var time = new FakeTimeProvider();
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

        await Pass(time, 3);
        await stop.CancelAsync();
        await running;

        Assert.Equal(2, rounds);
    }

    private static async Task Pass(FakeTimeProvider time, int seconds)
    {
        for (var second = 0; second < seconds; second++)
        {
            await Task.Delay(5, TestContext.Current.CancellationToken);
            time.Advance(TimeSpan.FromSeconds(1));
        }

        await Task.Delay(5, TestContext.Current.CancellationToken);
    }
}
