namespace DayDesk.Agent.Core;

/// <summary>That the person using this Windows account confirmed the monitoring notice.</summary>
public sealed record NoticeConfirmation(Guid Id, string Account, int Version, DateTimeOffset At);

/// <summary>What the notice needs to know. Company is the customer's own name, from its own record.</summary>
public sealed record NoticeOrder(int Version, string Company, bool IsOwnPc);

/// <summary>Which words someone confirmed. Those for an employee's own PC promise more, so they don't hold for a company's PC.</summary>
public sealed record NoticeRead(int Version, bool IsOwnPc);

/// <summary>
/// The words of the monitoring notice (06-build-plan.md DC-3, DC-5 and DC-7). Whoever changes them
/// raises noticeVersion on the site, so that everyone reads the new words.
/// </summary>
public static class NoticeWords
{
    public const string Title = "This computer is monitored";
    public const string Confirm = "I have read this";

    public static string Opening(NoticeOrder notice) => notice.IsOwnPc
        ? $"{notice.Company} monitors its work on this computer with DayDesk. The computer is your own, so this holds only for the "
            + "Windows accounts that were chosen for work, such as the one you are using now. Your other accounts are not monitored."
        : $"This computer belongs to {notice.Company}, which monitors it for work with DayDesk.";

    public static string ListOpening(NoticeOrder notice) => $"Depending on the settings of {notice.Company}, DayDesk records:";

    /// <summary>
    /// Everything that DayDesk can record, also what a company has switched off or a later version of the
    /// program brings. What belongs to the whole PC isn't taken from an employee's own.
    /// </summary>
    public static IReadOnlyList<string> Recorded(NoticeOrder notice) => notice.IsOwnPc ? InTheAccount : [.. InTheAccount, .. OnTheWholePc];

    private static readonly string[] InTheAccount =
    [
        "When you are active, idle or away, and when the screen is locked",
        "The apps and websites you use, with window titles, addresses and times",
        "How many keys you press and how often you click, never which keys",
        "Screenshots, and at times a recording, of what is on your screen, and the text on them",
        "Text that you copy",
        "Mouse moves and clicks that are too regular to come from a person, and typing, clicks or hours that are unlike your usual ones",
    ];

    private static readonly string[] OnTheWholePc =
    [
        "What you print, with an image of the pages where the printer allows it, and what you scan",
        "USB devices that are plugged in or removed, and sign-ins to Windows that fail",
        "Which network the computer uses, when it has no internet, and roughly where it is",
        "What the computer is made of, and its own number (UUID)",
        "Codes made from the serial numbers of the computer and of its network card, so that the same computer is recognised if DayDesk is installed on it again",
    ];

    public const string LiveView =
        "Your screen may also be viewed live, at times with the sound of the speakers. Nothing on the computer shows this while "
        + "it happens. The microphone and the camera are never used.";

    public static string Responsible(NoticeOrder notice) =>
        $"{notice.Company} does this to look after its work and its devices. It decides what is recorded, who may see it "
        + "and how long it is kept, and it is responsible for this data. To ask about your data, or to see or correct it, "
        + $"speak to your manager or to whoever manages DayDesk at {notice.Company}.";

    public static string Listed { get; } =
        $"You find the program in Windows Settings, under Apps, as {ServiceIdentity.DisplayName}.";
}
