using System.Globalization;
using System.Text.RegularExpressions;

namespace DayDesk.Agent.Core;

/// <summary>Hours of some days, Monday being 1. When To is not later than From, they end on the next day.</summary>
public sealed record RuleHours(IReadOnlyList<int> Days, string From, string To)
{
    public bool Hold(DateTime here)
    {
        var (from, to, clock) = (RuleTime.Of(From), RuleTime.Of(To), here.TimeOfDay);
        return from < to ? IsOn(here) && clock >= from && clock < to
            : (IsOn(here) && clock >= from) || (IsOn(here.AddDays(-1)) && clock < to);
    }

    private bool IsOn(DateTime day) => Days.Contains(RuleTime.DayOf(day));
}

/// <summary>Some sites, or a part of an app's name.</summary>
/// <param name="Names">Instead of both: exactly these, as a productivity profile names them.</param>
public sealed partial record RuleTarget(IReadOnlyList<string>? Sites = null, string? App = null, IReadOnlyList<ProfileName>? Names = null)
{
    /// <summary>Which of them this window is: the site as the rule names it, or the app's own name. Null when it is none.</summary>
    public string? Find(string? app, string? address) => What(app, address)?.Name;

    /// <summary>The same, and whether it is a site.</summary>
    public ProfileName? What(string? app, string? address)
    {
        if (Names is not null)
        {
            var here = address is null ? app is null ? null : new ProfileName(app) : ProfileName.OfSite(address);
            return here is null ? null : Names.FirstOrDefault(here.Equals);
        }

        if (!string.IsNullOrEmpty(App))
        {
            return app?.Contains(App, StringComparison.OrdinalIgnoreCase) == true ? new ProfileName(app) : null;
        }

        return HostOf(address) is { } host && Sites?.FirstOrDefault(s => IsUnder(host, s)) is { } site ? new ProfileName(site, IsSite: true) : null;
    }

    /// <summary>The name of the site in an address, or null when it is something else.</summary>
    internal static string? HostOf(string? address) =>
        address is not null && HostIn().Match(address.Trim()) is { Success: true } found ? found.Groups["host"].Value.TrimEnd('.') : null;

    /// <summary>By what is in it: an order that came through the pipe is another object each time.</summary>
    public bool Equals(RuleTarget? other) => other is not null && App == other.App && (Sites ?? []).SequenceEqual(other.Sites ?? [])
        && (ReferenceEquals(Names, other.Names) || (Names ?? []).SequenceEqual(other.Names ?? []));

    public override int GetHashCode() => HashCode.Combine(App, Sites?.Count ?? 0, Names?.Count ?? 0);

    private static bool IsUnder(string host, string site) =>
        host.EndsWith(site, StringComparison.OrdinalIgnoreCase) && (host.Length == site.Length || host[^(site.Length + 1)] == '.');

    [GeneratedRegex(@"^(https?://)?([^/?#@\s]*@)?(?<host>[^/?#:@\s]+)(:\d+)?([/?#]|$)", RegexOptions.IgnoreCase | RegexOptions.ExplicitCapture)]
    private static partial Regex HostIn();
}

/// <summary>What the PC does when the rule fires. What isn't there isn't its work.</summary>
/// <param name="Screenshots">One each minute, for so many minutes.</param>
/// <param name="Record">A clip of so many minutes.</param>
/// <param name="Ask">Show the window "Not on your profile". The site leaves it out for whoever sees no window.</param>
public sealed record RuleDo(
    bool Screenshot = false, int? Screenshots = null, int? Record = null, bool Warn = false, bool Block = false, bool Lock = false, bool Ask = false);

public enum UsbKind
{
    Storage,
    Printing,
    Scanning,
}

/// <summary>
/// A rule that this PC watches for in one account (docs/device-messages.md, "Rules in the settings"). Which parts are
/// there goes by the type. A type that isn't known never fires.
/// </summary>
public sealed record PcRule(
    Guid Id,
    string Type,
    int? Minutes = null,
    IReadOnlyList<string>? Sites = null,
    string? App = null,
    string? Words = null,
    IReadOnlyList<RuleTarget>? In = null,
    string? From = null,
    string? To = null,
    IReadOnlyList<UsbKind>? Kinds = null,
    int? Tries = null,
    IReadOnlyList<RuleHours>? During = null,
    IReadOnlyList<RuleHours>? Outside = null,
    IReadOnlyList<int>? Days = null,
    string? Zone = null,
    DateTimeOffset? Until = null,
    bool NoTimer = false,
    RuleTarget? WhenApp = null,
    RuleDo? Do = null)
{
    public const string Web = "web";
    public const string Profile = "profile";
    public const string Word = "word";
    public const string Idle = "idle";
    public const string Hours = "hours";
    public const string Usb = "usb";
    public const string SignIn = "signin";
    public const string Clip = "clip";

    public RuleDo Do { get; init; } = Do ?? new RuleDo();

    internal RuleTarget Target => new(Sites, App);
}

internal static class RuleTime
{
    public static TimeSpan Of(string? clock) =>
        TimeOnly.TryParseExact(clock, "HH:mm", CultureInfo.InvariantCulture, DateTimeStyles.None, out var time) ? time.ToTimeSpan() : TimeSpan.Zero;

    public static int DayOf(DateTime day) => day.DayOfWeek == DayOfWeek.Sunday ? 7 : (int)day.DayOfWeek;
}

public enum BlockResult
{
    /// <summary>It didn't open, or was closed now.</summary>
    Done,

    /// <summary>It was closed before, and someone tried it again.</summary>
    Again,

    /// <summary>It is open.</summary>
    Failed,

    /// <summary>An app that doesn't tell which site is open.</summary>
    Unseen,

    /// <summary>It was left open, because the profile only asks about it.</summary>
    Ask,
}

/// <summary>Once for each time that a rule fired. What was read or copied is never in it.</summary>
/// <param name="Site">True when What is a site that a profile holds back. Left out otherwise, also in RuleAnswer.</param>
public sealed record RuleFire(Guid Id, Guid Rule, string? Account, DateTimeOffset At, string? What = null, BlockResult? Block = null, bool? Site = null);

/// <summary>"This is for work" on the warning, or "Ask for it" on the window about a profile.</summary>
public sealed record RuleAnswer(Guid Id, string Account, Guid Fire, string? Note = null, bool? Ask = null, bool? Site = null);

/// <summary>What the site has to hear at once, as it waits on the PC: what rules did, and what the person said.</summary>
/// <param name="AnsweredAt">Only for the program itself, so that an answer waits for the right time together with its firing.</param>
public sealed record RuleNews(
    IReadOnlyList<RuleFire>? Fires = null, IReadOnlyList<RuleAnswer>? Answers = null, IReadOnlyList<Dispute>? Disputes = null,
    IReadOnlyList<IdleTold>? IdleAnswers = null, DateTimeOffset? AnsweredAt = null)
{
    public RuleNews Moved(TimeSpan by) => this with
    {
        Fires = Fires is null ? null : [.. Fires.Select(f => f with { At = f.At + by })],
        IdleAnswers = IdleAnswers is null ? null : [.. IdleAnswers.Select(i => i with { From = i.From + by, To = i.To + by })],
        AnsweredAt = AnsweredAt + by,
    };

    public RuleNews With(RuleNews other) => new(
        Both(Fires, other.Fires), Both(Answers, other.Answers), Both(Disputes, other.Disputes), Both(IdleAnswers, other.IdleAnswers));

    private static IReadOnlyList<T>? Both<T>(IReadOnlyList<T>? one, IReadOnlyList<T>? other) => one is null ? other : other is null ? one : [.. one, .. other];
}

/// <summary>Keep this closed. IsShown: say so to the person.</summary>
/// <param name="WhenApp">Only while this is in front.</param>
/// <param name="TellsUnseen">Whether an app that hides its site is told for this rule.</param>
/// <param name="IsOpenYet">Its minutes aren't used up, so nothing is closed now.</param>
/// <param name="HasOwnWindow">The person hears of a closed app in another window, or not at all.</param>
/// <param name="IsOnce">The person closes it themselves, so nobody is told.</param>
public sealed record BlockOrder(
    Guid Rule, RuleTarget Target, RuleTarget? WhenApp, bool IsShown, bool TellsUnseen, bool IsOpenYet = false, bool HasOwnWindow = false, bool IsOnce = false);

/// <summary>Read the window in front every few seconds, and say only whether these words are in it.</summary>
/// <param name="HoldsPictures">Whether a clip is made of it, which opens with the half minute before.</param>
public sealed record WordOrder(Guid Rule, string Words, IReadOnlyList<RuleTarget>? In, bool HoldsPictures = false);

/// <summary>Show the warning, once for each Fire.</summary>
public sealed record WarnOrder(Guid Fire, string? What);

/// <summary>Show "Not on your profile", once for each Fire.</summary>
/// <param name="WasClosed">Otherwise it is still open, and the person can close it.</param>
/// <param name="IsShared">Nobody in particular is at this PC, so it is about the computer.</param>
/// <param name="Again">Goes up each time that the same firing closed it once more.</param>
public sealed record AskOrder(Guid Fire, ProfileName What, bool WasClosed, bool IsShared, int Again = 0);

/// <summary>What rules ask of the helper. Lock: lock Windows, once for each id.</summary>
/// <param name="Site">DayDesk's own address, which is never blocked and has the page about a blocked site. The service fills it in.</param>
/// <param name="IsOnline">Whether that page can be reached now.</param>
/// <param name="Company">For the window about the profile. The service fills it in too.</param>
public sealed record RuleOrders(
    IReadOnlyList<BlockOrder>? Blocks = null, IReadOnlyList<WordOrder>? Words = null, WarnOrder? Warn = null, Guid? Lock = null,
    string? Site = null, bool IsOnline = false, AskOrder? Ask = null, string? Company = null);

/// <summary>How it went with something that is blocked. In Private time the helper says nothing.</summary>
public sealed record BlockNews(Guid Rule, string What, BlockResult Result, bool IsSite = false);

public sealed record WordNews(Guid Rule, bool IsThere);

/// <param name="Ask">Whether it is about "Ask for it". Without it, it is for work.</param>
public sealed record WarnAnswer(Guid Fire, string? Note, bool Ask = false);

/// <summary>Pictures or a clip because of a rule.</summary>
/// <param name="After">The part that tells the site of it, which has to be there first. Null when the site knows it already.</param>
/// <param name="Before">How many seconds from before it the clip opens with, when there are pictures of them.</param>
public sealed record RuleCapture(WindowsAccount Account, Guid Fire, RuleDo Do, string? After, int Before = 0);

/// <summary>What outlasts a restart. The keys name a rule and an account.</summary>
public sealed record RuleMemory
{
    /// <summary>What was used for too long is closed until then.</summary>
    public Dictionary<string, DateTimeOffset> BlockedUntil { get; init; } = [];

    /// <summary>The day on which the forbidden hours began in which there was input last.</summary>
    public Dictionary<string, DateOnly> LastHours { get; init; } = [];
}
