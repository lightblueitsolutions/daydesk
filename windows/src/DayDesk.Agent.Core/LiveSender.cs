namespace DayDesk.Agent.Core;

/// <summary>Tells the site what became of each live view, and brings fresh pictures to the file store. The video itself never comes by here.</summary>
/// <param name="key">The key of this PC, or null while it has none that works.</param>
public sealed class LiveSender(IServerConnection server, LiveDesk desk, TimeProvider time, Func<string?> key)
{
    private static readonly TimeSpan PicturesEvery = TimeSpan.FromSeconds(2.5);
    private static readonly TimeSpan TryAgain = TimeSpan.FromSeconds(2);
    private static readonly TimeSpan WhenNobodyWatches = TimeSpan.FromHours(1);

    /// <summary>A picture that takes longer is an old one.</summary>
    private static readonly TimeSpan OnePictureTakes = TimeSpan.FromSeconds(10);

    /// <summary>
    /// Says every answer that waits, and how long to wait before the next round unless something new makes it go
    /// at once. It has a rhythm of its own: on a slow line a picture takes long, and no answer waits for one.
    /// </summary>
    public async Task<TimeSpan> SayAsync(CancellationToken cancel)
    {
        if (key() is not { } deviceKey)
        {
            return WhenNobodyWatches;
        }

        foreach (var answer in desk.ToSay())
        {
            try
            {
                if (!(await server.LiveAnswerAsync(deviceKey, answer, cancel).ConfigureAwait(false)).GoOn)
                {
                    desk.Ended(answer.Id);
                }
            }
            catch (BatchRefusedException)
            {
                // The site will never take it, so it isn't said again.
            }
            catch (ServerUnreachableException)
            {
                return TryAgain;
            }
            catch (DeviceKeyRefusedException)
            {
                desk.EndAll();
                return WhenNobodyWatches;
            }

            desk.Said(answer);
        }

        return WhenNobodyWatches;
    }

    /// <summary>One round of pictures for each viewer of pictures.</summary>
    public async Task<TimeSpan> ShowAsync(CancellationToken cancel)
    {
        if (key() is not { } deviceKey)
        {
            return WhenNobodyWatches;
        }

        var began = time.GetTimestamp();
        try
        {
            await Task.WhenAll(desk.NextPictures().Select(r => ShowAsync(deviceKey, r, cancel))).ConfigureAwait(false);
            return desk.ShowsPictures ? Longest(PicturesEvery - time.GetElapsedTime(began), TimeSpan.Zero) : WhenNobodyWatches;
        }
        catch (DeviceKeyRefusedException)
        {
            desk.EndAll();
            return WhenNobodyWatches;
        }
    }

    private async Task ShowAsync(string deviceKey, PictureRound round, CancellationToken cancel)
    {
        try
        {
            var asking = new LivePicturesRequest(round.Id, round.Account, round.Arrived, [.. round.Next.Select(p => new LivePictureSize(p.Screen, p.Bytes.Length))]);
            var reply = await server.LivePicturesAsync(deviceKey, asking, cancel).ConfigureAwait(false);
            if (!reply.GoOn)
            {
                desk.Ended(round.Id);
                return;
            }

            await Task.WhenAll((reply.Places ?? []).Select(place => PutAsync(round, place, reply.Type ?? "image/webp", cancel))).ConfigureAwait(false);
        }
        catch (Exception problem) when (problem is ServerUnreachableException or BatchRefusedException)
        {
            // The next pictures are newer than these.
        }
    }

    private async Task PutAsync(PictureRound round, LivePlace place, string type, CancellationToken cancel)
    {
        if (round.Next.FirstOrDefault(p => p.Screen == place.Screen) is not { } picture || !desk.MaySend(round.Id, round.Blurred))
        {
            return;
        }

        using var patience = CancellationTokenSource.CreateLinkedTokenSource(cancel);
        patience.CancelAfter(OnePictureTakes);
        try
        {
            using var file = new MemoryStream(picture.Bytes, writable: false);
            if (await server.PutAsync(place.Picture, type, file, patience.Token).ConfigureAwait(false) == PutAnswer.Saved)
            {
                desk.Arrived(round.Id, picture);
            }
        }
        catch (OperationCanceledException) when (!cancel.IsCancellationRequested)
        {
            // Too slow. The next one is newer.
        }
    }

    private static TimeSpan Longest(TimeSpan one, TimeSpan other) => one > other ? one : other;
}
