using System.Text;
using System.Text.Json;

namespace DayDesk.Agent.Core;

public enum MediaKind
{
    Screenshot,
    Clip,

    /// <summary>The image of one printed page.</summary>
    Page,
}

public enum ShotReason
{
    Schedule,
    Rule,
    OnDemand,
}

/// <summary>A screenshot, a clip or the image of a printed page that waits for the site. Only a screenshot has a small copy.</summary>
/// <param name="Seconds">How long a clip is.</param>
/// <param name="TextBytes">How long the text is that was read on it, or null when it wasn't read.</param>
/// <param name="Print">The print job that a page is of.</param>
/// <param name="After">The part of an outbox with that print job, or with the news that the rule fired. The site must have it first.</param>
/// <param name="Fire">The time that a rule fired, when one asked for it.</param>
public sealed record MediaItem(
    Guid Id,
    MediaKind Kind,
    DateTimeOffset At,
    string Account,
    int Screen,
    long Bytes,
    long SmallBytes = 0,
    bool Blurred = false,
    ShotReason Reason = ShotReason.Schedule,
    int Seconds = 0,
    TimeGuess? Guess = null,
    long? TextBytes = null,
    Guid? Print = null,
    int Page = 0,
    string? After = null,
    Guid? Fire = null);

/// <summary>
/// Pictures and clips that wait for the site, encrypted like the activity. When there is no room, the
/// oldest screenshots go first. The list of what waits is written last, so half a picture never counts.
/// </summary>
public sealed class MediaBox
{
    private const string Listed = ".item";
    private const string Whole = ".whole";
    private const string Small = ".small";
    private const string Text = ".text";
    private const string HalfWritten = ".new";

    /// <summary>What is kept without internet: docs/04-architecture.md section 3.4.</summary>
    private static readonly TimeSpan KeptFor = TimeSpan.FromDays(7);

    private readonly string _folder;
    private readonly byte[] _key;
    private readonly long _most;
    private readonly Func<long> _free;
    private readonly long _leaveFree;
    private readonly Lock _gate = new();
    private readonly Dictionary<Guid, MediaItem> _items = [];
    private readonly HashSet<Guid> _beingWritten = [];

    /// <param name="folder">Only Windows itself and administrators may open the folder that it is in.</param>
    /// <param name="key">32 bytes.</param>
    /// <param name="most">How many bytes may wait here.</param>
    /// <param name="leaveFree">How many bytes of the disk stay free for the person's own work.</param>
    /// <param name="free">How many bytes of the disk are free. For tests.</param>
    public MediaBox(string folder, byte[] key, long most = 5_000_000_000, long leaveFree = 2_000_000_000, Func<long>? free = null)
    {
        (_folder, _key, _most, _leaveFree) = (folder, key, most, leaveFree);
        _free = free ?? (() => new DriveInfo(Path.GetFullPath(folder)).AvailableFreeSpace);
        Quietly(() =>
        {
            if (!Directory.Exists(folder))
            {
                return;
            }

            foreach (var path in Directory.GetFiles(folder, "*" + Listed))
            {
                Quietly(() =>
                {
                    if (ReadItem(path) is { } item)
                    {
                        _items[item.Id] = item;
                    }
                });
            }

            Sweep();
        });
    }

    /// <summary>What was asked for goes first, because someone waits for it. Then the oldest.</summary>
    public IReadOnlyList<MediaItem> Waiting()
    {
        lock (_gate)
        {
            return [.. _items.Values.Where(i => i.Guess is null).OrderBy(i => i.Reason != ShotReason.OnDemand).ThenBy(i => i.At).ThenBy(i => i.Screen)];
        }
    }

    public bool Has(Guid id)
    {
        lock (_gate)
        {
            return _items.ContainsKey(id);
        }
    }

    /// <param name="text">What was read on it, or null when it wasn't read.</param>
    public void PutShot(MediaItem item, ReadOnlySpan<byte> picture, ReadOnlySpan<byte> small, string? text = null) =>
        Put(item with { SmallBytes = small.Length }, picture, small, text);

    public void PutPage(MediaItem item, ReadOnlySpan<byte> picture) => Put(item with { Kind = MediaKind.Page }, picture, [], null);

    private void Put(MediaItem item, ReadOnlySpan<byte> picture, ReadOnlySpan<byte> small, string? text)
    {
        MakeRoom(picture.Length + small.Length);
        BeginToWrite(item.Id);
        try
        {
            Write(item.Id, Whole, picture);
            if (small.Length > 0)
            {
                Write(item.Id, Small, small);
            }

            List(item with { Bytes = picture.Length, TextBytes = WriteText(item.Id, text) });
        }
        finally
        {
            EndWriting(item.Id);
        }
    }

    /// <summary>A clip arrives piece by piece. It counts once Finish was called.</summary>
    /// <param name="seconds">How long it is at most. A second takes about 100,000 bytes, and there is room for twice that.</param>
    public ClipFile StartClip(Guid id, int seconds)
    {
        const long perSecond = 200_000;
        MakeRoom(seconds * perSecond);
        BeginToWrite(id);
        try
        {
            return new ClipFile(this, id);
        }
        catch
        {
            EndWriting(id);
            throw;
        }
    }

    /// <summary>The picture or the clip itself, or null when it is damaged or gone. Throws when Windows doesn't let it be opened now.</summary>
    public Stream? Open(MediaItem item, bool small = false)
    {
        var ending = small ? Small : Whole;
        try
        {
            return new SealedReader(PathOf(item.Id, ending), _key, NameOf(item.Id, ending), small ? item.SmallBytes : item.Bytes);
        }
        catch (Exception problem) when (problem is FileNotFoundException or DirectoryNotFoundException or InvalidDataException)
        {
            return null;
        }
    }

    /// <summary>What was read on it. Null when it wasn't read, or when that is damaged.</summary>
    public string? TextOf(MediaItem item)
    {
        if (item.TextBytes is not { } length)
        {
            return null;
        }

        try
        {
            using var file = new StreamReader(new SealedReader(PathOf(item.Id, Text), _key, NameOf(item.Id, Text), length));
            return file.ReadToEnd();
        }
        catch (Exception problem) when (problem is FileNotFoundException or InvalidDataException)
        {
            return null;
        }
    }

    public void Remove(Guid id)
    {
        lock (_gate)
        {
            _items.Remove(id);
        }

        DeleteFiles(id);
    }

    public void Clean(DateTimeOffset now)
    {
        foreach (var item in All().Where(i => now - i.At > KeptFor))
        {
            Remove(item.Id);
        }

        Quietly(Sweep);
    }

    public void Clear()
    {
        foreach (var item in All())
        {
            Remove(item.Id);
        }
    }

    /// <summary>Puts right what was taken while the time was a guess, as the Outbox does.</summary>
    public void LearnTime(TimeGuess guess, TimeSpan clockOffset, DateTimeOffset start)
    {
        foreach (var item in All())
        {
            if (item.Guess is { } was)
            {
                var at = item.At + was.ClockOffset - clockOffset;
                if (was.Run == guess.Run || at.AddSeconds(item.Seconds) <= start)
                {
                    Quietly(() => List(item with { At = at, Guess = null }));
                }
                else
                {
                    Remove(item.Id);
                }
            }
        }
    }

    private List<MediaItem> All()
    {
        lock (_gate)
        {
            return [.. _items.Values];
        }
    }

    /// <summary>The oldest screenshots go first, then the oldest clips. Activity has its own place and always stays.</summary>
    private void MakeRoom(long needed)
    {
        // The folder above it has the rules about who may open it. Without that one, nothing is written.
        if (!Directory.Exists(_folder) && Directory.Exists(Path.GetDirectoryName(_folder)))
        {
            Directory.CreateDirectory(_folder);
        }

        var items = All();
        var (used, free, freed) = (items.Sum(SizeOf), _free(), 0L);
        var toGo = new List<Guid>();
        foreach (var oldest in items.OrderBy(i => i.Kind).ThenBy(i => i.At).TakeWhile(_ => !Fits()))
        {
            toGo.Add(oldest.Id);
            freed += SizeOf(oldest);
        }

        // When even that isn't enough, someone else fills the disk. Then nothing is deleted in vain.
        if (!Fits())
        {
            throw new IOException("There is no room for it on this disk.");
        }

        toGo.ForEach(Remove);

        bool Fits() => used - freed + needed <= _most && free + freed - needed >= _leaveFree;

        static long SizeOf(MediaItem item) => item.Bytes + item.SmallBytes;
    }

    /// <summary>What was left half-done, whose list entry can't be read or what couldn't be deleted belongs to nothing.</summary>
    private void Sweep()
    {
        const int id = 32;
        if (!Directory.Exists(_folder))
        {
            return;
        }

        foreach (var path in Directory.GetFiles(_folder))
        {
            var name = Path.GetFileName(path);
            lock (_gate)
            {
                if (name.Length > id && Guid.TryParseExact(name[..id], "N", out var known) && (_items.ContainsKey(known) || _beingWritten.Contains(known)))
                {
                    continue;
                }
            }

            Quietly(() => File.Delete(path));
        }
    }

    private void BeginToWrite(Guid id)
    {
        lock (_gate)
        {
            _beingWritten.Add(id);
        }
    }

    /// <summary>What didn't become part of the list is swept away.</summary>
    private void EndWriting(Guid id)
    {
        lock (_gate)
        {
            _beingWritten.Remove(id);
            if (_items.ContainsKey(id))
            {
                return;
            }
        }

        DeleteFiles(id);
    }

    private void DeleteFiles(Guid id)
    {
        // The list entry first: without it the rest is rubbish.
        foreach (var ending in (string[])[Listed, Listed + HalfWritten, Whole, Small, Text])
        {
            Quietly(() => File.Delete(PathOf(id, ending)));
        }
    }

    private void Write(Guid id, string ending, ReadOnlySpan<byte> bytes)
    {
        using var file = new SealedWriter(PathOf(id, ending), _key, NameOf(id, ending));
        file.Append(bytes);
        file.Finish();
    }

    private long? WriteText(Guid id, string? text)
    {
        if (text is null)
        {
            return null;
        }

        var bytes = Encoding.UTF8.GetBytes(text);
        Write(id, Text, bytes);
        return bytes.Length;
    }

    private void List(MediaItem item)
    {
        var path = PathOf(item.Id, Listed);
        using (var file = new SealedWriter(path + HalfWritten, _key, NameOf(item.Id, Listed)))
        {
            file.Append(JsonSerializer.SerializeToUtf8Bytes(item, Wire.Json));
            file.Finish();
        }

        File.Move(path + HalfWritten, path, overwrite: true);
        lock (_gate)
        {
            _items[item.Id] = item;
        }
    }

    private MediaItem? ReadItem(string path)
    {
        const int longest = 10_000;
        try
        {
            using var file = new SealedReader(path, _key, Path.GetFileName(path), longest);
            using var copy = new MemoryStream();
            file.CopyTo(copy);
            return JsonSerializer.Deserialize<MediaItem>(copy.ToArray(), Wire.Json);
        }
        catch (Exception problem) when (problem is InvalidDataException or JsonException)
        {
            return null;
        }
    }

    private string PathOf(Guid id, string ending) => Path.Combine(_folder, NameOf(id, ending));

    private static string NameOf(Guid id, string ending) => id.ToString("N") + ending;

    private static void Quietly(Action work)
    {
        try
        {
            work();
        }
        catch (Exception problem) when (problem is IOException or UnauthorizedAccessException)
        {
            // What can't be deleted now goes later.
        }
    }

    public sealed class ClipFile : IDisposable
    {
        private readonly MediaBox _box;
        private readonly Guid _id;
        private readonly SealedWriter _file;

        internal ClipFile(MediaBox box, Guid id)
        {
            (_box, _id) = (box, id);
            _file = new SealedWriter(box.PathOf(id, Whole), box._key, NameOf(id, Whole));
        }

        public long Length { get; private set; }

        public void Append(ReadOnlySpan<byte> bytes)
        {
            _file.Append(bytes);
            Length += bytes.Length;
        }

        public void Finish(MediaItem item, string? text = null)
        {
            _file.Finish();
            _box.List(item with { Id = _id, Kind = MediaKind.Clip, Bytes = Length, TextBytes = _box.WriteText(_id, text) });
        }

        /// <summary>Without Finish, what there is goes away.</summary>
        public void Dispose()
        {
            _file.Dispose();
            _box.EndWriting(_id);
        }
    }
}
