namespace DayDesk.Agent.Core;

/// <summary>What time it was at one moment of Windows' own running time, and whether the site said so.</summary>
public sealed record TimeBase(DateTimeOffset Then, long At, bool IsSure)
{
    public DateTimeOffset Now(TimeProvider time) => Then + time.GetElapsedTime(At);
}

/// <summary>
/// Server time: that of the last check-in, and how long Windows has been running since. The PC's own
/// clock is used only until the first check-in after a start, with the error that it had the last time.
/// </summary>
public sealed class ServerClock
{
    private static readonly TimeSpan FlagAbove = TimeSpan.FromMinutes(5);

    /// <summary>A reply takes a moment to arrive, so being a little behind says nothing.</summary>
    private static readonly TimeSpan Noise = TimeSpan.FromSeconds(2);

    private readonly TimeProvider _time;
    private readonly Lock _gate = new();
    private volatile TimeBase _base;

    public ServerClock(TimeProvider time, TimeSpan lastOffset = default)
    {
        _time = time;
        Offset = lastOffset;
        GuessedStart = time.GetUtcNow() - lastOffset;
        _base = new TimeBase(GuessedStart, time.GetTimestamp(), IsSure: false);
        Guess = new TimeGuess(Guid.NewGuid(), lastOffset);
    }

    /// <summary>How far ahead the PC's clock is. Negative when it is behind.</summary>
    public TimeSpan Offset { get; private set; }

    public bool IsFlagged => Offset.Duration() > FlagAbove;

    public TimeBase Base => _base;

    /// <summary>What was guessed at the start of this run.</summary>
    public TimeGuess Guess { get; }

    internal DateTimeOffset GuessedStart { get; }

    public DateTimeOffset ServerNow() => _base.Now(_time);

    /// <summary>
    /// The first time after a start it answers with how much must be added to the times that were guessed.
    /// Took is how long the site needed to answer: its time was right at some moment within it.
    /// </summary>
    public TimeSpan? Learn(DateTimeOffset serverTime, TimeSpan took = default)
    {
        lock (_gate)
        {
            Offset = _time.GetUtcNow() - serverTime;
            var now = _time.GetTimestamp();
            var wrongBy = serverTime - (_base.Then + _time.GetElapsedTime(_base.At, now));
            var isFirst = !_base.IsSure;
            if (isFirst || wrongBy > Noise || wrongBy < -took)
            {
                _base = new TimeBase(serverTime, now, IsSure: true);
            }

            return isFirst ? wrongBy : null;
        }
    }
}
