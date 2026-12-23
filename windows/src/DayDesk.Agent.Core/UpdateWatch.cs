namespace DayDesk.Agent.Core;

/// <summary>
/// Decides whether a version that was just installed works. It works when the site has answered it. It doesn't when it
/// stops twice, or when the site answers others for longer than the program ever waits before it tries again.
/// </summary>
public sealed class UpdateWatch
{
    private const int SecondsBetweenQuestions = 60;

    /// <summary>The program tries again after 15 minutes at the latest (AgentLoop).</summary>
    private const int MostAnswers = 17;

    /// <summary>Without internet nobody can say more than that it stays on.</summary>
    private const int LongestSeconds = 3600;

    private int _seconds;
    private int _stops;
    private int _answers;
    private bool _wasOn = true;

    /// <summary>Call it once a second, counted while the PC is awake. Null while it isn't decided.</summary>
    /// <param name="answers">Whether the site answers a PC now. Asked once a minute.</param>
    public bool? Look(bool isOn, bool hasArrived, Func<bool> answers)
    {
        if (hasArrived)
        {
            return true;
        }

        // Windows starts it again by itself. Once can have another reason.
        if (_wasOn && !isOn && ++_stops == 2)
        {
            return false;
        }

        _wasOn = isOn;
        if (++_seconds % SecondsBetweenQuestions == 0)
        {
            _answers = answers() ? _answers + 1 : 0;
            if (_answers == MostAnswers)
            {
                return false;
            }
        }

        return _seconds >= LongestSeconds ? isOn : null;
    }
}
