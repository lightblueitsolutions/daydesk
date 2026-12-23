namespace DayDesk.Agent.Core;

/// <summary>
/// Server time: that of the last check-in, and how long Windows has been running since. The PC's own
/// clock is used only until the first check-in after a start, with the error that it had the last time.
/// </summary>
public sealed class ServerClock
{
    private static readonly TimeSpan FlagAbove = TimeSpan.FromMinutes(5);

    /// <summary>A reply takes a moment to arrive, so a small difference says nothing.</summary>
    private static readonly TimeSpan Noise = TimeSpan.FromSeconds(2);

    private readonly TimeProvider _time;
    private readonly Lock _gate = new();
    private DateTimeOffset _then;
    private long _at;
    private bool _isSure;

    public ServerClock(TimeProvider time, TimeSpan lastOffset = default)
    {
        _time = time;
        Offset = lastOffset;
        GuessedStart = _then = time.GetUtcNow() - lastOffset;
        _at = time.GetTimestamp();
    }

    /// <summary>How far ahead the PC's clock is. Negative when it is behind.</summary>
    public TimeSpan Offset { get; private set; }

    public bool IsFlagged => Offset.Duration() > FlagAbove;

    internal DateTimeOffset GuessedStart { get; }

    public DateTimeOffset ServerNow()
    {
        lock (_gate)
        {
            return _then + _time.GetElapsedTime(_at);
        }
    }

    /// <summary>The first time after a start it answers with how much must be added to the times that were guessed.</summary>
    internal TimeSpan? Learn(DateTimeOffset serverTime)
    {
        lock (_gate)
        {
            Offset = _time.GetUtcNow() - serverTime;
            var wrongBy = serverTime - (_then + _time.GetElapsedTime(_at));
            var isFirst = !_isSure;
            _isSure = true;
            if (isFirst || wrongBy.Duration() > Noise)
            {
                _then = serverTime;
                _at = _time.GetTimestamp();
            }

            return isFirst ? wrongBy : null;
        }
    }
}
