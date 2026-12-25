namespace DayDesk.Agent.Core;

/// <summary>
/// When a print job came, and the ones of the same name before and after it. Windows makes a job's file 2 to 37 milliseconds
/// before it writes down when the job came, as measured with 3,100 receipts on a busy PC. So the file says which job it is.
/// About one time in 500 on a PC that is busy all over it loses its turn in between, for up to 4.7 seconds.
/// </summary>
public sealed record JobTime(DateTime SentAt, DateTime? PreviousAt = null, DateTime? NextAt = null)
{
    /// <summary>The longest that was seen, among 5,800 receipts, is 4.7 seconds.</summary>
    public static readonly TimeSpan LostTurnAtMost = TimeSpan.FromSeconds(6);

    private static readonly TimeSpan MadeAheadAtMost = TimeSpan.FromMilliseconds(250);

    /// <summary>Windows' clock doesn't move at each look.</summary>
    internal static readonly TimeSpan SameMoment = TimeSpan.FromMilliseconds(20);

    /// <summary>Two that come within this time can't be told apart by it.</summary>
    private static readonly TimeSpan TooClose = TimeSpan.FromMilliseconds(50);

    /// <summary>In a file that Windows uses again something is seen only once it is written, and that can be late.</summary>
    private static readonly TimeSpan WrittenLater = TimeSpan.FromSeconds(3);

    /// <summary>What is seen in a file that is used again so soon after a job can still be that job's.</summary>
    private static readonly TimeSpan SeenLate = TimeSpan.FromMilliseconds(250);

    /// <param name="others">When the other jobs of the same name came.</param>
    /// <returns>Null when another one came at the same moment.</returns>
    public static JobTime? Of(DateTime sentAt, IEnumerable<DateTime?> others)
    {
        var known = others.OfType<DateTime>().ToList();
        return known.Exists(o => (o - sentAt).Duration() < TooClose) ? null
            : new JobTime(sentAt, known.Where(o => o < sentAt).Select(o => (DateTime?)o).Max(), known.Where(o => o > sentAt).Select(o => (DateTime?)o).Min());
    }

    /// <summary>Whether something is from before this job.</summary>
    public bool IsBefore(DateTime beganAt) => beganAt < SentAt - MadeAheadAtMost;

    /// <summary>Whether a file of this job's name is its own: it began with it, and all of it was there before the next one came.</summary>
    /// <param name="beganAt">When the file was made, or when something was seen again in a file that is used again.</param>
    /// <param name="changedAt">When what is in it now was seen first.</param>
    public bool Has(DateTime beganAt, bool isUsedAgain, DateTime changedAt) =>
        !(changedAt >= NextAt - SameMoment) && (isUsedAgain
            ? beganAt >= SentAt - SameMoment && beganAt <= SentAt + WrittenLater && !(beganAt <= PreviousAt + SeenLate)
            : !IsBefore(beganAt) && beganAt <= SentAt + SameMoment && !(beganAt <= PreviousAt + SameMoment));

    /// <summary>
    /// Whether it can be its own although it was made seconds before, because Windows lost its turn in between. It is only
    /// certain when each job of this PC is known: the file could be another's.
    /// </summary>
    /// <param name="seenAt">When something was seen in it first. Windows writes only after it has written down when the job came.</param>
    public bool MayHave(DateTime beganAt, bool isUsedAgain, DateTime seenAt, DateTime changedAt) =>
        Has(beganAt, isUsedAgain, changedAt)
        || (!isUsedAgain && IsBefore(beganAt) && beganAt >= SentAt - LostTurnAtMost && seenAt >= SentAt
            && !(beganAt <= PreviousAt + SameMoment) && !(changedAt >= NextAt - SameMoment));
}
