using System.Text.Json.Serialization;
using System.Text.RegularExpressions;

namespace DayDesk.Agent.Core;

public enum MinuteState
{
    Active,
    Locked,

    /// <summary>Private time was on for any part of it.</summary>
    Private,
}

/// <summary>One minute that is over. Counts only: which keys were pressed is never known outside the helper's own memory.</summary>
public sealed record MinuteRow(DateTimeOffset At, string Account, MinuteState State, int Keys, int Clicks, bool Mouse);

/// <summary>What was in front, from when to when.</summary>
public sealed record AppPiece(
    Guid Id, string Account, DateTimeOffset From, DateTimeOffset To, string App, string? Title, string? Address, bool PrivateWindow);

/// <summary>The window in front as the helper sees it.</summary>
public sealed partial record FrontWindow(string App, string? Title = null, string? Address = null, bool IsPrivate = false)
{
    private const int LongestApp = 120;
    private const int LongestTitle = 300;
    private const int LongestAddress = 2000;

    /// <summary>
    /// As it may be kept: no title of a private window, no name and password in an address, no words that
    /// aren't an address, nothing that the site can't store.
    /// </summary>
    public FrontWindow Cleaned() => new(
        Words.Clean(App, LongestApp) ?? "Unknown program",
        IsPrivate ? null : Words.Clean(Title, LongestTitle),
        Words.Clean(Website(Address), LongestAddress),
        IsPrivate);

    /// <summary>Only a website. The site keeps no address of a file or of a browser's own page either.</summary>
    private static string? Website(string? address)
    {
        var bare = address is null ? string.Empty : NameAndPassword().Replace(address.Trim(), "$1");
        return LikeAWebsite().IsMatch(bare) ? bare : null;
    }

    [GeneratedRegex(@"^(https?://[^\s/?#]+|([^\s/:?#]+\.[^\s/:?#]+|localhost)(:\d+)?)(?=[/?#]|$)", RegexOptions.IgnoreCase)]
    private static partial Regex LikeAWebsite();

    [GeneratedRegex("^([a-z][a-z0-9+.-]*://)?[^/?#]*@", RegexOptions.IgnoreCase)]
    private static partial Regex NameAndPassword();
}

/// <summary>What the helper saw in about one second. Window is null when nothing is in front.</summary>
/// <param name="Named">What a productivity profile could say something about, or null.</param>
/// <param name="IsNewVisit">It was closed since it was last in front.</param>
public sealed record Sample(int Keys, int Clicks, bool Mouse, FrontWindow? Window, ProfileName? Named = null, bool IsNewVisit = false);

/// <summary>That the times were guessed: in which run of the program, and how far ahead it took the PC's clock to be.</summary>
public sealed record TimeGuess(Guid Run, TimeSpan ClockOffset);

/// <summary>A few minutes of activity, as they are kept on the PC until the site has them.</summary>
public sealed record ActivityPart(IReadOnlyList<MinuteRow> Minutes, IReadOnlyList<AppPiece> Apps, TimeGuess? Guess = null, PcLogs? Logs = null, RuleNews? Said = null)
{
    [JsonIgnore]
    public bool IsEmpty => Minutes.Count + Apps.Count + AllLogs.Count() == 0 && Said is null;

    [JsonIgnore]
    internal DateTimeOffset Begins => Minutes.Select(m => m.At).Concat(Apps.Select(a => a.From)).Concat(AllLogs.Select(l => l.Begins)).Concat(Fires.Select(f => f.At))
        .Concat(IdleAnswers.Select(i => i.From)).Concat(AnsweredAt).Min();

    [JsonIgnore]
    internal DateTimeOffset Ends => Minutes.Select(m => m.At).Concat(Apps.Select(a => a.To)).Concat(AllLogs.Select(l => l.Ends)).Concat(Fires.Select(f => f.At))
        .Concat(IdleAnswers.Select(i => i.To)).Concat(AnsweredAt).Max();

    /// <summary>The fingerprints of everyone in it.</summary>
    [JsonIgnore]
    internal IEnumerable<string> Accounts =>
        Minutes.Select(m => m.Account).Concat(Apps.Select(a => a.Account)).Concat(AllLogs.Select(l => l.Account).OfType<string>())
            .Concat(Fires.Select(f => f.Account).OfType<string>()).Concat(Said?.Answers?.Select(a => a.Account) ?? [])
            .Concat(Said?.Disputes?.Select(d => d.Account) ?? []).Concat(IdleAnswers.Select(i => i.Account)).Distinct();

    private IEnumerable<IPcLog> AllLogs => Logs?.All ?? [];

    private IEnumerable<RuleFire> Fires => Said?.Fires ?? [];

    private IEnumerable<DateTimeOffset> AnsweredAt => Said?.AnsweredAt is { } at ? [at] : [];

    private IEnumerable<IdleTold> IdleAnswers => Said?.IdleAnswers ?? [];

    /// <summary>With times that are sure now.</summary>
    public ActivityPart Moved(TimeSpan by) => new(
        [.. Minutes.Select(m => m with { At = Minute.Of(m.At + by) })], [.. Apps.Select(a => a with { From = a.From + by, To = a.To + by })],
        Logs: Logs?.Moved(by), Said: Said?.Moved(by));
}

/// <summary>What one account did in one minute.</summary>
public sealed class Share
{
    private const int MostInAMinute = 5000;

    public TimeSpan Time { get; set; }

    public TimeSpan Locked { get; set; }

    public int Keys { get; set; }

    public int Clicks { get; set; }

    public bool Mouse { get; set; }

    public bool IsPrivate { get; set; }

    public void Add(int keys, int clicks, bool mouse)
    {
        Keys = Math.Min(MostInAMinute, Keys + Math.Clamp(keys, 0, MostInAMinute));
        Clicks = Math.Min(MostInAMinute, Clicks + Math.Clamp(clicks, 0, MostInAMinute));
        Mouse |= mouse || clicks > 0;
    }

    /// <summary>
    /// One row for each minute of a PC: the account that had most of it, or else the next one of whom there is something to
    /// tell. Null when hardly anyone was there.
    /// </summary>
    internal static MinuteRow? RowOf(DateTimeOffset minute, IReadOnlyDictionary<string, Share> shares) =>
        shares.OrderByDescending(s => s.Value.Time).Select(s => s.Value.RowOf(minute, s.Key)).FirstOrDefault(row => row is not null);

    private MinuteRow? RowOf(DateTimeOffset minute, string account)
    {
        if (IsPrivate)
        {
            return new MinuteRow(minute, account, MinuteState.Private, 0, 0, false);
        }

        if (Time < TimeSpan.FromSeconds(30) && this is { Keys: 0, Clicks: 0, Mouse: false })
        {
            return null;
        }

        return Locked > Time / 2
            ? new MinuteRow(minute, account, MinuteState.Locked, 0, 0, false)
            : new MinuteRow(minute, account, MinuteState.Active, Keys, Clicks, Mouse);
    }
}

/// <summary>The minute in which the program stopped. When it starts again within it, it goes on counting.</summary>
public sealed record OpenMinute(DateTimeOffset At, Dictionary<string, Share> Shares, TimeGuess? Guess);

internal static class Minute
{
    public static DateTimeOffset Of(DateTimeOffset moment) => new(moment.UtcTicks - (moment.UtcTicks % TimeSpan.TicksPerMinute), TimeSpan.Zero);
}
