namespace DayDesk.Agent.Core;

/// <summary>
/// How much video a viewer's line can take. A browser says about each second how much of it got lost. When that is
/// a lot, the picture becomes coarser at once, and finer again in small steps after a time without trouble.
/// </summary>
public sealed class LineQuality(TimeProvider time)
{
    public const int Best = 2_000_000;
    public const int Least = 250_000;

    private const double TooMuch = 0.08;

    /// <summary>What was sent before the last change still arrives for a moment, and says nothing about the change.</summary>
    private static readonly TimeSpan AfterAChange = TimeSpan.FromSeconds(3);
    private static readonly TimeSpan UntilBetter = TimeSpan.FromSeconds(20);

    private readonly Lock _gate = new();
    private long? _changedAt;
    private int _bits = Best;

    public int BitsASecond
    {
        get
        {
            lock (_gate)
            {
                return _bits;
            }
        }
    }

    /// <param name="lost">0 to 1.</param>
    public void Heard(double lost)
    {
        lock (_gate)
        {
            var since = _changedAt is { } at ? time.GetElapsedTime(at) : TimeSpan.MaxValue;
            if (lost > TooMuch && since > AfterAChange)
            {
                Change(_bits / 2);
            }
            else if (lost <= TooMuch && since > UntilBetter && _bits < Best)
            {
                Change(_bits * 3 / 2);
            }
        }
    }

    private void Change(int bits)
    {
        _bits = Math.Clamp(bits, Least, Best);
        _changedAt = time.GetTimestamp();
    }
}
