namespace DayDesk.Agent.Core;

public enum HelperEnd
{
    /// <summary>Ended while the person stays signed in, and the program knows no reason of its own.</summary>
    ByPerson,

    /// <summary>It failed, never answered, or the service ended it.</summary>
    Trouble,

    /// <summary>Windows is signing the person out.</summary>
    SigningOut,

    /// <summary>An antivirus didn't let it start.</summary>
    HeldBack,
}

/// <summary>
/// Decides when a helper that ended starts again, and whether the site hears of it. One that someone
/// ends comes back at once. One with trouble of its own rests longer each time, so it can't keep the
/// PC busy, and the site hears of it only when it goes on: then nothing is recorded, whatever the reason.
/// </summary>
public sealed class HelperCare(TimeProvider time)
{
    private static readonly TimeSpan FirstRest = TimeSpan.FromSeconds(10);
    private static readonly TimeSpan LongestRest = TimeSpan.FromMinutes(15);
    private static readonly TimeSpan RanWell = TimeSpan.FromMinutes(10);
    private const int TroubleUntilReported = 3;

    private long _startedAt;
    private long _endedAt;
    private int _troubles;
    private TimeSpan _rest = TimeSpan.Zero;

    public bool MayStart => _rest == TimeSpan.Zero || time.GetElapsedTime(_endedAt) >= _rest;

    public void Started() => _startedAt = time.GetTimestamp();

    /// <summary>Says whether the site must hear of it.</summary>
    public bool Ended(HelperEnd how)
    {
        _endedAt = time.GetTimestamp();
        if (how is not (HelperEnd.Trouble or HelperEnd.HeldBack))
        {
            _troubles = 0;
            _rest = TimeSpan.Zero;
            return how == HelperEnd.ByPerson;
        }

        _troubles = time.GetElapsedTime(_startedAt) >= RanWell ? 1 : _troubles + 1;
        var rest = FirstRest * Math.Pow(2, Math.Min(_troubles - 1, 10));
        _rest = rest < LongestRest ? rest : LongestRest;
        return how == HelperEnd.HeldBack || _troubles >= TroubleUntilReported;
    }
}
