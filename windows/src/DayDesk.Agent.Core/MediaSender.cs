namespace DayDesk.Agent.Core;

/// <summary>
/// Sends pictures and clips: asks for links, puts the files straight into the file store, and says that they
/// are there (docs/device-messages.md). It has its own round, so a slow line never holds up the heartbeat.
/// </summary>
/// <param name="keyFor">The device key, when something of this account may be sent now.</param>
/// <param name="stillWaits">Whether this part of the outbox isn't on the site yet.</param>
public sealed class MediaSender(IServerConnection server, MediaBox box, TimeProvider time, Func<string, string?> keyFor, Func<string, bool>? stillWaits = null)
{
    private static readonly TimeSpan LookEvery = TimeSpan.FromMinutes(1);
    private static readonly TimeSpan FirstRetry = TimeSpan.FromSeconds(10);
    private static readonly TimeSpan LongestRetry = TimeSpan.FromMinutes(15);
    private static readonly TimeSpan BusyWait = TimeSpan.FromMinutes(10);

    /// <summary>So many in a row are the store's fault, not that of one file.</summary>
    private const int MostFailures = 3;
    private static readonly TimeSpan LongestAside = TimeSpan.FromHours(1);

    private readonly Dictionary<Guid, (TimeSpan For, long Since)> _aside = [];
    private TimeSpan _nextRetry = FirstRetry;
    private long _failedAt;
    private TimeSpan _wait;
    private bool _isBusy;

    // Said by another part of the program while a round may be going on.
    private volatile bool _isHurried;

    /// <summary>What the site would never accept, for the program's own log.</summary>
    public int Refused { get; private set; }

    /// <summary>Forgets what went wrong before and tries at the next round. A busy site is still left alone.</summary>
    public void Hurry() => _isHurried = true;

    /// <summary>Sends what waits, and says how long to wait before the next round.</summary>
    public async Task<TimeSpan> RunOnceAsync(CancellationToken cancel)
    {
        if (_isHurried)
        {
            _isHurried = false;
            _aside.Clear();
            _wait = _isBusy ? _wait : TimeSpan.Zero;
        }

        // A new picture is no reason to ask a busy site again.
        if (_wait - time.GetElapsedTime(_failedAt) is { Ticks: > 0 } left)
        {
            return left;
        }

        _wait = TimeSpan.Zero;
        try
        {
            // The list is read anew after each one: something may have been asked for meanwhile.
            var failures = 0;
            foreach (var gone in _aside.Keys.Where(id => !box.Has(id)).ToList())
            {
                _aside.Remove(gone);
            }

            while (box.Waiting().FirstOrDefault(i => !IsAside(i.Id) && MayGo(i)) is { } item)
            {
                cancel.ThrowIfCancellationRequested();
                if (keyFor(item.Account) is not { } key)
                {
                    continue;
                }

                if (await SendAsync(key, item, cancel).ConfigureAwait(false))
                {
                    failures = 0;
                    continue;
                }

                // The others don't wait for one that doesn't get through.
                PutAside(item.Id);
                if (++failures == MostFailures)
                {
                    return Later(NextRetry());
                }
            }

            _nextRetry = FirstRetry;
            return LookEvery;
        }
        catch (ServerBusyException)
        {
            var wait = Later(BusyWait);
            _isBusy = true;
            return wait;
        }
        catch (ServerUnreachableException)
        {
            return Later(NextRetry());
        }
        catch (DeviceKeyRefusedException)
        {
            // The heartbeat finds that out too, and deals with it.
            return LookEvery;
        }

        TimeSpan Later(TimeSpan wait)
        {
            _isBusy = false;
            _failedAt = time.GetTimestamp();
            return _wait = wait;
        }
    }

    /// <summary>The image of a page goes after its print job, and what a rule asked for after the news of it: the site takes none that it doesn't know.</summary>
    private bool MayGo(MediaItem item) => keyFor(item.Account) is not null && !(item.After is { } part && stillWaits?.Invoke(part) == true);

    private TimeSpan NextRetry()
    {
        var wait = _nextRetry;
        _nextRetry = wait * 2 < LongestRetry ? wait * 2 : LongestRetry;
        return wait;
    }

    private bool IsAside(Guid id) => _aside.TryGetValue(id, out var aside) && time.GetElapsedTime(aside.Since) < aside.For;

    private void PutAside(Guid id)
    {
        var wait = _aside.TryGetValue(id, out var before) ? before.For * 2 : LookEvery;
        _aside[id] = (wait < LongestAside ? wait : LongestAside, time.GetTimestamp());
    }

    /// <summary>False when it has to wait.</summary>
    private async Task<bool> SendAsync(string key, MediaItem item, CancellationToken cancel)
    {
        const int tries = 2;
        try
        {
            if (!IsWhole(item))
            {
                box.Remove(item.Id);
                return true;
            }

            for (var i = 0; i < tries; i++)
            {
                var link = await (item.Kind switch
                {
                    MediaKind.Clip => server.ClipLinkAsync(key, new ClipLinkRequest(item.Id, item.At, item.Account, item.Seconds, item.Screen, item.Bytes, item.Fire), cancel),
                    MediaKind.Page => server.PageLinkAsync(key, new PageLinkRequest(item.Id, item.Print ?? default, item.Page, item.Bytes), cancel),
                    _ => server.UploadLinkAsync(
                        key,
                        new UploadLinkRequest(item.Id, MediaKind.Screenshot, item.At, item.Account, item.Screen, item.Bytes, item.SmallBytes, item.Blurred, item.Reason, item.Fire),
                        cancel),
                }).ConfigureAwait(false);
                var put = link.Done ? PutAnswer.Saved : await PutAllAsync(item, link, cancel).ConfigureAwait(false);
                if (put == PutAnswer.Failed)
                {
                    return false;
                }

                if (link.Done || (put == PutAnswer.Saved
                    && (await server.MediaDoneAsync(key, new MediaDoneRequest(item.Id, box.TextOf(item)), cancel).ConfigureAwait(false)).Saved))
                {
                    box.Remove(item.Id);
                    return true;
                }
            }

            return false;
        }
        catch (BatchRefusedException)
        {
            Refused++;
            box.Remove(item.Id);
            return true;
        }
        catch (Exception problem) when (problem is IOException or UnauthorizedAccessException)
        {
            // Windows doesn't let it be opened now. The others don't wait for it.
            return false;
        }
    }

    private async Task<PutAnswer> PutAllAsync(MediaItem item, LinkReply link, CancellationToken cancel)
    {
        var whole = await PutAsync(item, link, link.Clip ?? link.Picture, small: false, cancel).ConfigureAwait(false);
        return whole != PutAnswer.Saved || item.Kind != MediaKind.Screenshot
            ? whole
            : await PutAsync(item, link, link.Small, small: true, cancel).ConfigureAwait(false);
    }

    private async Task<PutAnswer> PutAsync(MediaItem item, LinkReply link, string? place, bool small, CancellationToken cancel)
    {
        if (place is null || link.Type is null || box.Open(item, small) is not { } file)
        {
            return PutAnswer.Failed;
        }

        await using (file.ConfigureAwait(false))
        {
            return await server.PutAsync(place, link.Type, file, cancel).ConfigureAwait(false);
        }
    }

    /// <summary>Read once before it is sent: a damaged file would fail again and again halfway.</summary>
    private bool IsWhole(MediaItem item)
    {
        try
        {
            return LengthOf(false) == item.Bytes && (item.Kind != MediaKind.Screenshot || LengthOf(true) == item.SmallBytes);
        }
        catch (InvalidDataException)
        {
            return false;
        }

        long LengthOf(bool small)
        {
            using var file = box.Open(item, small);
            var buffer = new byte[1 << 16];
            var length = 0L;
            for (int read; file is not null && (read = file.Read(buffer)) > 0;)
            {
                length += read;
            }

            return length;
        }
    }
}
