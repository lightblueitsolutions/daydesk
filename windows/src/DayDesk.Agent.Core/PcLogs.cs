using System.Text.Json.Serialization;

namespace DayDesk.Agent.Core;

/// <summary>Something that happened on the PC besides minutes and apps.</summary>
public interface IPcLog
{
    Guid Id { get; }

    /// <summary>The fingerprint of the account in use, or null when nobody was signed in.</summary>
    string? Account { get; }

    [JsonIgnore]
    DateTimeOffset Begins { get; }

    [JsonIgnore]
    DateTimeOffset Ends { get; }

    /// <summary>False while it goes on.</summary>
    [JsonIgnore]
    bool IsOver => true;
}

/// <summary>PageImages says whether there will be an image of each page.</summary>
public sealed record PrintJob(
    Guid Id, DateTimeOffset At, string Account, string? Document, string Printer, int Pages, int Copies, bool Colour, string App, bool PageImages) : IPcLog
{
    [JsonIgnore]
    public DateTimeOffset Begins => At;

    [JsonIgnore]
    public DateTimeOffset Ends => At;
}

public enum UsbEvent
{
    PluggedIn,
    Removed,
}

public sealed record UsbNews(Guid Id, DateTimeOffset At, string Account, string Device, UsbEvent Event) : IPcLog
{
    [JsonIgnore]
    public DateTimeOffset Begins => At;

    [JsonIgnore]
    public DateTimeOffset Ends => At;
}

public sealed record Scan(Guid Id, DateTimeOffset At, string Account, string Scanner, string? App, string? File) : IPcLog
{
    [JsonIgnore]
    public DateTimeOffset Begins => At;

    [JsonIgnore]
    public DateTimeOffset Ends => At;
}

/// <summary>Image is true for a picture, which itself is never kept. Otherwise there is Text.</summary>
public sealed record Copied(Guid Id, DateTimeOffset At, string Account, string? Text = null, bool? Image = null) : IPcLog
{
    [JsonIgnore]
    public DateTimeOffset Begins => At;

    [JsonIgnore]
    public DateTimeOffset Ends => At;
}

public enum ConnectionKind
{
    Wifi,
    Cable,

    /// <summary>A time without internet.</summary>
    Drop,
}

/// <summary>To is null while it goes on. It is sent once more with its end.</summary>
public sealed record Connection(Guid Id, DateTimeOffset From, DateTimeOffset? To, string Account, ConnectionKind Kind, string? Name = null) : IPcLog
{
    [JsonIgnore]
    public bool IsOver => To is not null;

    [JsonIgnore]
    public DateTimeOffset Begins => To ?? From;

    [JsonIgnore]
    public DateTimeOffset Ends => To ?? From;
}

/// <summary>Name is null when the PC knows no such account: people type passwords into the name's box.</summary>
public sealed record FailedSignIn(Guid Id, DateTimeOffset At, string? Account, string? Name) : IPcLog
{
    [JsonIgnore]
    public DateTimeOffset Begins => At;

    [JsonIgnore]
    public DateTimeOffset Ends => At;
}

/// <summary>To is null while it goes on. Nothing else is ever said about it.</summary>
public sealed record PrivateSpan(Guid Id, DateTimeOffset From, DateTimeOffset? To, string Account) : IPcLog
{
    [JsonIgnore]
    public bool IsOver => To is not null;

    [JsonIgnore]
    public DateTimeOffset Begins => To ?? From;

    [JsonIgnore]
    public DateTimeOffset Ends => To ?? From;
}

/// <summary>What is sent besides minutes and apps. A list that is null has nothing in it.</summary>
public sealed record PcLogs(
    IReadOnlyList<PrintJob>? Prints = null,
    IReadOnlyList<UsbNews>? Usb = null,
    IReadOnlyList<Scan>? Scans = null,
    IReadOnlyList<Copied>? Clipboard = null,
    IReadOnlyList<Connection>? Network = null,
    IReadOnlyList<FailedSignIn>? SignIns = null,
    IReadOnlyList<PrivateSpan>? PrivateTimes = null,
    IReadOnlyList<SteadyInput>? Steady = null)
{
    /// <summary>So many of each list go in one batch.</summary>
    public const int Most = 500;

    [JsonIgnore]
    public IEnumerable<IPcLog> All =>
        ((IEnumerable<IPcLog>?[])[Prints, Usb, Scans, Clipboard, Network, SignIns, PrivateTimes, Steady]).SelectMany(list => list ?? []);

    public PcLogs Moved(TimeSpan by) => new(
        Each(Prints, p => p with { At = p.At + by }),
        Each(Usb, u => u with { At = u.At + by }),
        Each(Scans, s => s with { At = s.At + by }),
        Each(Clipboard, c => c with { At = c.At + by }),
        Each(Network, n => n with { From = n.From + by, To = n.To + by }),
        Each(SignIns, s => s with { At = s.At + by }),
        Each(PrivateTimes, p => p with { From = p.From + by, To = p.To + by }),
        Each(Steady, s => s with { From = s.From + by, To = s.To + by }));

    public PcLogs With(PcLogs other) => new(
        Both(Prints, other.Prints), Both(Usb, other.Usb), Both(Scans, other.Scans), Both(Clipboard, other.Clipboard),
        Both(Network, other.Network), Both(SignIns, other.SignIns), Both(PrivateTimes, other.PrivateTimes), Both(Steady, other.Steady));

    private static List<T>? Each<T>(IReadOnlyList<T>? list, Func<T, T> change) => list is null ? null : [.. list.Select(change)];

    /// <summary>What began and has ended meanwhile is one thing, with its end, in whichever order they come.</summary>
    private static IReadOnlyList<T>? Both<T>(IReadOnlyList<T>? one, IReadOnlyList<T>? other)
        where T : IPcLog =>
        one is null ? other : other is null ? one :
        [
            .. one.Where(o => !other.Any(later => later.Id == o.Id && (later.IsOver || !o.IsOver))),
            .. other.Where(later => later.IsOver || !one.Any(o => o.Id == later.Id && o.IsOver)),
        ];
}
