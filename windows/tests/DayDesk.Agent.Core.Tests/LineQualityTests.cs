using DayDesk.Agent.Core;
using Microsoft.Extensions.Time.Testing;
using Xunit;

namespace DayDesk.Agent.Tests;

/// <summary>M6: on a slow line the quality of the video drops, not the video.</summary>
public sealed class LineQualityTests
{
    private readonly FakeTimeProvider _time = new();
    private readonly LineQuality _line;

    public LineQualityTests() => _line = new LineQuality(_time);

    private void Hear(double lost, int seconds)
    {
        for (var i = 0; i < seconds; i++)
        {
            _time.Advance(TimeSpan.FromSeconds(1));
            _line.Heard(lost);
        }
    }

    [Fact]
    public void A_good_line_keeps_the_best_picture()
    {
        Hear(0.01, 300);
        Assert.Equal(LineQuality.Best, _line.BitsASecond);
    }

    [Fact]
    public void It_drops_at_once_and_then_step_by_step_but_never_to_nothing()
    {
        Hear(0.3, 1);
        Assert.Equal(LineQuality.Best / 2, _line.BitsASecond);
        Hear(0.3, 2);
        Assert.Equal(LineQuality.Best / 2, _line.BitsASecond);
        Hear(0.3, 60);
        Assert.Equal(LineQuality.Least, _line.BitsASecond);
    }

    [Fact]
    public void It_comes_back_slowly_when_nothing_gets_lost()
    {
        Hear(0.3, 60);
        Hear(0, 15);
        Assert.Equal(LineQuality.Least, _line.BitsASecond);
        Hear(0, 10);
        Assert.InRange(_line.BitsASecond, LineQuality.Least + 1, LineQuality.Best / 2);
        Hear(0, 300);
        Assert.Equal(LineQuality.Best, _line.BitsASecond);
    }
}
