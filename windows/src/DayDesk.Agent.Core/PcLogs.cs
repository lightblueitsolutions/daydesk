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

/// <summary>What is sent besides minutes and apps. A list that is null has nothing in it.</summary>
public sealed record PcLogs(IReadOnlyList<PrintJob>? Prints = null)
{
    /// <summary>So many of each list go in one batch.</summary>
    public const int Most = 500;

    [JsonIgnore]
    public IEnumerable<IPcLog> All => Prints ?? [];

    public PcLogs Moved(TimeSpan by) => new(Prints: Each(Prints, p => p with { At = p.At + by }));

    public PcLogs With(PcLogs other) => new(Prints: Both(Prints, other.Prints));

    private static List<T>? Each<T>(IReadOnlyList<T>? list, Func<T, T> change) => list is null ? null : [.. list.Select(change)];

    private static IReadOnlyList<T>? Both<T>(IReadOnlyList<T>? one, IReadOnlyList<T>? other) => one is null ? other : other is null ? one : [.. one, .. other];
}
