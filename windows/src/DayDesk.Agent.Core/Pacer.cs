namespace DayDesk.Agent.Core;

/// <summary>Runs the heartbeat: waits as long as it says, or until something new makes it go at once.</summary>
/// <param name="shortest">However often it is asked, there is at most one round in this time. For the check-in that is 2 seconds.</param>
public sealed class Pacer(TimeProvider time, TimeSpan? shortest = null)
{
    private readonly TimeSpan _shortest = shortest ?? TimeSpan.FromSeconds(2);
    private readonly SemaphoreSlim _asked = new(0, 1);

    /// <summary>Asks for a round now. One that comes too soon is put off, never dropped.</summary>
    public void Nudge()
    {
        try
        {
            _asked.Release();
        }
        catch (SemaphoreFullException)
        {
            // Asked already.
        }
    }

    public async Task RunAsync(Func<CancellationToken, Task<TimeSpan>> round, CancellationToken stop)
    {
        while (!stop.IsCancellationRequested)
        {
            // What was asked before this moment is covered by the round that starts now.
            _asked.Wait(0, CancellationToken.None);
            var started = time.GetTimestamp();
            var wait = await round(stop).ConfigureAwait(false);

            using var enough = CancellationTokenSource.CreateLinkedTokenSource(stop);
            var over = Task.Delay(wait, time, enough.Token);
            var asked = _asked.WaitAsync(enough.Token);
            await Task.WhenAny(over, asked).ConfigureAwait(false);
            if (asked.IsCompletedSuccessfully)
            {
                Nudge();
            }

            await enough.CancelAsync().ConfigureAwait(false);
            await Task.WhenAll(over, asked).ConfigureAwait(ConfigureAwaitOptions.SuppressThrowing);
            var tooSoon = _shortest - time.GetElapsedTime(started);
            if (tooSoon > TimeSpan.Zero)
            {
                await Task.Delay(tooSoon, time, stop).ConfigureAwait(ConfigureAwaitOptions.SuppressThrowing);
            }
        }
    }
}
