namespace DayDesk.Agent.Core;

/// <summary>What the PC says about itself. BootId changes each time Windows starts.</summary>
public sealed record PcFacts(string PcName, string WindowsVersion, string ProgramVersion, string BootId = "boot-1");

/// <summary>RequestId stays the same when a lost reply is asked for again, so one PC is made.</summary>
public sealed record EnrolRequest(Guid RequestId, string EnrolmentCode, string PcName, string WindowsVersion, string ProgramVersion, PcIdentity? Identity = null);

/// <summary>The device key is a secret: ToString never shows it, so it can't reach a log.</summary>
public sealed record EnrolReply(string DeviceKey)
{
    public override string ToString() => "EnrolReply { DeviceKey = (hidden) }";
}

/// <summary>Account is the Windows account in use. It is left out when nobody is signed in, or when it is private.</summary>
public sealed record CheckInRequest(
    int SettingsVersion,
    string ProgramVersion,
    DateTimeOffset PcClock,
    WindowsAccount? Account = null,
    DateTimeOffset? UnsentSince = null)
{
    /// <summary>The notice of this program can tell whose PC it is. Before it says so, no company's PC with private accounts records.</summary>
    public bool TellsOwner { get; } = true;
}

/// <summary>Settings is null when nothing changed, and Commands when there is nothing to do.</summary>
/// <param name="WakeChannel">Only the site and this PC know the name, so ToString never shows it.</param>
/// <param name="WakeAddress">Where that channel is, with the key that every browser has too.</param>
/// <param name="ProfileVersion">Changes with what the productivity profile there says. Only while a rule goes by it.</param>
public sealed record CheckInReply(
    DateTimeOffset ServerTime,
    AgentSettings? Settings,
    IReadOnlyList<AgentCommand>? Commands = null,
    string? WakeChannel = null,
    string? WakeAddress = null,
    bool? TimerRunning = null,
    string? ProfileVersion = null)
{
    public override string ToString() => $"CheckInReply {{ ServerTime = {ServerTime:O} }}";
}

/// <summary>
/// Something to do now. The site says it at each check-in until it is done. Which parts are there goes by the
/// name, and a name that isn't known is left alone.
/// </summary>
public sealed record AgentCommand(
    string Name,
    Guid Id = default,
    int Screen = 0,
    int Seconds = 0,
    bool Stop = false,
    bool Video = false,
    bool Sound = false,
    int OfferNo = 0,
    string? Offer = null,
    IReadOnlyList<RelayServer>? Servers = null,
    string? Type = null,
    RuleDo? Do = null,
    DateTimeOffset? At = null,
    string? Title = null,
    string? Text = null,
    string? Version = null,
    string? Sha256 = null)
{
    public const string Record = "record";
    public const string CaptureNow = "capture_now";
    public const string LiveStart = "live_start";
    public const string Uninstall = "uninstall";
    public const string Rule = "rule";
    public const string Alert = "alert";
    public const string UpdateProgram = "update";
}

/// <summary>A server that carries video between a PC and a browser that can't reach each other. ToString never shows the password.</summary>
public sealed record RelayServer(IReadOnlyList<string> Urls, string? Username = null, string? Credential = null)
{
    public override string ToString() => "RelayServer { (hidden) }";
}

/// <summary>
/// What the site asked for at a check-in. It is meant for the person in the account that this check-in named,
/// and only for as long as the site would say it again.
/// </summary>
/// <param name="At">When it was heard, on the PC's own stopwatch.</param>
/// <param name="TimerRunning">Whether this person's task timer runs, or null when no rule needs to know.</param>
public sealed record Asked(IReadOnlyList<AgentCommand> Commands, WindowsAccount? Of, long At, bool? TimerRunning = null, string? ProfileVersion = null)
{
    public static readonly Asked Nothing = new([], null, 0);
}

public enum AgentEventKind
{
    Tamper,
}

public enum TamperHow
{
    Stopped,

    /// <summary>An antivirus or a firewall held the program back.</summary>
    Blocked,
}

/// <param name="How">Left out for Stopped.</param>
public sealed record AgentEvent(Guid Id, AgentEventKind Kind, DateTimeOffset At, TamperHow? How = null);

public sealed record UploadBatch(
    Guid BatchId,
    IReadOnlyList<AgentEvent> Events,
    HardwareFacts? Hardware = null,
    IReadOnlyList<NoticeConfirmation>? Notices = null,
    IReadOnlyList<MinuteRow>? Minutes = null,
    IReadOnlyList<AppPiece>? Apps = null,
    IReadOnlyList<PrintJob>? Prints = null,
    IReadOnlyList<UsbNews>? Usb = null,
    IReadOnlyList<Scan>? Scans = null,
    IReadOnlyList<Copied>? Clipboard = null,
    IReadOnlyList<Connection>? Network = null,
    IReadOnlyList<FailedSignIn>? SignIns = null,
    IReadOnlyList<PrivateSpan>? PrivateTimes = null,
    IReadOnlyList<RuleFire>? RuleFires = null,
    IReadOnlyList<RuleAnswer>? RuleAnswers = null,
    IReadOnlyList<Dispute>? Disputes = null,
    IReadOnlyList<IdleTold>? IdleAnswers = null,
    IReadOnlyList<SteadyInput>? SteadyInput = null);

/// <summary>Both lists name what the server would not accept. Null means all was accepted.</summary>
public sealed record UploadReply(IReadOnlyList<Guid>? Refused, IReadOnlyList<DateTimeOffset>? RefusedMinutes = null);

/// <summary>Asks where a picture may go. Kind is always "screenshot".</summary>
public sealed record UploadLinkRequest(
    Guid Id, MediaKind Kind, DateTimeOffset At, string Account, int Screen, long Bytes, long SmallBytes, bool Blurred, ShotReason Reason, Guid? Fire = null);

public sealed record ClipLinkRequest(Guid Id, DateTimeOffset At, string Account, int Seconds, int Screen, long Bytes, Guid? Fire = null);

/// <summary>Asks where the image of one printed page may go. The site must know the print job already.</summary>
public sealed record PageLinkRequest(Guid Id, Guid Print, int Page, long Bytes);

/// <summary>Where the file goes and what kind it is. Done means that it is there already.</summary>
public sealed record LinkReply(bool Done, string? Type = null, string? Picture = null, string? Small = null, string? Clip = null);

/// <summary>Text is null when it wasn't read.</summary>
public sealed record MediaDoneRequest(Guid Id, string? Text = null);

public sealed record MediaDoneReply(bool Saved);

/// <summary>Why there is no video, or nothing to see at all.</summary>
public enum LiveRefusal
{
    /// <summary>This PC can't make video, so it is asked for screenshots.</summary>
    NoVideo,

    /// <summary>Another account is in front, or nobody is.</summary>
    Person,
    Private,
    Locked,

    /// <summary>The person has not confirmed the monitoring notice yet.</summary>
    Notice,
}

/// <summary>The PC's half of a connection, or why there is none.</summary>
public sealed record LiveAnswer(Guid Id, string Account, int? OfferNo = null, string? Answer = null, LiveRefusal? Refused = null);

/// <summary>False means that the live view has ended.</summary>
public sealed record LiveReply(bool GoOn);

/// <summary>Sent is what lies in the store now, and Pictures is what comes next.</summary>
public sealed record LivePicturesRequest(Guid Id, string Account, IReadOnlyList<LivePictureSent> Sent, IReadOnlyList<LivePictureSize> Pictures);

public sealed record LivePictureSent(int Screen, DateTimeOffset At);

public sealed record LivePictureSize(int Screen, long Bytes);

public sealed record LivePicturesReply(bool GoOn, string? Type = null, IReadOnlyList<LivePlace>? Places = null);

public sealed record LivePlace(int Screen, string Picture);

public enum UninstallState
{
    CodeSent,

    /// <summary>The User ID is right, but the email couldn't be sent.</summary>
    NotSent,
    Refused,
    TooMany,
    Approved,
}

/// <summary>Offline and At only for a try without internet, which the site hears of later.</summary>
public sealed record UninstallRequest(Guid Id, string Approver, bool? Offline = null, DateTimeOffset? At = null);

public sealed record UninstallCode(Guid Id, string Code);

/// <summary>Id is the approval that this PC has already.</summary>
public sealed record UninstallReply(UninstallState State, int? TriesLeft = null, int? CodeTriesLeft = null, int? WaitSeconds = null, Guid? Id = null);

public sealed record UninstallDone(Guid Id);

public sealed record UninstallDoneReply(bool Done);

public enum StopReason
{
    WindowsShutdown,
    Update,
    ApprovedRemoval,
    ServiceStoppedByPerson,
}

public enum PutAnswer
{
    Saved,

    /// <summary>The link has ended, so a new one is needed.</summary>
    Refused,

    /// <summary>It didn't get there.</summary>
    Failed,
}

public sealed record UpdateLinkRequest(string Version);

/// <param name="File">Where the file is, or null while the site doesn't have it.</param>
public sealed record UpdateLinkReply(string? File = null, long Bytes = 0);

public interface IServerConnection
{
    Task<EnrolReply> EnrolAsync(EnrolRequest request, CancellationToken cancel);

    Task<CheckInReply> CheckInAsync(string deviceKey, CheckInRequest request, CancellationToken cancel);

    Task<UploadReply> UploadAsync(string deviceKey, UploadBatch batch, CancellationToken cancel);

    Task<LinkReply> UploadLinkAsync(string deviceKey, UploadLinkRequest request, CancellationToken cancel);

    Task<LinkReply> ClipLinkAsync(string deviceKey, ClipLinkRequest request, CancellationToken cancel);

    Task<LinkReply> PageLinkAsync(string deviceKey, PageLinkRequest request, CancellationToken cancel);

    /// <summary>Sends a file straight to the file store. Throws only when it is told to stop.</summary>
    Task<PutAnswer> PutAsync(string link, string type, Stream file, CancellationToken cancel);

    Task<UpdateLinkReply> UpdateLinkAsync(string deviceKey, UpdateLinkRequest request, CancellationToken cancel);

    /// <summary>
    /// Fetches a file straight from the file store and puts it behind what an earlier try left at this path. False when it
    /// broke off, or is longer than this many bytes. Throws only when it is told to stop, or when it can't write.
    /// </summary>
    Task<bool> FetchAsync(string link, string path, long bytes, CancellationToken cancel);

    Task<MediaDoneReply> MediaDoneAsync(string deviceKey, MediaDoneRequest request, CancellationToken cancel);

    Task<LiveReply> LiveAnswerAsync(string deviceKey, LiveAnswer answer, CancellationToken cancel);

    /// <summary>What the productivity profile there says of apps and sites.</summary>
    Task<JudgeReply> JudgeAsync(string deviceKey, JudgeRequest request, CancellationToken cancel);

    Task<LivePicturesReply> LivePicturesAsync(string deviceKey, LivePicturesRequest request, CancellationToken cancel);

    Task<UninstallReply> UninstallRequestAsync(string deviceKey, UninstallRequest request, CancellationToken cancel);

    Task<UninstallReply> UninstallCodeAsync(string deviceKey, UninstallCode code, CancellationToken cancel);

    Task<UninstallDoneReply> UninstallDoneAsync(string deviceKey, UninstallDone done, CancellationToken cancel);
}

/// <summary>What must survive a restart. Save() is called after every change.</summary>
public interface IAgentStore
{
    string? DeviceKey { get; set; }

    Guid? EnrolRequestId { get; set; }

    /// <summary>Kept across restarts, so a cancelled PC records nothing even while offline.</summary>
    bool KeyRefused { get; set; }

    AgentSettings? Settings { get; set; }

    /// <summary>The Windows start in which the program is running, or null after a proper stop.</summary>
    string? RunningInBoot { get; set; }

    List<AgentEvent> WaitingEvents { get; }

    /// <summary>The newest notice that was confirmed in each Windows account, by its fingerprint.</summary>
    Dictionary<string, NoticeRead> NoticesConfirmed { get; }

    /// <summary>The fingerprints that the site has heard of. It takes nothing about any other account.</summary>
    HashSet<string> AccountsNamed { get; }

    List<NoticeConfirmation> WaitingNotices { get; }

    /// <summary>How far ahead the PC's clock was at the last check-in. Used until the next one.</summary>
    TimeSpan ClockOffset { get; set; }

    /// <summary>A batch already tried once. It keeps its number, so a repeat is saved once.</summary>
    UploadBatch? BatchInFlight { get; set; }

    /// <summary>The removal that was approved, or null.</summary>
    Guid? Removal { get; set; }

    /// <summary>Tries to remove the program without internet, which the site hasn't heard of yet.</summary>
    List<UninstallRequest> OfflineTries { get; }

    void Save();
}

public class ServerUnreachableException : Exception
{
    public ServerUnreachableException()
    {
    }

    public ServerUnreachableException(string message, Exception inner)
        : base(message, inner)
    {
    }

    /// <summary>Something on this PC, such as a firewall, doesn't let the program out.</summary>
    public bool IsHeldBack { get; init; }
}

/// <summary>The server took as much from this PC as it takes in an hour.</summary>
public sealed class ServerBusyException : ServerUnreachableException;

public sealed class DeviceKeyRefusedException : Exception;

/// <summary>The server will never accept this batch, picture or clip as it is.</summary>
public sealed class BatchRefusedException : Exception;

public sealed class ServerRefusedException(string code) : Exception(code)
{
    public string Code { get; } = code;
}
