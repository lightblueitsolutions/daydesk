using DayDesk.Agent.Core;

namespace DayDesk.Agent.Tests;

/// <summary>
/// Stands in for the upload entrance (docs/04-architecture.md section 19) until M0.3 is merged.
/// Made-up data only.
/// </summary>
internal sealed class StandInServer : IServerConnection
{
    public const string GoodCode = "DEMO-ENROL-CODE";
    public const string IssuedKey = "demo-device-key-not-real";

    public bool IsOnline { get; set; } = true;
    public bool KeyCancelled { get; set; }
    public bool LoseNextReply { get; set; }
    public DateTimeOffset ServerTime { get; set; } = new(2027, 1, 4, 4, 0, 0, TimeSpan.Zero);
    public AgentSettings Settings { get; set; } = AgentSettings.RecordNothing(version: 1);

    public List<EnrolRequest> Enrolments { get; } = [];
    public List<CheckInRequest> CheckIns { get; } = [];
    public Dictionary<Guid, EventBatch> Batches { get; } = [];

    public Task<EnrolReply> EnrolAsync(EnrolRequest request, CancellationToken cancel)
    {
        ThrowIfOffline();
        if (request.EnrolmentCode != GoodCode)
        {
            throw new ServerRefusedException("expired");
        }

        Enrolments.Add(request);
        return Task.FromResult(new EnrolReply(IssuedKey));
    }

    public Task<CheckInReply> CheckInAsync(string deviceKey, CheckInRequest request, CancellationToken cancel)
    {
        ThrowIfOffline();
        ThrowIfKeyRefused(deviceKey);
        CheckIns.Add(request);
        var changed = request.SettingsVersion == Settings.Version ? null : Settings;
        return Task.FromResult(new CheckInReply(ServerTime, changed));
    }

    public Task SendEventsAsync(string deviceKey, EventBatch batch, CancellationToken cancel)
    {
        ThrowIfOffline();
        ThrowIfKeyRefused(deviceKey);

        // The same batch sent twice is saved once (section 3.3 point 4).
        Batches.TryAdd(batch.BatchId, batch);
        if (LoseNextReply)
        {
            LoseNextReply = false;
            throw new ServerUnreachableException();
        }

        return Task.CompletedTask;
    }

    private void ThrowIfOffline()
    {
        if (!IsOnline)
        {
            throw new ServerUnreachableException();
        }
    }

    private void ThrowIfKeyRefused(string deviceKey)
    {
        if (KeyCancelled || deviceKey != IssuedKey)
        {
            throw new DeviceKeyRefusedException();
        }
    }
}

internal sealed class MemoryStore : IAgentStore
{
    public string? DeviceKey { get; set; }
    public AgentSettings? Settings { get; set; }
    public string? RunningInBoot { get; set; }
    public List<AgentEvent> WaitingEvents { get; } = [];
    public EventBatch? BatchInFlight { get; set; }
    public void Save()
    {
    }
}
