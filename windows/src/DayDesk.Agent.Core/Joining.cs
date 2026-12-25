namespace DayDesk.Agent.Core;

/// <summary>What an installer did about the company that a PC belongs to.</summary>
public enum InstallEnd
{
    /// <summary>The PC belonged to no company, and joins that of the code.</summary>
    Joins,

    /// <summary>It belongs to a company already. No installer changes that, whosever it is.</summary>
    Stays,

    /// <summary>It belongs to none, and there is no code to join one with.</summary>
    NoCompany,
}

public static class Joining
{
    /// <param name="waiting">The code of an earlier installer, with which the PC hasn't joined yet.</param>
    /// <param name="code">The code of the installer that was opened now.</param>
    public static InstallEnd With(IAgentStore store, string? waiting, string? code) =>
        store is { DeviceKey: not null, KeyRefused: false } ? InstallEnd.Stays
        : (code ?? waiting) is not null ? InstallEnd.Joins
        : InstallEnd.NoCompany;
}

/// <summary>What the installer says at the end.</summary>
public static class InstallWords
{
    public const string Joins = ServiceIdentity.DisplayName + " is installed. This computer is monitored for your employer. "
        + "You can see the program in Windows Settings, under Apps.";

    public const string NoCompany = "This computer belongs to no company in DayDesk, and this installer has no company code. Download it again from DayDesk.";

    /// <param name="company">Null while the site hasn't told it, as before the PC is set up.</param>
    public static string StaysWith(string? company, string version) =>
        $"{ServiceIdentity.DisplayName} was already on this computer, and is version {version} now. This computer still belongs to "
        + $"{company ?? "the company that it joined before"}, so no new device appears in DayDesk."
        + "\n\nTo give it to another company, uninstall DayDesk first, in Windows Settings, under Apps. "
        + "Someone at the company that it belongs to now has to approve that. Then open this installer again.";
}
