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

    public bool BusyWithRules { get; set; }
    /// <summary>A firewall on the PC lets nothing out.</summary>
    public bool IsHeldBack { get; set; }
    public Guid? BadPart { get; set; }
    public Guid? RefusesDispute { get; set; }
    public string? RefusesApp { get; set; }
    public bool IsBusy { get; set; }
    public int Uploads { get; private set; }
    public Dictionary<Guid, string> Pcs { get; } = [];
    public DateTimeOffset ServerTime { get; set; } = new(2027, 1, 4, 4, 0, 0, TimeSpan.Zero);
    public AgentSettings Settings { get; set; } = AgentSettings.RecordNothing(version: 1);

    public List<AgentCommand>? Commands { get; set; }
    public string? WakeChannel { get; set; }
    public string? WakeAddress { get; set; }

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
        return Task.FromResult(new CheckInReply(ServerTime, changed, Commands, WakeChannel, WakeAddress));
    }

    public Task<UploadReply> UploadAsync(string deviceKey, UploadBatch batch, CancellationToken cancel)
    {
        ThrowIfOffline();
        ThrowIfKeyRefused(deviceKey);
        Uploads++;
        WhileUploading?.Invoke();

        if (UploadsBroken)
        {
            throw new ServerUnreachableException();
        }

        if (IsBusy || (BusyWithRules && batch.RuleFires is not null))
        {
            throw new ServerBusyException();
        }

        if (RefusesApp is not null && batch.Apps?.Any(a => a.App == RefusesApp) == true)
        {
            throw new BatchRefusedException();
        }

        if (batch.Events.Any(e => e.Id == BadPart) || batch.Notices?.Any(n => n.Id == BadPart) == true || batch.Disputes?.Any(d => d.Id == BadPart) == true)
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

        var refused = (batch.Notices?.Where(n => !_known.Contains(n.Account)).Select(n => n.Id) ?? [])
            .Concat(batch.Disputes?.Where(d => d.Id == RefusesDispute).Select(d => d.Id) ?? []).ToList();
        return Task.FromResult(new UploadReply(refused is { Count: > 0 } ? refused : null));
    }

    // ---- pictures and clips

    public bool HasNoStore { get; set; }
    public bool LinksHaveEnded { get; set; }
    public bool GaveUp { get; set; }
    public Guid? NeverTakes { get; set; }
    public bool StoreIsDown { get; set; }
    public HashSet<Guid> NeverGetsThere { get; } = [];
    public int Puts { get; private set; }
    public List<object> LinksAsked { get; } = [];
    public Dictionary<string, (string Type, byte[] Bytes)> Files { get; } = [];
    public List<Guid> MediaThere { get; } = [];
    public Dictionary<Guid, string?> Texts { get; } = [];

    public Task<LinkReply> UploadLinkAsync(string deviceKey, UploadLinkRequest request, CancellationToken cancel) =>
        Task.FromResult(LinkFor(deviceKey, request.Id, request) ? new LinkReply(true)
            : new LinkReply(false, "image/webp", Picture: $"{request.Id}/{request.Bytes}/picture", Small: $"{request.Id}/{request.SmallBytes}/small"));

    public Task<LinkReply> ClipLinkAsync(string deviceKey, ClipLinkRequest request, CancellationToken cancel) =>
        Task.FromResult(LinkFor(deviceKey, request.Id, request) ? new LinkReply(true)
            : new LinkReply(false, "video/mp4", Clip: $"{request.Id}/{request.Bytes}/clip"));

    public Task<LinkReply> PageLinkAsync(string deviceKey, PageLinkRequest request, CancellationToken cancel) =>
        !Batches.Values.Any(b => b.Prints?.Any(p => p.Id == request.Print) == true)
            ? throw new BatchRefusedException()
            : Task.FromResult(LinkFor(deviceKey, request.Id, request) ? new LinkReply(true)
                : new LinkReply(false, "image/webp", Picture: $"{request.Id}/{request.Bytes}/page"));

    public async Task<PutAnswer> PutAsync(string link, string type, Stream file, CancellationToken cancel)
    {
        Puts++;
        if (!IsOnline || StoreIsDown || NeverGetsThere.Any(id => link.StartsWith($"{id}", StringComparison.Ordinal)))
        {
            return PutAnswer.Failed;
        }

        using var copy = new MemoryStream();
        await file.CopyToAsync(copy, cancel);
        var parts = link.Split('/');
        if (LinksHaveEnded || long.Parse(parts[1], System.Globalization.CultureInfo.InvariantCulture) != copy.Length)
        {
            return PutAnswer.Refused;
        }

        Files[$"{parts[0]}/{parts[2]}".TrimEnd('/')] = (type, copy.ToArray());
        return PutAnswer.Saved;
    }

    public Task<MediaDoneReply> MediaDoneAsync(string deviceKey, MediaDoneRequest request, CancellationToken cancel)
    {
        ThrowIfOffline();
        ThrowIfKeyRefused(deviceKey);
        if (GaveUp)
        {
            GaveUp = false;
            return Task.FromResult(new MediaDoneReply(false));
        }

        MediaThere.Add(request.Id);
        Texts[request.Id] = request.Text;
        return Task.FromResult(new MediaDoneReply(true));
    }

    // ---- a newer version of the program

    public byte[]? NewProgram { get; set; }
    public bool RefusesUpdateLink { get; set; }
    public int? BreaksOffAfter { get; set; }
    public Action? WhileFetching { get; set; }
    public int UpdateLinksAsked { get; private set; }
    public List<long> FetchedFrom { get; } = [];

    public Task<UpdateLinkReply> UpdateLinkAsync(string deviceKey, UpdateLinkRequest request, CancellationToken cancel)
    {
        ThrowIfOffline();
        ThrowIfKeyRefused(deviceKey);
        UpdateLinksAsked++;
        return RefusesUpdateLink ? throw new BatchRefusedException()
            : Task.FromResult(NewProgram is null ? new UpdateLinkReply() : new UpdateLinkReply($"https://files.invalid/{request.Version}", NewProgram.Length));
    }

    public async Task<bool> FetchAsync(string link, string path, long bytes, CancellationToken cancel)
    {
        await using var file = new FileStream(path, FileMode.Append);
        FetchedFrom.Add(file.Position);
        var end = BreaksOffAfter ?? NewProgram!.Length;
        await file.WriteAsync(NewProgram.AsMemory((int)file.Position..end), cancel);
        WhileFetching?.Invoke();
        var isWhole = BreaksOffAfter is null;
        BreaksOffAfter = null;
        return isWhole;
    }

    // ---- what a productivity profile says

    public Dictionary<ProfileName, ProfileAnswer> Profile { get; } = [];
    public string ProfileVersion { get; set; } = "one";
    public List<JudgeRequest> Judged { get; } = [];
    public Action? WhileJudging { get; set; }

    public Task<JudgeReply> JudgeAsync(string deviceKey, JudgeRequest request, CancellationToken cancel)
    {
        ThrowIfOffline();
        ThrowIfKeyRefused(deviceKey);
        Judged.Add(request);
        WhileJudging?.Invoke();
        return IsBusy ? throw new ServerBusyException()
            : Task.FromResult(new JudgeReply(ProfileVersion, ProfileVersion.Length == 0 ? [] : [.. request.Items
                .Select(i => Profile.GetValueOrDefault(i.Site is { } site ? new ProfileName(site, IsSite: true) : new ProfileName(i.App!))).OfType<ProfileAnswer>()]));
    }

    // ---- live view

    public List<LiveAnswer> LiveAnswers { get; } = [];
    public List<LivePicturesRequest> LivePictures { get; } = [];
    public HashSet<Guid> LiveEnded { get; } = [];
    public Action? WhilePlacesAreAsked { get; set; }
    public Task SlowPlaces { get; set; } = Task.CompletedTask;
    public Action? WhileUploading { get; set; }

    public Task<LiveReply> LiveAnswerAsync(string deviceKey, LiveAnswer answer, CancellationToken cancel)
    {
        ThrowIfOffline();
        ThrowIfKeyRefused(deviceKey);
        LiveAnswers.Add(answer);
        if (answer.Refused is not null and not LiveRefusal.NoVideo)
        {
            LiveEnded.Add(answer.Id);
        }

        return Task.FromResult(new LiveReply(!LiveEnded.Contains(answer.Id)));
    }

    public async Task<LivePicturesReply> LivePicturesAsync(string deviceKey, LivePicturesRequest request, CancellationToken cancel)
    {
        ThrowIfOffline();
        ThrowIfKeyRefused(deviceKey);
        LivePictures.Add(request);
        WhilePlacesAreAsked?.Invoke();
        await SlowPlaces;
        return LiveEnded.Contains(request.Id)
            ? new LivePicturesReply(false)
            : new LivePicturesReply(true, "image/webp", [.. request.Pictures.Select(p => new LivePlace(p.Screen, $"live {p.Screen}/{p.Bytes}/"))]);
    }

    // ---- removal, as src/app/api/device/uninstall-request and its neighbours answer

    public const string Approver = "40128338";
    public const string UninstallCode = "271604";

    public bool EmailIsDown { get; set; }
    public bool RequestsAreBusy { get; set; }
    public Guid? ApprovedAlready { get; set; }
    public List<UninstallRequest> UninstallRequests { get; } = [];
    public List<UninstallCode> UninstallCodes { get; } = [];
    public List<Guid> UninstallsDone { get; } = [];
    private int _wrongCodes;
    private Guid? _codeFor;

    public Task<UninstallReply> UninstallRequestAsync(string deviceKey, UninstallRequest request, CancellationToken cancel)
    {
        ThrowIfOffline();
        ThrowIfKeyRefused(deviceKey);
        if (RequestsAreBusy)
        {
            throw new ServerBusyException();
        }

        UninstallRequests.Add(request);
        if (request.Offline == true)
        {
            return Task.FromResult(new UninstallReply(UninstallState.Refused));
        }

        if (LoseNextReply)
        {
            LoseNextReply = false;
            throw new ServerUnreachableException();
        }

        if (ApprovedAlready is { } approved)
        {
            return Task.FromResult(new UninstallReply(UninstallState.Approved, Id: approved));
        }

        var tried = UninstallRequests.Count + UninstallCodes.Count;
        if (tried > 5)
        {
            return Task.FromResult(new UninstallReply(UninstallState.TooMany, WaitSeconds: 3600));
        }

        if (request.Approver != Approver)
        {
            return Task.FromResult(new UninstallReply(UninstallState.Refused, 5 - tried));
        }

        (_codeFor, _wrongCodes) = (request.Id, 0);
        return Task.FromResult(new UninstallReply(EmailIsDown ? UninstallState.NotSent : UninstallState.CodeSent, 5 - tried));
    }

    public Task<UninstallReply> UninstallCodeAsync(string deviceKey, UninstallCode code, CancellationToken cancel)
    {
        ThrowIfOffline();
        ThrowIfKeyRefused(deviceKey);
        if (code == new UninstallCode(_codeFor ?? Guid.Empty, UninstallCode))
        {
            return Task.FromResult(new UninstallReply(UninstallState.Approved));
        }

        UninstallCodes.Add(code);
        _wrongCodes++;
        var left = 5 - UninstallRequests.Count - UninstallCodes.Count;
        return Task.FromResult(left < 0
            ? new UninstallReply(UninstallState.TooMany, WaitSeconds: 3600)
            : new UninstallReply(UninstallState.Refused, left, CodeTriesLeft: 3 - _wrongCodes));
    }

    public Task<UninstallDoneReply> UninstallDoneAsync(string deviceKey, UninstallDone done, CancellationToken cancel)
    {
        ThrowIfOffline();
        ThrowIfKeyRefused(deviceKey);
        UninstallsDone.Add(done.Id);
        return Task.FromResult(new UninstallDoneReply(true));
    }

    private bool LinkFor(string deviceKey, Guid id, object request)
    {
        ThrowIfOffline();
        ThrowIfKeyRefused(deviceKey);
        LinksAsked.Add(request);
        if (IsBusy)
        {
            throw new ServerBusyException();
        }

        if (HasNoStore)
        {
            throw new ServerUnreachableException();
        }

        return id == NeverTakes ? throw new BatchRefusedException() : MediaThere.Contains(id);
    }

    private void ThrowIfOffline()
    {
        if (IsHeldBack)
        {
            throw new ServerUnreachableException { IsHeldBack = true };
        }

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
    public Guid? Removal { get; set; }
    public List<UninstallRequest> OfflineTries { get; init; } = [];

    public void Save() => _saved = JsonSerializer.Serialize(this);

    public MemoryStore Reopen()
    {
        var again = JsonSerializer.Deserialize<MemoryStore>(_saved)!;
        again._saved = _saved;
        return again;
    }
}
