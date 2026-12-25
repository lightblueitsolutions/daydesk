namespace DayDesk.Agent.Core;

/// <summary>An app or a site by its name, as a productivity profile knows it. A site is here without its www.</summary>
public sealed record ProfileName(string Name, bool IsSite = false)
{
    private const int LongestApp = 120;

    /// <summary>In any capitals.</summary>
    public bool Equals(ProfileName? other) => other is not null && IsSite == other.IsSite && string.Equals(Name, other.Name, StringComparison.OrdinalIgnoreCase);

    public override int GetHashCode() => HashCode.Combine(IsSite, StringComparer.OrdinalIgnoreCase.GetHashCode(Name));

    /// <summary>
    /// What a profile can say something about. Null for Windows' own parts, for DayDesk, and for a browser, unless it shows
    /// a site.
    /// </summary>
    /// <param name="file">The program's file, without its ending.</param>
    public static ProfileName? Of(string file, string app, bool isBrowser, string? address)
    {
        if (WindowsParts.IsOne(file))
        {
            return null;
        }

        return isBrowser ? OfSite(address) : Words.Clean(app, LongestApp) is { } name ? new ProfileName(name) : null;
    }

    internal static ProfileName? OfSite(string? address) => RuleTarget.HostOf(address) is { } host && host.Contains('.', StringComparison.Ordinal)
        ? new ProfileName((host.StartsWith("www.", StringComparison.OrdinalIgnoreCase) ? host[4..] : host).ToLowerInvariant(), IsSite: true) : null;
}

/// <summary>Asks what the profile there says of these names.</summary>
public sealed record JudgeRequest(string Account, IReadOnlyList<JudgeItem> Items);

public sealed record JudgeItem(string? App = null, string? Site = null);

/// <summary>What has no answer for a rule is fine.</summary>
/// <param name="Version">Of what the profile says. Empty when the site doesn't answer now, as in Private time.</param>
public sealed record JudgeReply(string Version, IReadOnlyList<ProfileAnswer>? Answers = null);

/// <param name="State">When somebody here has asked for it: whether they still wait, or were told no.</param>
public sealed record ProfileAnswer(Guid Rule, string? App = null, string? Site = null, string? Answer = null, string? State = null)
{
    /// <summary>Keep it closed.</summary>
    public const string Block = "block";

    /// <summary>Leave it open, and ask the person.</summary>
    public const string Ask = "ask";

    internal ProfileName? Name => Site is not null ? new ProfileName(Site, IsSite: true) : App is not null ? new ProfileName(App) : null;
}

/// <summary>What the site said of one name. Without answers it is fine.</summary>
public sealed record KeptName(string Name, bool IsSite = false, IReadOnlyList<ProfileAnswer>? Answers = null);

/// <summary>What the site said in one account, the oldest first.</summary>
public sealed record KeptAnswers(string Account, string Version, List<KeptName> Names);

/// <summary>
/// Asks the site once for each app and site that comes to the front what the productivity profile says of it, and keeps
/// the answer, also over a restart and without internet (docs/device-messages.md, "What a profile says").
/// </summary>
public sealed class ProfileDesk(TimeProvider time, Outbox outbox, string server)
{
    private const int MostKept = 2000;
    private const int MostAtOnce = 100;
    private static readonly TimeSpan Later = TimeSpan.FromMinutes(1);
    private static readonly TimeSpan SoonAgain = TimeSpan.FromSeconds(15);

    private readonly Lock _gate = new();
    private readonly ProfileName? _own = ProfileName.OfSite(server);
    private readonly List<KeptAnswers> _kept = Read(outbox);
    private readonly Dictionary<ProfileName, IReadOnlyList<ProfileAnswer>> _known = [];
    private readonly List<ProfileName> _wanted = [];

    /// <summary>What the last check-in of each account said. An answer from before it doesn't count any more.</summary>
    private readonly Dictionary<string, string> _told = [];

    /// <summary>The site couldn't take the question. It is asked again when something changes.</summary>
    private readonly HashSet<ProfileName> _refused = [];
    private Asked? _followed;
    private string? _account;
    private bool _mayAsk;
    private long? _waitsSince;
    private TimeSpan _waits;
    private string? _saveProblem;

    /// <summary>Called when there is something to ask.</summary>
    public Action? Wanted { get; set; }

    public string? Problem { get; private set; }

    /// <param name="mayAsk">Whether a rule here goes by a profile. False in Private time: what is kept still counts then.</param>
    /// <param name="isOver">No rule here goes by a profile any more, so nothing needs to be kept.</param>
    public void SetFront(WindowsAccount? account, bool mayAsk, bool isOver)
    {
        lock (_gate)
        {
            _mayAsk = mayAsk;
            if (account?.Fingerprint != _account)
            {
                _account = account?.Fingerprint;
                _wanted.Clear();
                _refused.Clear();
                Know();
            }

            if (!mayAsk)
            {
                _wanted.Clear();
            }

            if (isOver && _account is not null && _kept.RemoveAll(k => k.Account == _account) > 0)
            {
                Know();
                Save();
            }
        }
    }

    /// <summary>A check-in says which version is right. Kept answers of another one go, and what is in front is asked for again.</summary>
    public void Follow(Asked asked)
    {
        lock (_gate)
        {
            if (ReferenceEquals(asked, _followed))
            {
                return;
            }

            _followed = asked;
            if (asked is not { ProfileVersion: { Length: > 0 } version, Of: { } of })
            {
                return;
            }

            if (_told.GetValueOrDefault(of.Fingerprint) != version)
            {
                _told[of.Fingerprint] = version;
                _refused.Clear();
            }

            if (_kept.RemoveAll(k => k.Account == of.Fingerprint && k.Version != version) > 0)
            {
                Know();
                Save();
            }
        }
    }

    /// <summary>This is in front, and a rule goes by its profile now.</summary>
    public void Seen(ProfileName name)
    {
        lock (_gate)
        {
            if (!_mayAsk || _account is null || IsOwn(name) || _known.ContainsKey(name) || _refused.Contains(name) || _wanted.Contains(name))
            {
                return;
            }

            if (_wanted.Count >= MostAtOnce)
            {
                _wanted.RemoveAt(0);
            }

            _wanted.Add(name);
        }

        Wanted?.Invoke();
    }

    /// <summary>What the profile says of it for this rule. Null when it is fine, or isn't known yet.</summary>
    public ProfileAnswer? Of(Guid rule, ProfileName name)
    {
        lock (_gate)
        {
            return IsOwn(name) ? null : _known.GetValueOrDefault(name)?.FirstOrDefault(a => a.Rule == rule);
        }
    }

    /// <summary>All that this rule keeps closed, as far as it was asked for.</summary>
    public IReadOnlyList<ProfileName> Blocked(Guid rule)
    {
        lock (_gate)
        {
            return [.. _known.Values.SelectMany(a => a).Where(a => a.Rule == rule && a.Answer == ProfileAnswer.Block).Select(a => a.Name).OfType<ProfileName>().Where(n => !IsOwn(n)).Distinct()];
        }
    }

    /// <summary>One question to the site, if there is one. Answers with how long to wait when nothing new comes.</summary>
    public async Task<TimeSpan> RunOnceAsync(IServerConnection server, string? key, CancellationToken cancel)
    {
        if (key is null)
        {
            return Later;
        }

        if (Next(out var wait, out var told) is not { } request)
        {
            return wait;
        }

        try
        {
            Take(request, await server.JudgeAsync(key, request, cancel).ConfigureAwait(false), told);
            Problem = _saveProblem;
        }
        catch (BatchRefusedException)
        {
            Refuse(request);
        }
        catch (ServerBusyException)
        {
            Wait(Later);
        }
        catch (Exception problem) when (problem is ServerUnreachableException or DeviceKeyRefusedException or ServerRefusedException)
        {
            // Until it is answered it stays open.
            Wait(SoonAgain);
        }

        return Next(out var rest, out _) is null ? rest : TimeSpan.Zero;
    }

    private JudgeRequest? Next(out TimeSpan wait, out string? told)
    {
        lock (_gate)
        {
            wait = Later;
            told = _account is null ? null : _told.GetValueOrDefault(_account);
            if (_waitsSince is { } since && _waits - time.GetElapsedTime(since) is var left && left > TimeSpan.Zero)
            {
                wait = left;
                return null;
            }

            return _account is null || !_mayAsk || _wanted.Count == 0 ? null
                : new JudgeRequest(_account, [.. _wanted.Select(n => n.IsSite ? new JudgeItem(Site: n.Name) : new JudgeItem(App: n.Name))]);
        }
    }

    private void Wait(TimeSpan howLong)
    {
        lock (_gate)
        {
            (_waitsSince, _waits) = (time.GetTimestamp(), howLong);
        }
    }

    private void Refuse(JudgeRequest request)
    {
        lock (_gate)
        {
            if (request.Account == _account)
            {
                foreach (var name in request.Items.Select(NameOf))
                {
                    _wanted.Remove(name);
                    _refused.Add(name);
                }
            }

            Problem = "the site refused a question";
        }
    }

    private static ProfileName NameOf(JudgeItem item) => item.Site is { } site ? new ProfileName(site, IsSite: true) : new ProfileName(item.App!);

    /// <param name="toldBefore">The version that the last check-in had named when it was asked.</param>
    private void Take(JudgeRequest request, JudgeReply reply, string? toldBefore)
    {
        lock (_gate)
        {
            if (_told.GetValueOrDefault(request.Account) is { } told && told != toldBefore && told != reply.Version && !string.IsNullOrEmpty(reply.Version))
            {
                // It changed while the answer was on its way. The next one is right.
                return;
            }

            if (string.IsNullOrEmpty(reply.Version))
            {
                (_waitsSince, _waits) = (time.GetTimestamp(), SoonAgain);
                return;
            }

            var kept = _kept.Find(k => k.Account == request.Account);
            if (kept?.Version != reply.Version)
            {
                _kept.RemoveAll(k => k.Account == request.Account);
                kept = new KeptAnswers(request.Account, reply.Version, []);
            }

            // The account that is in use now is the last one, so its names are the last to go.
            _kept.Remove(kept!);
            _kept.Add(kept!);
            var asked = request.Items.Select(NameOf).ToList();
            var answers = (reply.Answers ?? []).ToLookup(a => a.Name);
            foreach (var name in asked)
            {
                kept!.Names.RemoveAll(n => new ProfileName(n.Name, n.IsSite) == name);
                kept.Names.Add(new KeptName(name.Name, name.IsSite, answers.Contains(name) ? [.. answers[name]] : null));
            }

            for (var tooMany = _kept.Sum(k => k.Names.Count) - MostKept; tooMany > 0;)
            {
                var first = _kept.Find(k => k.Names.Count > 0)!;
                var go = Math.Min(tooMany, first.Names.Count);
                first.Names.RemoveRange(0, go);
                tooMany -= go;
            }

            _kept.RemoveAll(k => k.Names.Count == 0);
            if (request.Account == _account)
            {
                _wanted.RemoveAll(asked.Contains);
            }

            Know();
            Save();
        }
    }

    private bool IsOwn(ProfileName name) => name.IsSite && (IsUnder(name.Name, "daydesk.in") || (_own is not null && IsUnder(name.Name, _own.Name)));

    private static bool IsUnder(string host, string site) =>
        host.Equals(site, StringComparison.OrdinalIgnoreCase) || host.EndsWith("." + site, StringComparison.OrdinalIgnoreCase);

    /// <summary>What is kept of the account in front, to be found quickly.</summary>
    private void Know()
    {
        _known.Clear();
        foreach (var name in _kept.Find(k => k.Account == _account)?.Names ?? [])
        {
            _known[new ProfileName(name.Name, name.IsSite)] = name.Answers ?? [];
        }
    }

    private void Save()
    {
        try
        {
            outbox.KeepProfiles(_kept);
            Problem = _saveProblem = null;
        }
        catch (Exception problem) when (problem is IOException or UnauthorizedAccessException)
        {
            Problem = _saveProblem = problem.GetType().Name;
        }
    }

    private static List<KeptAnswers> Read(Outbox outbox)
    {
        try
        {
            return outbox.ReadProfiles() ?? [];
        }
        catch (Exception problem) when (problem is IOException or UnauthorizedAccessException)
        {
            return [];
        }
    }
}

/// <summary>
/// For the window "Not on your profile": once it was answered, it doesn't come again until that app or site was closed.
/// </summary>
/// <param name="isOpen">Whether this window is still there.</param>
public sealed class AnsweredNames(TimeProvider time, Func<long, bool> isOpen)
{
    private const int MostNames = 500;

    /// <summary>Nobody can see that a tab was closed. A site that wasn't in front for so long counts as closed.</summary>
    private static readonly TimeSpan OutOfSight = TimeSpan.FromMinutes(10);

    private readonly Lock _gate = new();
    private readonly Dictionary<ProfileName, (long Window, long At)> _seen = [];
    private readonly Dictionary<ProfileName, long> _answeredIn = [];
    private readonly HashSet<ProfileName> _closing = [];
    private readonly HashSet<ProfileName> _closed = [];

    /// <summary>Call it about once a second with what is in front. True when it was closed since it was last there.</summary>
    public bool See(ProfileName? name, long window)
    {
        lock (_gate)
        {
            foreach (var gone in _closing.Where(c => c != name).ToList())
            {
                _closing.Remove(gone);
                _closed.Add(gone);
            }

            if (name is null)
            {
                return false;
            }

            var wasThere = _seen.TryGetValue(name, out var last);
            if (name.IsSite && wasThere && time.GetElapsedTime(last.At) >= OutOfSight)
            {
                _answeredIn.Remove(name);
            }

            var isNew = _closed.Remove(name) || (wasThere && !isOpen(last.Window) && !(_answeredIn.TryGetValue(name, out var answered) && isOpen(answered)));

            if (_seen.Count >= MostNames && !_seen.ContainsKey(name))
            {
                _seen.Remove(_seen.MinBy(s => s.Value.At).Key);
            }

            _seen[name] = (window, time.GetTimestamp());
            return isNew;
        }
    }

    /// <summary>"Close it" sends its tab away. If it is there again after something else was, that is another visit.</summary>
    public void Closed(ProfileName site)
    {
        lock (_gate)
        {
            _answeredIn.Remove(site);
            _closing.Add(site);
        }
    }

    /// <summary>Where it was seen last, if that window is still there.</summary>
    public long? WindowOf(ProfileName name)
    {
        lock (_gate)
        {
            return _seen.TryGetValue(name, out var last) && isOpen(last.Window) ? last.Window : null;
        }
    }

    public void Answer(ProfileName name)
    {
        lock (_gate)
        {
            if (_seen.TryGetValue(name, out var last))
            {
                _answeredIn[name] = last.Window;
            }
        }
    }

    public bool MayShow(ProfileName name)
    {
        lock (_gate)
        {
            if (_answeredIn.TryGetValue(name, out var window) && isOpen(window))
            {
                return false;
            }

            _answeredIn.Remove(name);
            return true;
        }
    }
}
