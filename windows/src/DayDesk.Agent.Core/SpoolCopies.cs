using System.Buffers.Binary;
using System.Runtime.InteropServices;

namespace DayDesk.Agent.Core;

/// <summary>
/// A helper asks for what Windows kept of a job of its person. Before is how long ago the job came, and Bytes its size.
/// Printer and Number are Windows' own names for the job.
/// </summary>
public sealed record SpoolWish(Guid Job, string? Document, long Bytes, TimeSpan Before, string? Printer = null, int Number = 0);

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

    /// <summary>When each file was made. A file that Windows uses again keeps that time, so it counts for its first job only.</summary>
    private readonly Dictionary<string, DateTime> _made = [];

    /// <summary>Files in which nothing stands yet, and those of them that were so when what was there became old.</summary>
    private readonly HashSet<string> _empty = [];
    private readonly HashSet<string> _emptyBefore = [];
    private readonly HashSet<string> _unread = [];

    /// <summary>When the files that are there were made, and when it was last asked whether to read one.</summary>
    private readonly Dictionary<string, DateTime> _madeAt = [];
    private DateTime _askedAt;

    /// <summary>Files that Windows keeps empty for the next jobs. They were made long before those.</summary>
    private readonly HashSet<string> _kept = [];

    /// <summary>Whether Windows has cut a file to its length, so that all of it is there.</summary>
    public static bool IsCut(long length) => length % AheadOfTime != 0;

    /// <summary>Whether to read this file now, by its length.</summary>
    /// <param name="isLast">Someone waits for it: what is there now is wanted, also when it could grow.</param>
    /// <param name="madeAt">When Windows made the file.</param>
    public bool Wants(string path, long length, bool isLast = false, DateTime? madeAt = null)
    {
        _unread.Remove(path);
        _askedAt = time.GetUtcNow().UtcDateTime;
        if (madeAt is not null)
        {
            _madeAt[path] = madeAt.Value;
        }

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

    /// <param name="madeAt">When Windows made the file.</param>
    public void Take(string path, byte[] bytes, DateTime? madeAt = null)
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
        var isOld = _emptyBefore.Remove(path);
        if (Open(path) is { } copy)
        {
            if (copy.Bytes.AsSpan().SequenceEqual(bytes))
            {
                copy.TimesSame++;
                return;
            }

            // One that was given was whole, but Windows may still cut its file to its length. What else comes in it is another
            // job, and so is all that comes after the cut.
            if (!copy.IsDropped && (!copy.IsGiven || bytes.Length < copy.Bytes.Length) && !IsCutAndWhole(copy.Bytes) && IsSame(copy.Bytes, bytes))
            {
                (copy.Bytes, copy.TimesSame) = (bytes, 0);
                (copy.ChangedAt, copy.Changed) = (time.GetUtcNow().UtcDateTime, time.GetTimestamp());
                Forget();
                return;
            }

            // Until the file was empty or gone, this can still be the job from before.
            copy.IsOver = true;
            isOld |= copy.IsOld;
        }

        var now = time.GetUtcNow().UtcDateTime;
        var isAgain = _kept.Remove(path) || madeAt is null || (_made.TryGetValue(path, out var before) && before == madeAt);
        _made[path] = madeAt ?? default;
        _copies.Add(new Copy(path, bytes, time.GetTimestamp()) { LastLength = bytes.Length, IsOld = isOld, Changed = time.GetTimestamp(), SeenAt = _askedAt, ChangedAt = now, IsAgain = isAgain, BeganAt = isAgain ? now : madeAt!.Value });
        Forget();
    }

    /// <summary>There is a file, and what is in it isn't known. If that is so when what is there becomes old, it is old too.</summary>
    public void CantRead(string path)
    {
        _empty.Add(path);
        _unread.Add(path);
    }

    /// <summary>
    /// No job of before is left in Windows. It keeps some empty files for the next jobs, so what comes in those now is new.
    /// One that was made just now can be of a job that Windows will tell of only when it has its next turn.
    /// </summary>
    /// <returns>Whether there is no doubt about any file now. One that couldn't be read is asked about again.</returns>
    public bool NoJobIsLeft()
    {
        var recently = time.GetUtcNow().UtcDateTime - JobTime.LostTurnAtMost;
        var doubtful = _emptyBefore.Where(p => _unread.Contains(p) || (_madeAt.TryGetValue(p, out var at) && at > recently)).ToHashSet();
        _kept.UnionWith(_emptyBefore.Except(doubtful));
        _emptyBefore.IntersectWith(doubtful);
        return _emptyBefore.Count == 0;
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
        _unread.IntersectWith(paths);
        _kept.IntersectWith(paths);
        foreach (var gone in _madeAt.Keys.Except(paths).ToList())
        {
            _madeAt.Remove(gone);
        }

        Forget();
    }

    public void Clear()
    {
        _copies.Clear();
        _empty.Clear();
        _emptyBefore.Clear();
        _unread.Clear();
        _kept.Clear();
        _made.Clear();
        _madeAt.Clear();
    }

    /// <summary>The copy of that job. Null when there is none, or when it could be another job's.</summary>
    /// <param name="when">When the job came, if Windows says it and its clock is this PC's.</param>
    /// <param name="until">What was copied later isn't looked at: its job may not be known yet.</param>
    public byte[]? Find(SpoolWish wish, JobTime? when = null, long until = long.MaxValue)
    {
        Forget();
        var ofThatName = _copies.Where(c => wish.Document is not null && DocumentOf(c.Bytes) == wish.Document && c.Changed <= until && when?.Has(c.BeganAt, c.IsAgain, c.ChangedAt) != false).ToList();
        if (when is not null)
        {
            if (ofThatName.Count > 1)
            {
                return null;
            }

            // The parts of a file that Windows has cut to its length say themselves whether it is all there.
            if (ofThatName is [{ IsOld: false, IsGiven: false, IsDropped: false } copy] && IsCutAndWhole(copy.Bytes))
            {
                copy.IsGiven = true;
                return copy.Bytes;
            }
        }

        var possible = _copies.Where(c => !c.IsOld && !c.IsGiven && !c.IsDropped && c.Changed <= until && !MayHaveOnlyBegun(c.Bytes, wish.Bytes) && time.GetElapsedTime(c.Since) <= wish.Before + Late).ToList();
        possible = possible.Where(c => (wish.Bytes > 0 && c.Bytes.Length == wish.Bytes) || IsOfSize(c.Bytes, wish.Bytes)).ToList();

        // Two with the same name and size: the older one belongs to the job that is asked for first. Without a name
        // nobody can say which it is.
        var unnamed = possible.Where(c => DocumentOf(c.Bytes) is null && when?.IsBefore(c.BeganAt) != true).ToList();
        var named = possible.Where(ofThatName.Contains).ToList();
        var found = named.Find(c => c.Bytes.Length == wish.Bytes) ?? named.FirstOrDefault() ?? (unnamed.Count == 1 ? unnamed[0] : null);
        if (found is null)
        {
            return null;
        }

        found.IsGiven = true;
        return wish.Bytes < found.Bytes.Length ? found.Bytes[..(int)wish.Bytes] : found.Bytes;
    }

    /// <summary>
    /// The copy of a job whose file Windows made seconds before it, if there is just one that can be meant, also among those
    /// that came later. It has to have its name and to be whole.
    /// </summary>
    /// <param name="until">It was there by then, and all jobs that came before this are known.</param>
    /// <param name="isCertain">Asked only when there is such a copy: whether each job of this PC is known.</param>
    public byte[]? FindLate(SpoolWish wish, JobTime when, long until, bool isCertain)
    {
        Forget();
        var possible = _copies.Where(c => wish.Document is not null && DocumentOf(c.Bytes) == wish.Document && when.MayHave(c.BeganAt, c.IsAgain, c.SeenAt, c.ChangedAt)).ToList();
        if (possible is not [{ IsOld: false, IsGiven: false, IsDropped: false } copy] || copy.Changed > until || !IsCutAndWhole(copy.Bytes))
        {
            return null;
        }

        copy.IsGiven = isCertain;
        return copy.Bytes;
    }

    /// <summary>
    /// The copy of a job that has no name in its file, as an XPS document, when Windows never says the job's right size. It
    /// has to be whole, the only one of that time, and no other job's.
    /// </summary>
    /// <param name="others">When all other jobs of this PC came, whatever their name.</param>
    /// <param name="until">It was there by then, and all jobs that came before this are known.</param>
    /// <param name="isCertain">Asked only when there is such a copy: whether each job of this PC is known.</param>
    public byte[]? FindUnnamed(SpoolWish wish, JobTime when, IReadOnlyCollection<DateTime> others, long until, bool isCertain)
    {
        Forget();
        var possible = _copies.Where(c => DocumentOf(c.Bytes) is var name && (name is null || name == wish.Document) && when.MayHave(c.BeganAt, c.IsAgain, c.SeenAt, c.ChangedAt)).ToList();
        if (possible is not [{ IsOld: false, IsGiven: false, IsDropped: false, IsAgain: false } copy] || copy.Changed > until
            || !IsCut(copy.Bytes.Length) || SpoolFile.Of(copy.Bytes) is not { Kind: SpoolKind.Xps, IsWhole: true }
            || others.Any(at => new JobTime(at).MayHave(copy.BeganAt, copy.IsAgain, copy.SeenAt, copy.ChangedAt) || IsIn(copy, at)))
        {
            return null;
        }

        copy.IsGiven = isCertain;
        return copy.Bytes;
    }

    /// <summary>Whether a job came while that file came in. Windows may have used the file again for it.</summary>
    private static bool IsIn(Copy copy, DateTime sentAt) => sentAt >= copy.BeganAt && sentAt <= copy.ChangedAt + JobTime.SameMoment;

    /// <summary>What there is, for the program's own tests.</summary>
    public IEnumerable<string> Describe() =>
        _copies.Select(c => $"{Path.GetFileName(c.Path)} {c.Bytes.Length} {DocumentOf(c.Bytes)}{(c.IsOld ? " old" : "")}{(c.IsGiven ? " given" : "")}{(c.IsOver ? " over" : "")} began {c.BeganAt:ss.fff}");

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

    /// <summary>
    /// Windows writes the names before the pages, and what stands behind them until it cuts the file is anything, also an
    /// earlier receipt of the same length. Without names it is an XPS document, which says so, or as long as Windows says.
    /// </summary>
    private static bool MayHaveOnlyBegun(ReadOnlySpan<byte> file, long size) =>
        !IsCut(file.Length) && (DocumentOf(file) is not null || (size % AheadOfTime == 0 && !file.StartsWith("PK"u8)));

    private static bool IsCutAndWhole(ReadOnlySpan<byte> file) =>
        IsCut(file.Length) && DocumentOf(file) is not null && SpoolFile.Of(file).IsWhole;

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

        public long Since { get; } = since;

        public byte[] Bytes { get; set; } = bytes;

        /// <summary>When its file was made, or was seen to have something in it again.</summary>
        public DateTime BeganAt { get; init; }

        /// <summary>Whether Windows used a file again that it had.</summary>
        public bool IsAgain { get; init; }

        /// <summary>When it was first looked at with something in it, before that was read.</summary>
        public DateTime SeenAt { get; init; }

        /// <summary>When what is in it now was seen first, by the clock and by the time that runs.</summary>
        public DateTime ChangedAt { get; set; }

        public long Changed { get; set; }

        public long LastLength { get; set; }

        public int TimesSame { get; set; }

        public bool IsOld { get; set; }

        public bool IsOver { get; set; }

        public bool IsGiven { get; set; }

        /// <summary>Its bytes were let go, because there were too many in all.</summary>
        public bool IsDropped { get; set; }
    }
}
