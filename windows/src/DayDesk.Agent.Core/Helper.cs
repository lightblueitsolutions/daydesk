namespace DayDesk.Agent.Core;

/// <summary>Someone who is signed in to Windows. Only the account in front is in use.</summary>
public sealed record SignedIn(int Session, WindowsAccount Account, bool InFront, bool IsLocked);

/// <summary>
/// What the service tells its helper in one Windows account. Notice is null once it was confirmed. Prints: note
/// what is printed from now on. Private is null where the person has no such button.
/// </summary>
public sealed record HelperOrders(
    bool Capture, NoticeOrder? Notice, ShotOrder? Shot = null, ClipOrder? Clip = null, IReadOnlyList<LiveOrder>? Live = null,
    bool Prints = false, bool Clipboard = false, bool Scans = false, bool Tray = false, PrivateOrder? Private = null, SiteLinks? Links = null,
    RuleOrders? Rules = null, TalkOrders? Talk = null);

/// <summary>For the window about Private time. Minutes is how long it was on today, and Most what the company allows in a day.</summary>
public sealed record PrivateOrder(bool IsOn, int Minutes, int? Most);

/// <summary>Something was copied. A picture itself is never told.</summary>
public sealed record CopyNews(string? Text = null, bool IsImage = false);

/// <summary>A new file of a program that scans. File is its name without the folder.</summary>
public sealed record ScanNews(string Scanner, string? App = null, string? File = null);

/// <summary>Take one picture of this screen, or of each screen when it is 0. It is an order once for each id.</summary>
public sealed record ShotOrder(Guid Id, int Screen, bool Blur);

/// <summary>Make a clip of this screen, or of the one with the window in front when it is 0, that becomes so long in all. When the order goes away the clip ends, and what there is counts. Before is how many seconds from before it may open with, when there are pictures of them.</summary>
public sealed record ClipOrder(Guid Id, int Screen, int Seconds, bool Blur, int Before = 0);

/// <summary>
/// Let this screen be seen for as long as the order is there, as video or as fresh pictures. A new OfferNo is
/// answered as well. Sound is that of the speakers. There is no way to ask for the microphone or the camera.
/// </summary>
public sealed record LiveOrder(
    Guid Id, bool Video, int Screen, bool Blur, bool Sound = false, int OfferNo = 0, string? Offer = null, IReadOnlyList<RelayServer>? Servers = null);

/// <summary>What became of an offer: an answer, or that this PC can't make video. Problem is for the program's own log.</summary>
public sealed record LiveNews(Guid Order, int OfferNo, string? Answer = null, bool NoVideo = false, string? Problem = null);

/// <summary>A fresh picture of one screen, for all who watch it as pictures. It is never kept on the PC.</summary>
public sealed record LiveShot(int Screen, bool Blurred, byte[] Picture);

/// <summary>One screen as a WebP picture, with its small copy. Order is the ShotOrder's id. Text is null when it couldn't be read.</summary>
public sealed record TakenPicture(Guid Order, int Screen, bool Blurred, byte[] Picture, byte[] Small, string? Text = null);

/// <summary>A print job, once Windows has all of it. Before is how long ago it was sent to the printer.</summary>
/// <param name="Job">A number of its own, made by the helper.</param>
/// <param name="PageImages">Whether an image of each page follows.</param>
public sealed record PrintNews(
    Guid Job, TimeSpan Before, string? Document, string Printer, int Pages, int Copies, bool Colour, string App, bool PageImages);

/// <summary>One page of that job as a WebP picture. Page counts from 1.</summary>
public sealed record PrintedPage(Guid Job, int Page, byte[] Picture);

/// <summary>
/// How the clip of this order goes. Began comes first. Then, once it is over, its bytes come in pieces from
/// number 0 on, and the last one says how long it is and what could be read on it. Failed means that there will be none,
/// and Problem says why, for the program's own log. Began names the screen that it is of, and Before says how many seconds it opens with from before that moment.
/// </summary>
public sealed record ClipNews(Guid Order, bool Began = false, bool Failed = false, int Number = 0, byte[]? Bytes = null, bool IsLast = false, int Seconds = 0, string? Problem = null,
    string? Text = null, int Screen = 0, int Before = 0);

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
    string? PictureProblem = null,
    LiveNews? Live = null,
    LiveShot? LiveShot = null,
    PrintNews? Print = null,
    PrintedPage? Page = null,
    SpoolWish? Spool = null,
    CopyNews? Copied = null,
    ScanNews? Scan = null,
    bool? Private = null,
    BlockNews? Block = null,
    WordNews? Word = null,
    WarnAnswer? Warned = null,
    AlertNews? Alert = null,
    IdleNews? Idle = null,
    SteadyNews? Steady = null);
