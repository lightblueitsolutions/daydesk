namespace DayDesk.Agent.Core;

/// <summary>What the PC says about itself. BootId changes each time Windows starts.</summary>
public sealed record PcFacts(string PcName, string WindowsVersion, string ProgramVersion, string BootId = "boot-1");

/// <summary>RequestId stays the same when a lost reply is asked for again, so one PC is made.</summary>
public sealed record EnrolRequest(Guid RequestId, string EnrolmentCode, string PcName, string WindowsVersion, string ProgramVersion);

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
    WindowsAccount? Account = null);

/// <summary>Settings is null when nothing changed, and Commands when there is nothing to do.</summary>
public sealed record CheckInReply(DateTimeOffset ServerTime, AgentSettings? Settings, IReadOnlyList<AgentCommand>? Commands = null);

/// <summary>
/// Something to do now. The site says it at each check-in until it is done. Which parts are there goes by the
/// name, and a name that isn't known is left alone.
/// </summary>
public sealed record AgentCommand(string Name, Guid Id = default, int Screen = 0, int Seconds = 0, bool Stop = false)
{
    public const string Record = "record";
    public const string CaptureNow = "capture_now";
}

/// <summary>
/// What the site asked for at a check-in. It is meant for the person in the account that this check-in named,
/// and only for as long as the site would say it again.
/// </summary>
/// <param name="At">When it was heard, on the PC's own stopwatch.</param>
public sealed record Asked(IReadOnlyList<AgentCommand> Commands, WindowsAccount? Of, long At)
{
    public static readonly Asked Nothing = new([], null, 0);
}

public enum AgentEventKind
{
    Tamper,
}

public sealed record AgentEvent(Guid Id, AgentEventKind Kind, DateTimeOffset At);

public sealed record UploadBatch(
    Guid BatchId,
    IReadOnlyList<AgentEvent> Events,
    HardwareFacts? Hardware = null,
    IReadOnlyList<NoticeConfirmation>? Notices = null,
    IReadOnlyList<MinuteRow>? Minutes = null,
    IReadOnlyList<AppPiece>? Apps = null);

/// <summary>Both lists name what the server would not accept. Null means all was accepted.</summary>
public sealed record UploadReply(IReadOnlyList<Guid>? Refused, IReadOnlyList<DateTimeOffset>? RefusedMinutes = null);

/// <summary>Asks where a picture may go. Kind is always "screenshot".</summary>
public sealed record UploadLinkRequest(
    Guid Id, MediaKind Kind, DateTimeOffset At, string Account, int Screen, long Bytes, long SmallBytes, bool Blurred, ShotReason Reason);

public sealed record ClipLinkRequest(Guid Id, DateTimeOffset At, string Account, int Seconds, int Screen, long Bytes);

/// <summary>Where the file goes and what kind it is. Done means that it is there already.</summary>
public sealed record LinkReply(bool Done, string? Type = null, string? Picture = null, string? Small = null, string? Clip = null);

/// <summary>Text is null when it wasn't read.</summary>
public sealed record MediaDoneRequest(Guid Id, string? Text = null);

public sealed record MediaDoneReply(bool Saved);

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

public interface IServerConnection
{
    Task<EnrolReply> EnrolAsync(EnrolRequest request, CancellationToken cancel);

    Task<CheckInReply> CheckInAsync(string deviceKey, CheckInRequest request, CancellationToken cancel);

    Task<UploadReply> UploadAsync(string deviceKey, UploadBatch batch, CancellationToken cancel);

    Task<LinkReply> UploadLinkAsync(string deviceKey, UploadLinkRequest request, CancellationToken cancel);

    Task<LinkReply> ClipLinkAsync(string deviceKey, ClipLinkRequest request, CancellationToken cancel);

    /// <summary>Sends a file straight to the file store. Throws only when it is told to stop.</summary>
    Task<PutAnswer> PutAsync(string link, string type, Stream file, CancellationToken cancel);

    Task<MediaDoneReply> MediaDoneAsync(string deviceKey, MediaDoneRequest request, CancellationToken cancel);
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
