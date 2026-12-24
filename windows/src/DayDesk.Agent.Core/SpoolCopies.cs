using System.Buffers.Binary;
using System.Runtime.InteropServices;

namespace DayDesk.Agent.Core;

/// <summary>A helper asks for what Windows kept of a job of its person. Before is how long ago the job came, and Bytes its size.</summary>
public sealed record SpoolWish(Guid Job, string? Document, long Bytes, TimeSpan Before);

/// <summary>
/// Something that the service tells a helper: what to do from now on, or the answer to a wish.
/// </summary>
public sealed record ServiceNews(HelperOrders? Orders = null, SpoolAnswer? Spool = null);

/// <summary>
/// The answer. Place is where the helper finds it in its own list of open things, or 0 when there is nothing.
/// </summary>
public sealed record SpoolAnswer(Guid Job, long Place = 0, int Length = 0);

/// <summary>
/// Copies of what Windows keeps of print jobs, made by looking at its files again and again while something is
/// printed. A job itself is never opened: reading from one that is being printed can spoil what comes out of the
/// printer. Decides which copy belongs to which job, and says nothing when that isn't certain.
/// </summary>
public sealed class SpoolCopies(TimeProvider time)
{
    /// <summary>A file of this size is read at each look, because it can change without growing.</summary>
    private const int Small = 1 << 18;
    private const int OftenSame = 100;
    private const int SeldomSame = 25;
    private const long MostInAll = 160_000_000;
    private const int HeadLength = 64;

    /// <summary>Windows makes room in such pieces, and cuts the file to its length at the end.</summary>
    private const int AheadOfTime = 1 << 16;
    private static readonly TimeSpan KeptFor = TimeSpan.FromMinutes(2);

    /// <summary>A helper hears of a job a little after its file was made.</summary>
    private static readonly TimeSpan Late = TimeSpan.FromSeconds(3);

    private readonly List<Copy> _copies = [];

    /// <summary>Files in which nothing stands yet, and those of them that were so when what was there became old.</summary>
    private readonly HashSet<string> _empty = [];
    private readonly HashSet<string> _emptyBefore = [];

    /// <summary>Whether to read this file now, by its length.</summary>
    /// <param name="isLast">Someone waits for it: what is there now is wanted, also when it could grow.</param>
    public bool Wants(string path, long length, bool isLast = false)
    {
        if (length <= 0)
        {
            _empty.Add(path);
            Close(path);
            return false;
        }

        if (Open(path) is not { } copy)
        {
            return true;
        }

        var isSettled = copy.LastLength == length;
        var isShorter = length < copy.LastLength;
        copy.LastLength = length;
        if (copy.IsDropped)
        {
            // There was no room for it. A shorter one is the next job.
            return isShorter;
        }

        if (isLast && length != copy.Bytes.Length)
        {
            return true;
        }

        if (length <= Small)
        {
            // One that waits for its printer for hours isn't read hundreds of times a second.
            return copy.TimesSame < OftenSame || !isSettled || copy.TimesSame++ % SeldomSame == 0;
        }

        return length < copy.Bytes.Length || length >= copy.Bytes.Length * 1.25 || (isSettled && length != copy.Bytes.Length);
    }

    public void Take(string path, byte[] bytes)
    {
        if (bytes.Length == 0)
        {
            _empty.Add(path);
            Close(path);
            return;
        }

        if (!bytes.AsSpan().ContainsAnyExcept((byte)0))
        {
            // Windows made room for a job and has written nothing yet.
            _empty.Add(path);
            return;
        }

        _empty.Remove(path);

        if (Open(path) is { } copy)
        {
            if (copy.Bytes.AsSpan().SequenceEqual(bytes))
            {
                copy.TimesSame++;
                return;
            }

            // One that was given was whole, but Windows may still cut its file to its length. What else comes in it is another job.
            if (!copy.IsDropped && (!copy.IsGiven || bytes.Length < copy.Bytes.Length) && IsSame(copy.Bytes, bytes))
            {
                (copy.Bytes, copy.TimesSame) = (bytes, 0);
                Forget();
                return;
            }

            copy.IsOver = true;
        }

        _copies.Add(new Copy(path, bytes, time.GetTimestamp()) { LastLength = bytes.Length, IsOld = _emptyBefore.Remove(path) });
        Forget();
    }

    /// <summary>What is there now is from before: from Private time, or from someone else.</summary>
    public void MarkOld()
    {
        foreach (var copy in _copies)
        {
            copy.IsOld = true;
        }

        _emptyBefore.UnionWith(_empty);
    }

    /// <summary>Files that aren't there any more. Their copies stay for the jobs that ask later.</summary>
    public void OnlyThere(IReadOnlyCollection<string> paths)
    {
        foreach (var copy in _copies.Where(c => !c.IsOver && !paths.Contains(c.Path)))
        {
            copy.IsOver = true;
        }

        _empty.IntersectWith(paths);
        _emptyBefore.IntersectWith(paths);
        Forget();
    }

    public void Clear()
    {
        _copies.Clear();
        _empty.Clear();
        _emptyBefore.Clear();
    }

    /// <summary>The copy of that job. Null when there is none, or when it could be another job's.</summary>
    /// <param name="isOnlyOne">Whether Windows lists no other job that could be meant by this name. Then a wrong size is no hindrance.</param>
    public byte[]? Find(SpoolWish wish, bool isOnlyOne = false)
    {
        Forget();
        var open = _copies.Where(c => !c.IsOld && !c.IsGiven && !c.IsDropped && !HasOnlyBegun(c.Bytes) && time.GetElapsedTime(c.Since) <= wish.Before + Late).ToList();
        var possible = open.Where(c => (wish.Bytes > 0 && c.Bytes.Length == wish.Bytes) || IsOfSize(c.Bytes, wish.Bytes) || (DocumentOf(c.Bytes) is not null && c.Bytes.Length % AheadOfTime == 0 && wish.Bytes > 0 && wish.Bytes < c.Bytes.Length)).ToList();

        // Two with the same name and size: the older one belongs to the job that is asked for first. Without a name
        // nobody can say which it is.
        var unnamed = possible.Where(c => DocumentOf(c.Bytes) is null).ToList();
        var named = possible.Where(c => wish.Document is not null && DocumentOf(c.Bytes) == wish.Document).ToList();
        var found = named.Find(c => c.Bytes.Length == wish.Bytes) ?? named.FirstOrDefault() ?? (unnamed.Count == 1 ? unnamed[0] : null)
            ?? (isOnlyOne ? OnlyOneOfName(open, wish) : null);
        if (found is null)
        {
            return null;
        }

        found.IsGiven = true;
        return wish.Bytes > 0 && wish.Bytes < found.Bytes.Length ? found.Bytes[..(int)wish.Bytes] : found.Bytes;
    }

    /// <summary>
    /// While a job comes in, Windows says none of its size, or up to the room that it made for it. A job that is printed at
    /// once may never get the right number. Its file was cut to its length then.
    /// </summary>
    private static Copy? OnlyOneOfName(List<Copy> open, SpoolWish wish)
    {
        var named = open.Where(c => wish.Document is not null && DocumentOf(c.Bytes) == wish.Document).ToList();
        if (named is not [var one] || one.Bytes.Length % AheadOfTime == 0 || !HasPage(one.Bytes))
        {
            return null;
        }

        var room = ((one.Bytes.Length / AheadOfTime) + 1L) * AheadOfTime;
        return wish.Bytes == 0 || (wish.Bytes > one.Bytes.Length && wish.Bytes <= room) ? one : null;
    }

    /// <summary>What there is, for the program's own tests.</summary>
    public IEnumerable<string> Describe() =>
        _copies.Select(c => $"{Path.GetFileName(c.Path)} {c.Bytes.Length} {DocumentOf(c.Bytes)}{(c.IsOld ? " old" : "")}{(c.IsGiven ? " given" : "")}{(c.IsOver ? " over" : "")}");

    /// <summary>A file of Windows pictures begins with the name of what is printed. An XPS document doesn't.</summary>
    internal static string? DocumentOf(ReadOnlySpan<byte> file)
    {
        const int head = 16;
        if (file.Length < head || BinaryPrimitives.ReadUInt32LittleEndian(file) != 0x0001_0000)
        {
            return null;
        }

        var (size, at) = (BinaryPrimitives.ReadUInt32LittleEndian(file[4..]), BinaryPrimitives.ReadUInt32LittleEndian(file[8..]));
        if (at < head || at >= size || size > file.Length)
        {
            return null;
        }

        var text = MemoryMarshal.Cast<byte, char>(file[(int)at..(int)size]);
        var end = text.IndexOf('\0');
        return end > 0 ? new string(text[..end]) : null;
    }

    /// <summary>Windows writes the names before the pages, so a file with a name can be one that has only begun.</summary>
    private static bool HasOnlyBegun(ReadOnlySpan<byte> file) => file.Length % AheadOfTime == 0 && DocumentOf(file) is not null && !HasPage(file);

    private static bool HasPage(ReadOnlySpan<byte> file) => SpoolFile.Of(file).Pages.Count > 0;

    /// <summary>Windows makes a file longer ahead of time, with zeros. The very end of a file may be zeros of its own.</summary>
    private static bool IsOfSize(ReadOnlySpan<byte> file, long size)
    {
        const int ownZeros = 64;
        var end = file.LastIndexOfAnyExcept((byte)0) + 1;
        return size > 0 && end <= size && size <= file.Length && size - end <= ownZeros;
    }

    /// <summary>The same job, further on. A file is made longer ahead of time, and cut to its length at the end.</summary>
    private static bool IsSame(ReadOnlySpan<byte> before, ReadOnlySpan<byte> now)
    {
        // What follows the names in a file of pictures can still be filled in.
        var head = Math.Min(DocumentOf(now) is null ? HeadLength : BinaryPrimitives.ReadInt32LittleEndian(now[4..]), Math.Min(before.Length, now.Length));
        if (!before[..head].SequenceEqual(now[..head]))
        {
            return false;
        }

        if (now.Length >= before.Length)
        {
            return true;
        }

        // Cut to its length. Until then there can be anything in the room that Windows made, also where the job goes on.
        // A file without a name has zeros there.
        return DocumentOf(before) is not null ? before.Length % AheadOfTime == 0
            : before[..now.Length].SequenceEqual(now) && !before[now.Length..].ContainsAnyExcept((byte)0);
    }

    private Copy? Open(string path) => _copies.Find(c => !c.IsOver && c.Path == path);

    private void Close(string path)
    {
        if (Open(path) is { } copy)
        {
            copy.IsOver = true;
        }
    }

    private void Forget()
    {
        _copies.RemoveAll(c => c.IsOver && (c.IsOld || c.IsGiven || c.IsDropped || time.GetElapsedTime(c.Since) > KeptFor));

        // One that is still there keeps its place in the list: it would be taken for a new one otherwise.
        for (var inAll = _copies.Sum(c => (long)c.Bytes.Length); inAll > MostInAll && _copies.Find(c => !c.IsDropped) is { } oldest;)
        {
            inAll -= oldest.Bytes.Length;
            (oldest.Bytes, oldest.IsDropped) = ([], true);
        }
    }

    private sealed class Copy(string path, byte[] bytes, long since)
    {
        public string Path => path;

        public long Since => since;

        public byte[] Bytes { get; set; } = bytes;

        public long LastLength { get; set; }

        public int TimesSame { get; set; }

        public bool IsOld { get; set; }

        public bool IsOver { get; set; }

        public bool IsGiven { get; set; }

        /// <summary>Its bytes were let go, because there were too many in all.</summary>
        public bool IsDropped { get; set; }
    }
}
