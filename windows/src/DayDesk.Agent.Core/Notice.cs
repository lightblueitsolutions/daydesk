namespace DayDesk.Agent.Core;

/// <summary>That the person using this Windows account confirmed the monitoring notice.</summary>
public sealed record NoticeConfirmation(Guid Id, string Account, int Version, DateTimeOffset At);

/// <summary>What the notice needs to know. Company is the customer's own name, from its own record.</summary>
public sealed record NoticeOrder(int Version, string Company, bool IsOwnPc);

/// <summary>
/// The words of the monitoring notice (06-build-plan.md DC-3, DC-5 and DC-7). Whoever changes them
/// raises noticeVersion on the site, so that everyone reads the new words.
/// </summary>
public static class NoticeWords
{
    public const string Title = "This PC is monitored";
    public const string Confirm = "I have read this";

    public static string Opening(NoticeOrder notice) => notice.IsOwnPc
        ? $"{notice.Company} monitors its work on this PC with DayDesk. The PC is your own, so this holds only for the "
            + "Windows account that you are using now. Your other accounts are not monitored."
        : $"This PC belongs to {notice.Company}, which monitors it for work with DayDesk.";

    public static string ListOpening(NoticeOrder notice) => $"Depending on the settings of {notice.Company}, DayDesk records:";

    public static IReadOnlyList<string> Recorded { get; } =
    [
        "When you are active, idle or away, and when the screen is locked",
        "The apps and websites you use, with window titles, addresses and times",
        "How many keys you press and how often you click, never which keys",
        "Screenshots, and at times a recording, of what is on your screen",
    ];

    public const string LiveView =
        "Your screen may also be viewed live, at times with the sound of the speakers. Nothing on the PC shows this while "
        + "it happens. The microphone and the camera are never used.";

    public static string Responsible(NoticeOrder notice) =>
        $"{notice.Company} does this to look after its work and its devices. It decides what is recorded, who may see it "
        + "and how long it is kept, and it is responsible for this data. To ask about your data, or to see or correct it, "
        + $"speak to your manager or to whoever manages DayDesk at {notice.Company}.";

    public static string Listed { get; } =
        $"You find the program in Windows Settings, under Apps, as {ServiceIdentity.DisplayName}.";
}
