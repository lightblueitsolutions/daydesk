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

public sealed record CheckInRequest(int SettingsVersion, string ProgramVersion, DateTimeOffset PcClock);

/// <summary>Settings is null when nothing changed.</summary>
public sealed record CheckInReply(DateTimeOffset ServerTime, AgentSettings? Settings);

/// <summary>Settings arrive already worked out by the server (architecture section 19 point 1).</summary>
public sealed record AgentSettings(int Version, bool Record)
{
    public static AgentSettings RecordNothing(int version) => new(version, Record: false);
}

public enum AgentEventKind
{
    Tamper,
}

public sealed record AgentEvent(Guid Id, AgentEventKind Kind, DateTimeOffset At);

public sealed record EventBatch(Guid BatchId, IReadOnlyList<AgentEvent> Events);

/// <summary>Refused lists events the server would not accept. Null means all were accepted.</summary>
public sealed record UploadReply(IReadOnlyList<Guid>? Refused);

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

    Task<UploadReply> SendEventsAsync(string deviceKey, EventBatch batch, CancellationToken cancel);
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

    /// <summary>A batch already tried once. It keeps its number, so a repeat is saved once.</summary>
    EventBatch? BatchInFlight { get; set; }

    void Save();
}

public sealed class ServerUnreachableException : Exception
{
    public ServerUnreachableException()
    {
    }

    public ServerUnreachableException(string message, Exception inner)
        : base(message, inner)
    {
    }
}

public sealed class DeviceKeyRefusedException : Exception;

/// <summary>The server will never accept this batch as it is.</summary>
public sealed class BatchRefusedException : Exception;

public sealed class ServerRefusedException(string code) : Exception(code)
{
    public string Code { get; } = code;
}
