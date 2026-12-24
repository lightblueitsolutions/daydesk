using System.Collections.Concurrent;
using System.ComponentModel;
using DayDesk.Agent.Core;

namespace DayDesk.Agent.Helper;

/// <summary>Asks the service for copies of print jobs. Only it may read what Windows keeps of them.</summary>
internal sealed class SpoolAnswers(Func<HelperReport, Task> tell)
{
    private readonly ConcurrentDictionary<Guid, TaskCompletionSource<byte[]?>> _asked = [];

    public Task<byte[]?> AskAsync(SpoolWish wish)
    {
        var answer = _asked[wish.Job] = new TaskCompletionSource<byte[]?>(TaskCreationOptions.RunContinuationsAsynchronously);
        _ = tell(new HelperReport(Spool: wish));
        return answer.Task;
    }

    public void Take(SpoolAnswer answer)
    {
        byte[]? file = null;
        try
        {
            file = answer.Place != 0 ? SharedBytes.Take(answer.Place, answer.Length) : null;
        }
        catch (Exception problem) when (problem is Win32Exception or OutOfMemoryException)
        {
            // The job is told without its pages.
        }

        if (_asked.TryRemove(answer.Job, out var asked))
        {
            asked.SetResult(file);
        }
    }
}
