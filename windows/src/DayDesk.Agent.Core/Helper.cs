namespace DayDesk.Agent.Core;

/// <summary>Someone who is signed in to Windows. Only the account in front is in use.</summary>
public sealed record SignedIn(int Session, WindowsAccount Account, bool InFront, bool IsLocked);

/// <summary>What the service tells its helper in one Windows account. Notice is null once it was confirmed.</summary>
public sealed record HelperOrders(bool Capture, NoticeOrder? Notice, ShotOrder? Shot = null, ClipOrder? Clip = null);

/// <summary>Take one picture of this screen, or of each screen when it is 0. It is an order once for each id.</summary>
public sealed record ShotOrder(Guid Id, int Screen, bool Blur);

/// <summary>Make a clip of this screen that becomes so long in all. When the order goes away the clip ends, and what there is counts.</summary>
public sealed record ClipOrder(Guid Id, int Screen, int Seconds, bool Blur);

/// <summary>One screen as a WebP picture, with its small copy. Order is the ShotOrder's id.</summary>
public sealed record TakenPicture(Guid Order, int Screen, bool Blurred, byte[] Picture, byte[] Small);

/// <summary>
/// How the clip of this order goes. Began comes first. Then, once it is over, its bytes come in pieces from
/// number 0 on, and the last one says how long it is. Failed means that there will be none,
/// and Problem says why, for the program's own log.
/// </summary>
public sealed record ClipNews(Guid Order, bool Began = false, bool Failed = false, int Number = 0, byte[]? Bytes = null, bool IsLast = false, int Seconds = 0, string? Problem = null);

/// <summary>
/// What the helper tells the service. One part is filled in each time, or none: then it only says
/// that it is still there. NoticeConfirmed is the notice as it was shown. PictureProblem says why a picture
/// could not be taken, for the program's own log.
/// </summary>
public sealed record HelperReport(
    NoticeOrder? NoticeConfirmed = null,
    IReadOnlyList<Display>? Displays = null,
    bool SigningOut = false,
    Sample? Seen = null,
    TakenPicture? Picture = null,
    ClipNews? Clip = null,
    string? PictureProblem = null);
