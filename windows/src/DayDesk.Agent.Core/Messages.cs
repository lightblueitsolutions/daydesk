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

/// <summary>Settings is null when nothing changed.</summary>
public sealed record CheckInReply(DateTimeOffset ServerTime, AgentSettings? Settings);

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

public enum StopReason
{
    WindowsShutdown,
    Update,
    ApprovedRemoval,
    ServiceStoppedByPerson,
}

public interface IServerConnection
{
    Task<EnrolReply> EnrolAsync(EnrolRequest request, CancellationToken cancel);

    Task<CheckInReply> CheckInAsync(string deviceKey, CheckInRequest request, CancellationToken cancel);

    Task<UploadReply> UploadAsync(string deviceKey, UploadBatch batch, CancellationToken cancel);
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

/// <summary>The server will never accept this batch as it is.</summary>
public sealed class BatchRefusedException : Exception;

public sealed class ServerRefusedException(string code) : Exception(code)
{
    public string Code { get; } = code;
}
