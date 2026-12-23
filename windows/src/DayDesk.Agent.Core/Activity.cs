using System.Text.RegularExpressions;

namespace DayDesk.Agent.Core;

public enum MinuteState
{
    Active,
    Locked,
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
    /// As it may be kept: no title of a private window, no name and password in an address, nothing
    /// that the site can't store.
    /// </summary>
    public FrontWindow Cleaned() => new(
        Clean(App, LongestApp) ?? "Unknown program",
        IsPrivate ? null : Clean(Title, LongestTitle),
        Clean(Address is null ? null : NameAndPassword().Replace(Address, "$1"), LongestAddress),
        IsPrivate);

    private static string? Clean(string? text, int longest)
    {
        if (text is null)
        {
            return null;
        }

        var clean = string.Concat(text.Where(c => !char.IsControl(c) && c is not ('\u200B' or '\uFEFF'))).Trim();
        clean = clean.Length <= longest ? clean : clean[..(char.IsHighSurrogate(clean[longest - 1]) ? longest - 1 : longest)];
        return clean.Length > 0 ? clean : null;
    }

    [GeneratedRegex("^([a-z][a-z0-9+.-]*://)?[^/?#@]*@", RegexOptions.IgnoreCase)]
    private static partial Regex NameAndPassword();
}

/// <summary>What the helper saw in about one second. Window is null when nothing is in front.</summary>
public sealed record Sample(int Keys, int Clicks, bool Mouse, FrontWindow? Window);

/// <summary>A few minutes of activity, as they are kept on the PC until the site has them.</summary>
public sealed record ActivityPart(IReadOnlyList<MinuteRow> Minutes, IReadOnlyList<AppPiece> Apps)
{
    public bool IsEmpty => Minutes.Count + Apps.Count == 0;

    public ActivityPart Moved(TimeSpan by) => new(
        [.. Minutes.Select(m => m with { At = Minute.Of(m.At + by) })], [.. Apps.Select(a => a with { From = a.From + by, To = a.To + by })]);
}

internal static class Minute
{
    public static DateTimeOffset Of(DateTimeOffset moment) => new(moment.UtcTicks - (moment.UtcTicks % TimeSpan.TicksPerMinute), TimeSpan.Zero);
}
