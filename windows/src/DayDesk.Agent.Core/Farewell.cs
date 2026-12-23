namespace DayDesk.Agent.Core;

/// <summary>
/// What happens once a removal is approved, in this order: stop recording, send what is still kept, say goodbye to
/// the site, remove the program. An approval survives a restart, so a removal that was cut off begins again.
/// </summary>
/// <param name="stopRecording">Also closes the minute that is going on now, so that it can be sent.</param>
/// <param name="sendNow">Without the wait that a failure before has left behind.</param>
/// <param name="remove">Starts the removal, which ends this program.</param>
public sealed class Farewell(
    IServerConnection server, AgentLoop loop, TimeProvider time, Func<string?> key,
    Action stopRecording, Func<bool> isAllSent, Action sendNow, Action remove)
{
    private static readonly TimeSpan LookEvery = TimeSpan.FromSeconds(1);
    private static readonly TimeSpan TryEvery = TimeSpan.FromSeconds(5);

    /// <summary>For what is kept, and again for the goodbye. An approved removal doesn't wait for the internet for ever.</summary>
    private static readonly TimeSpan LongestTry = TimeSpan.FromMinutes(10);

    public async Task RunAsync(CancellationToken stop)
    {
        Guid removal;
        while (true)
        {
            if (loop.Removal is { } id)
            {
                removal = id;
                break;
            }

            await Wait(LookEvery, stop).ConfigureAwait(false);
        }

        // What is being recorded now takes a moment to be closed.
        stopRecording();
        await Wait(LookEvery * 3, stop).ConfigureAwait(false);
        var began = time.GetTimestamp();
        while (!isAllSent() && !loop.IsCancelled && time.GetElapsedTime(began) < LongestTry)
        {
            sendNow();
            await Wait(TryEvery, stop).ConfigureAwait(false);
        }

        await SayGoodbyeAsync(removal, stop).ConfigureAwait(false);
        remove();
    }

    private async Task SayGoodbyeAsync(Guid removal, CancellationToken stop)
    {
        var began = time.GetTimestamp();
        while (key() is { } deviceKey && time.GetElapsedTime(began) < LongestTry)
        {
            try
            {
                if ((await server.UninstallDoneAsync(deviceKey, new UninstallDone(removal), stop).ConfigureAwait(false)).Done)
                {
                    return;
                }
            }
            catch (ServerUnreachableException)
            {
                // Again in a moment.
            }
            catch (DeviceKeyRefusedException)
            {
                // The site has heard it already.
                return;
            }

            await Wait(TryEvery, stop).ConfigureAwait(false);
        }
    }

    private Task Wait(TimeSpan howLong, CancellationToken stop) => Task.Delay(howLong, time, stop);
}
