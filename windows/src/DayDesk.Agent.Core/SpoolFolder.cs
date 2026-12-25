using Microsoft.Win32.SafeHandles;

namespace DayDesk.Agent.Core;

/// <summary>
/// Looks at the files in which Windows keeps print jobs. A receipt is cut to its length and gone a few milliseconds later,
/// too soon for a busy PC to look once more. So a file that isn't cut yet is kept open: what is open can still be read after
/// it was deleted. Whoever writes, cuts or deletes it isn't in the way, and neither is this. For one caller at a time.
/// </summary>
/// <param name="isSameFile">Whether two that were opened are one file. Its name and time don't say it: Windows gives a new file
/// the time of one that had its name just before.</param>
public sealed class SpoolFolder(string folder, SpoolCopies copies, Func<SafeFileHandle, SafeFileHandle, bool> isSameFile) : IDisposable
{
    /// <summary>A longer one is told without its pages: this PC may have 4 GB of memory in all.</summary>
    private const int LongestFile = 150_000_000;
    private const int MostOpen = 50;

    private readonly Dictionary<string, Kept> _open = [];

    private string? _there;

    public string Path => folder;

    /// <param name="isLast">Someone waits for a file: what is there now is wanted, also when it could grow.</param>
    public void Look(bool isLast = false)
    {
        var paths = Directory.GetFiles(folder, "*.SPL");
        foreach (var gone in _open.Keys.Except(paths).ToList())
        {
            Finish(gone);
        }

        copies.OnlyThere(paths);
        var there = string.Join(",", paths.Select(System.IO.Path.GetFileName));
        if (there != _there)
        {
            SpoolCopies.Say($"there [{there}] last={isLast}");
            _there = there;
        }

        foreach (var path in paths)
        {
            try
            {
                var file = File.OpenHandle(path, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete);
                var isKept = false;
                try
                {
                    var madeAt = File.GetCreationTimeUtc(file);
                    if (_open.TryGetValue(path, out var before) && !isSameFile(before.File, file))
                    {
                        // Another file by now, of the same name.
                        Finish(path);
                        copies.Take(path, []);
                    }

                    var length = Read(path, file, madeAt, isLast);
                    if (!SpoolCopies.IsCut(length))
                    {
                        isKept = _open.Count < MostOpen && _open.TryAdd(path, new Kept(file, madeAt));
                    }
                    else if (_open.Remove(path, out var kept))
                    {
                        kept.File.Dispose();
                    }
                }
                finally
                {
                    if (!isKept)
                    {
                        file.Dispose();
                    }
                }
            }
            catch (Exception problem) when (problem is IOException or UnauthorizedAccessException)
            {
                // It went away just now, or nobody may read it.
                SpoolCopies.Say($"cannot read {System.IO.Path.GetFileName(path)} {problem.GetType().Name} {problem.HResult:X8}");
                Finish(path);
                copies.CantRead(path);
            }
        }
    }

    /// <summary>Lets go of all files, as soon as nothing is printed any more.</summary>
    public void Dispose()
    {
        foreach (var kept in _open.Values)
        {
            kept.File.Dispose();
        }

        _open.Clear();
    }

    /// <summary>Reads what became of a file that is gone.</summary>
    private void Finish(string path)
    {
        if (_open.Remove(path, out var kept))
        {
            using var file = kept.File;
            try
            {
                Read(path, file, kept.MadeAt, isLast: true);
            }
            catch (Exception problem) when (problem is IOException or UnauthorizedAccessException)
            {
                // Then there is only what was seen before.
            }
        }
    }

    private long Read(string path, SafeFileHandle file, DateTime madeAt, bool isLast)
    {
        var length = RandomAccess.GetLength(file);
        if (length <= LongestFile && copies.Wants(path, length, isLast))
        {
            var bytes = new byte[length];
            var got = 0;
            for (var more = 1; more > 0 && got < bytes.Length; got += more)
            {
                more = RandomAccess.Read(file, bytes.AsSpan(got), got);
            }

            copies.Take(path, got == bytes.Length ? bytes : bytes[..got], madeAt);
        }

        return length;
    }

    private sealed record Kept(SafeFileHandle File, DateTime MadeAt);
}
