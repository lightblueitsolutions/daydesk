using System.Text.Json;
using DayDesk.Agent.Core;

namespace DayDesk.Agent.Tests;

/// <summary>
/// Stands in for the upload entrance (docs/04-architecture.md section 19). Made-up data only.
/// </summary>
internal sealed class StandInServer : IServerConnection
{
    public const string GoodCode = "DEMO-ENROL-CODE";
    public const string IssuedKey = "demo-device-key-not-real";

    public bool IsOnline { get; set; } = true;
    public bool KeyCancelled { get; set; }
    public bool LoseNextReply { get; set; }
    public bool LoseNextEnrolReply { get; set; }
    public bool UploadsBroken { get; set; }
    public Guid? BadPart { get; set; }
    public string? RefusesApp { get; set; }
    public bool IsBusy { get; set; }
    public int Uploads { get; private set; }
    public Dictionary<Guid, string> Pcs { get; } = [];
    public DateTimeOffset ServerTime { get; set; } = new(2027, 1, 4, 4, 0, 0, TimeSpan.Zero);
    public AgentSettings Settings { get; set; } = AgentSettings.RecordNothing(version: 1);

    public List<EnrolRequest> Enrolments { get; } = [];
    public List<CheckInRequest> CheckIns { get; } = [];
    public Dictionary<Guid, UploadBatch> Batches { get; } = [];

    /// <summary>As the site does: an account is known once a check-in named it.</summary>
    private readonly HashSet<string> _known = [];

    public Task<EnrolReply> EnrolAsync(EnrolRequest request, CancellationToken cancel)
    {
        ThrowIfOffline();
        if (request.EnrolmentCode != GoodCode)
        {
            throw new ServerRefusedException("expired");
        }

        Enrolments.Add(request);
        Pcs.TryAdd(request.RequestId, request.PcName); // The same request twice is one PC.
        if (LoseNextEnrolReply)
        {
            LoseNextEnrolReply = false;
            throw new ServerUnreachableException();
        }

        return Task.FromResult(new EnrolReply(IssuedKey));
    }

    public Task<CheckInReply> CheckInAsync(string deviceKey, CheckInRequest request, CancellationToken cancel)
    {
        ThrowIfOffline();
        ThrowIfKeyRefused(deviceKey);
        CheckIns.Add(request);
        if (request.Account is { } account && Settings.MayName(account))
        {
            _known.Add(account.Fingerprint);
        }

        var changed = request.SettingsVersion == Settings.Version ? null : Settings;
        return Task.FromResult(new CheckInReply(ServerTime, changed));
    }

    public Task<UploadReply> UploadAsync(string deviceKey, UploadBatch batch, CancellationToken cancel)
    {
        ThrowIfOffline();
        ThrowIfKeyRefused(deviceKey);
        Uploads++;

        if (UploadsBroken)
        {
            throw new ServerUnreachableException();
        }

        if (IsBusy)
        {
            throw new ServerBusyException();
        }

        if (RefusesApp is not null && batch.Apps?.Any(a => a.App == RefusesApp) == true)
        {
            throw new BatchRefusedException();
        }

        if (batch.Events.Any(e => e.Id == BadPart) || batch.Notices?.Any(n => n.Id == BadPart) == true)
        {
            throw new BatchRefusedException();
        }

        // The same batch sent twice is saved once (section 3.3 point 4).
        Batches.TryAdd(batch.BatchId, batch);
        if (LoseNextReply)
        {
            LoseNextReply = false;
            throw new ServerUnreachableException();
        }

        var refused = batch.Notices?.Where(n => !_known.Contains(n.Account)).Select(n => n.Id).ToList();
        return Task.FromResult(new UploadReply(refused is { Count: > 0 } ? refused : null));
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

/// <summary>Keeps only what was saved, so a missing Save() shows up as lost data after a restart.</summary>
internal sealed class MemoryStore : IAgentStore
{
    private string _saved = "{}";

    public string? DeviceKey { get; set; }
    public Guid? EnrolRequestId { get; set; }
    public bool KeyRefused { get; set; }
    public AgentSettings? Settings { get; set; }
    public string? RunningInBoot { get; set; }
    public List<AgentEvent> WaitingEvents { get; init; } = [];
    public Dictionary<string, NoticeRead> NoticesConfirmed { get; init; } = [];
    public HashSet<string> AccountsNamed { get; init; } = [];
    public List<NoticeConfirmation> WaitingNotices { get; init; } = [];
    public TimeSpan ClockOffset { get; set; }
    public UploadBatch? BatchInFlight { get; set; }

    public void Save() => _saved = JsonSerializer.Serialize(this);

    public MemoryStore Reopen()
    {
        var again = JsonSerializer.Deserialize<MemoryStore>(_saved)!;
        again._saved = _saved;
        return again;
    }
}
