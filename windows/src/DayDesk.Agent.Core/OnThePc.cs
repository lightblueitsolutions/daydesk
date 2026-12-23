namespace DayDesk.Agent.Core;

/// <summary>What the menu of the DayDesk sign in the taskbar opens in the browser.</summary>
public sealed record SiteLinks(string MyWork, string MyDay)
{
    /// <summary>The site has one address for Monitor and one for Work. Any other server has both under its own.</summary>
    public static SiteLinks Of(string server)
    {
        const string monitor = "monitor.";
        var here = new Uri(server);
        var work = here.Host.StartsWith(monitor, StringComparison.OrdinalIgnoreCase)
            ? new UriBuilder(here) { Host = "work." + here.Host[monitor.Length..] }.Uri : here;
        return new SiteLinks(new Uri(work, "/work-my").AbsoluteUri, new Uri(here, "/me-day").AbsoluteUri);
    }
}

/// <summary>The words of the menu and of the window about Private time (03-screens.md section 12).</summary>
public static class PrivateWords
{
    public const string Title = "Private time";
    public const string Off = "Pause all capture for personal things. Shown in reports as Private time, not idle.";
    public const string IsOn = "Private time is on.";
    public const string Nothing = "Nothing is captured: no screenshots, apps, typing or live view.";
    public const string Stays = "Capture never restarts on its own. Click End when you're back.";
    public const string UsedToday = "Used today ";
    public const string Of = " of ";
    public const string OverLimit = " · over the daily limit, your manager gets an alert";
    public const string NotAvailable = "Private time is not available for your account.";
    public const string SwitchedOff = "Your company switched it off for you, so the button is hidden from the menu.";
    public const string Start = "Start private time";
    public const string End = "End private time";
    public const string Ok = "OK";
    public const string Close = "Close";
    public const string HasEnded = "Private time ended. Capture is back on.";

    public const string MyWork = "Open My Work";
    public const string MyDay = "Open My Day";
    public const string MyDayIs = "Today and the last 7 days";
    public const string PauseAll = "Pause all capture";

    /// <summary>The name of the sign in the taskbar while Private time is on.</summary>
    public const string SignWhenOn = "DayDesk: Private time is on";
}

/// <summary>
/// What Windows' own security log says about someone who failed to sign in (its event 4625). Type is the way of
/// signing in, Status and SubStatus are Windows' reasons, and Program is the file of the program that asked.
/// </summary>
public sealed record SignInFailure(int Type, string? Name, uint Status, uint SubStatus, string? Program)
{
    private const int AtTheScreen = 2;
    private const int Unlocking = 7;
    private const int ByRemoteDesktop = 10;
    private const int AtTheScreenOffline = 11;
    private const int UnlockingOffline = 13;

    /// <summary>The PC gives these only for an account that it knows.</summary>
    private static readonly HashSet<uint> OfKnownAccounts =
    [
        0xC000006A, // the password is wrong
        0xC000006E, // the account has a restriction
        0xC000006F, // not at this hour
        0xC0000070, // not on this PC
        0xC0000071, // the password is too old
        0xC0000072, // switched off
        0xC0000193, // the account has ended
        0xC0000224, // the password has to be changed first
        0xC0000234, // locked after too many tries
        0xC000015B, // may not sign in in this way
    ];

    /// <summary>
    /// Someone at this PC, not another program or PC. Browsers try the account with an empty password by themselves, in
    /// the same way as someone at the screen, so only Windows' own programs count, and a try that names no program.
    /// </summary>
    public bool IsByPerson(string windowsPrograms) => IsAtThisPc
        && (string.IsNullOrWhiteSpace(Program) || Program == "-"
            || Program.StartsWith(windowsPrograms.TrimEnd('\\') + '\\', StringComparison.OrdinalIgnoreCase));

    private bool IsAtThisPc => Type is AtTheScreen or Unlocking or ByRemoteDesktop or AtTheScreenOffline or UnlockingOffline;

    /// <summary>People type passwords into the name's box, so an unknown name is never kept.</summary>
    public string? KnownName => OfKnownAccounts.Contains(SubStatus != 0 ? SubStatus : Status) && !string.IsNullOrWhiteSpace(Name) && Name != "-" ? Name.Trim() : null;
}
