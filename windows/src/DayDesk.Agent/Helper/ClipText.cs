using DayDesk.Agent.Core;
using SkiaSharp;

namespace DayDesk.Agent.Helper;

/// <summary>
/// Reads one picture of a clip in about 5 seconds, beside the filming. A slow PC reads fewer. Each line is kept
/// once. A blurred clip isn't read.
/// </summary>
internal sealed class ClipText(bool isBlurred)
{
    private static readonly TimeSpan Every = TimeSpan.FromSeconds(5);
    private static readonly TimeSpan LongestRead = TimeSpan.FromSeconds(10);
    private static readonly TimeSpan LongestEnd = TimeSpan.FromSeconds(3);

    private readonly Lock _gate = new();
    private readonly List<string> _lines = [];
    private TimeSpan _next;
    private Task _reading = Task.CompletedTask;
    private int _length;
    private bool _couldRead;

    public void See(SKBitmap picture, TimeSpan at)
    {
        if (isBlurred || at < _next || !_reading.IsCompleted || _length > Words.LongestText)
        {
            return;
        }

        _next = at + Every;
        var copy = picture.Copy();
        _reading = Task.Factory.StartNew(() => Read(copy), CancellationToken.None, TaskCreationOptions.LongRunning, TaskScheduler.Default);
    }

    /// <summary>Null when nothing could be read of it.</summary>
    /// <param name="atOnce">The person signs out, so there is no time to wait for the last words.</param>
    public string? Finish(bool atOnce)
    {
        _reading.Wait(atOnce ? TimeSpan.Zero : LongestEnd);
        lock (_gate)
        {
            return _couldRead ? Words.OfLines(_lines) : null;
        }
    }

    private void Read(SKBitmap picture)
    {
        using (picture)
        {
            Thread.CurrentThread.Priority = ThreadPriority.BelowNormal;
            var lines = WordReader.LinesOf(picture, LongestRead);
            lock (_gate)
            {
                _couldRead |= lines is not null;
                foreach (var line in lines?.Except(_lines) ?? [])
                {
                    _lines.Add(line);
                    _length += line.Length;
                }
            }
        }
    }
}
