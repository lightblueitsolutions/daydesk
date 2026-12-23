namespace DayDesk.Agent.Core;

/// <summary>
/// Sends pictures and clips: asks for links, puts the files straight into the file store, and says that they
/// are there (docs/device-messages.md). It has its own round, so a slow line never holds up the heartbeat.
/// </summary>
/// <param name="keyFor">The device key, when something of this account may be sent now.</param>
public sealed class MediaSender(IServerConnection server, MediaBox box, TimeProvider time, Func<string, string?> keyFor)
{
    private static readonly TimeSpan LookEvery = TimeSpan.FromMinutes(1);
    private static readonly TimeSpan FirstRetry = TimeSpan.FromSeconds(10);
    private static readonly TimeSpan LongestRetry = TimeSpan.FromMinutes(15);
    private static readonly TimeSpan BusyWait = TimeSpan.FromMinutes(10);

    private TimeSpan _nextRetry = FirstRetry;
    private long _failedAt;
    private TimeSpan _wait;

    /// <summary>What the site would never accept, for the program's own log.</summary>
    public int Refused { get; private set; }

    /// <summary>Sends what waits, and says how long to wait before the next round.</summary>
    public async Task<TimeSpan> RunOnceAsync(CancellationToken cancel)
    {
        // A new picture is no reason to ask a busy site again.
        if (_wait - time.GetElapsedTime(_failedAt) is { Ticks: > 0 } left)
        {
            return left;
        }

        _wait = TimeSpan.Zero;
        try
        {
            // The list is read anew after each one: something may have been asked for meanwhile.
            var skipped = new HashSet<Guid>();
            while (box.Waiting().FirstOrDefault(i => !skipped.Contains(i.Id) && keyFor(i.Account) is not null) is { } item)
            {
                cancel.ThrowIfCancellationRequested();
                if (keyFor(item.Account) is { } key && !await SendAsync(key, item, cancel).ConfigureAwait(false))
                {
                    skipped.Add(item.Id);
                }
            }

            _nextRetry = FirstRetry;
            return LookEvery;
        }
        catch (ServerBusyException)
        {
            return Later(BusyWait);
        }
        catch (ServerUnreachableException)
        {
            var wait = _nextRetry;
            _nextRetry = wait * 2 < LongestRetry ? wait * 2 : LongestRetry;
            return Later(wait);
        }
        catch (DeviceKeyRefusedException)
        {
            // The heartbeat finds that out too, and deals with it.
            return LookEvery;
        }

        TimeSpan Later(TimeSpan wait)
        {
            _failedAt = time.GetTimestamp();
            return _wait = wait;
        }
    }

    /// <summary>False when it has to wait for the next round.</summary>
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
                var link = item.Kind == MediaKind.Clip
                    ? await server.ClipLinkAsync(key, new ClipLinkRequest(item.Id, item.At, item.Account, item.Seconds, item.Screen, item.Bytes), cancel).ConfigureAwait(false)
                    : await server.UploadLinkAsync(
                        key,
                        new UploadLinkRequest(item.Id, MediaKind.Screenshot, item.At, item.Account, item.Screen, item.Bytes, item.SmallBytes, item.Blurred, item.Reason),
                        cancel).ConfigureAwait(false);
                if (link.Done || (await PutAllAsync(item, link, cancel).ConfigureAwait(false)
                    && (await server.MediaDoneAsync(key, new MediaDoneRequest(item.Id), cancel).ConfigureAwait(false)).Saved))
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

    private async Task<bool> PutAllAsync(MediaItem item, LinkReply link, CancellationToken cancel) =>
        await PutAsync(item, link, link.Clip ?? link.Picture, small: false, cancel).ConfigureAwait(false)
        && (item.Kind == MediaKind.Clip || await PutAsync(item, link, link.Small, small: true, cancel).ConfigureAwait(false));

    private async Task<bool> PutAsync(MediaItem item, LinkReply link, string? place, bool small, CancellationToken cancel)
    {
        if (place is null || link.Type is null || box.Open(item, small) is not { } file)
        {
            return false;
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
            return LengthOf(false) == item.Bytes && (item.Kind == MediaKind.Clip || LengthOf(true) == item.SmallBytes);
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
