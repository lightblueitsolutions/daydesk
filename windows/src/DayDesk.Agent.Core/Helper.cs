namespace DayDesk.Agent.Core;

/// <summary>Someone who is signed in to Windows. Only the account in front is in use.</summary>
public sealed record SignedIn(int Session, WindowsAccount Account, bool InFront, bool IsLocked);

/// <summary>What the service tells its helper in one Windows account. Notice is null once it was confirmed.</summary>
public sealed record HelperOrders(bool Capture, NoticeOrder? Notice);

/// <summary>
/// What the helper tells the service. One part is filled in each time, or none: then it only says
/// that it is still there. NoticeConfirmed is the notice as it was shown.
/// </summary>
public sealed record HelperReport(
    NoticeOrder? NoticeConfirmed = null,
    IReadOnlyList<Display>? Displays = null,
    bool SigningOut = false,
    Sample? Seen = null);
