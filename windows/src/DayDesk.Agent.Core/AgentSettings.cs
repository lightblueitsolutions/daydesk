namespace DayDesk.Agent.Core;

public enum AccountMode
{
    Background,
    Interactive,
}

public sealed record ScreenshotRules(int EveryMinutes, bool Blur);

/// <summary>What to do in one Windows account. Screenshots is null when they are off.</summary>
public record AccountRules(
    bool Record,
    AccountMode Mode = AccountMode.Background,
    bool PrivateTime = false,
    ScreenshotRules? Screenshots = null)
{
    /// <summary>What this PC has to watch for in that account. Null when there is nothing.</summary>
    public IReadOnlyList<PcRule>? Rules { get; init; }
}

/// <summary>Fingerprint is null for a work account that was typed in on the site and hasn't checked in yet.</summary>
public sealed record NamedAccountRules(
    string Name,
    string? Fingerprint,
    bool Record,
    AccountMode Mode = AccountMode.Background,
    bool PrivateTime = false,
    ScreenshotRules? Screenshots = null)
    : AccountRules(Record, Mode, PrivateTime, Screenshots);

/// <summary>
/// Settings arrive already worked out by the server (architecture section 19 point 1). What is
/// missing in them always means the careful choice: record nothing.
/// </summary>
public sealed record AgentSettings(
    int Version,
    bool Record,
    string? Company = null,
    int NoticeVersion = 0,
    bool WholePcSignals = false,
    IReadOnlyList<NamedAccountRules>? Accounts = null,
    AccountRules? OtherAccounts = null,
    bool Clipboard = false,
    int? PrivateMinutes = null,
    int? IdleAfterMinutes = null,
    string? Owner = null)
{
    private static readonly AccountRules Nothing = new(Record: false);

    public static AgentSettings RecordNothing(int version) => new(version, Record: false);

    public AccountRules For(WindowsAccount account) =>
        !Record ? Nothing : Named(account) ?? OtherAccounts ?? Nothing;

    /// <summary>
    /// The site says whose PC it is only where the company's PC has private accounts too. Everywhere else it follows from
    /// WholePcSignals, as it did before there were such PCs.
    /// </summary>
    public bool HasPrivateAccounts => Owner == "company" && !WholePcSignals;

    public bool IsOwnPc => !WholePcSignals && !HasPrivateAccounts;

    /// <summary>Where only chosen accounts are monitored, the site hears of those and of no other.</summary>
    public bool MayName(WindowsAccount account) => Record && (WholePcSignals || Named(account) is not null);

    private NamedAccountRules? Named(WindowsAccount account) =>
        Accounts?.FirstOrDefault(a => a.Fingerprint == account.Fingerprint)
        ?? Accounts?.FirstOrDefault(a => string.IsNullOrEmpty(a.Fingerprint) && account.IsCalled(a.Name));
}
