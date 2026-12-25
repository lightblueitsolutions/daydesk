using System.Globalization;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;

namespace DayDesk.Agent.Core;

/// <summary>
/// Activity that waits for the site, a file for every few minutes. Each file is encrypted with a key
/// that only the program's own memory holds, and is deleted once the site has it.
/// </summary>
public sealed class Outbox
{
    private const string Finished = ".part";
    private const string TimeIsGuessed = ".guess";
    private const string Growing = ".open";
    private const string HalfWritten = ".new";
    private const string StoppedIn = ".minute";
    private const string OpenMinuteName = "stopped-in";
    private const string GoingOn = ".goes-on";
    private const string GoingOnName = "logs";
    private const string RulesName = "rules";
    private const string AlertsName = "alerts";
    private const string ProfilesName = "profiles";
    private const string TimeFormat = "yyyyMMddHHmmss";
    private const int NonceSize = 12;
    private const int TagSize = 16;

    /// <summary>What is kept without internet: docs/04-architecture.md section 3.4.</summary>
    private static readonly TimeSpan KeptFor = TimeSpan.FromDays(7);

    private readonly string _folder;
    private readonly byte[] _key;
    private readonly Lock _gate = new();

    /// <summary>The site has them, but Windows wouldn't delete them.</summary>
    private readonly HashSet<string> _gone = [];
    private (TimeGuess Guess, TimeSpan Offset, DateTimeOffset Start)? _learned;

    /// <param name="folder">Only Windows itself and administrators may open the folder that it is in.</param>
    /// <param name="key">32 bytes.</param>
    public Outbox(string folder, byte[] key)
    {
        _folder = folder;
        _key = key;
        foreach (var half in Files(HalfWritten))
        {
            Quietly(() => File.Delete(PathOf(half, HalfWritten)));
        }

        // The program was cut off while these grew. What is in them counts.
        foreach (var cut in Files(Growing))
        {
            Quietly(() =>
            {
                if (Read<ActivityPart>(cut, Growing) is { } part)
                {
                    File.Move(PathOf(cut, Growing), PathOf(cut, part.Guess is null ? Finished : TimeIsGuessed), overwrite: true);
                }
                else
                {
                    File.Delete(PathOf(cut, Growing));
                }
            });
        }
    }

    public static byte[] NewKey() => RandomNumberGenerator.GetBytes(32);

    public static string NewName(DateTimeOffset now) => Dated(now, Guid.NewGuid().ToString("N")[..12]);

    /// <summary>Writes a part, or writes it again while it grows. Only a finished one with a sure time is sent.</summary>
    public void Write(string name, ActivityPart part, bool isFinished)
    {
        lock (_gate)
        {
            WriteFile(name, !isFinished ? Growing : part.Guess is null ? Finished : TimeIsGuessed, part);
            if (isFinished)
            {
                File.Delete(PathOf(name, Growing));
            }
        }
    }

    /// <summary>The oldest parts first.</summary>
    public IReadOnlyList<string> Waiting()
    {
        lock (_gate)
        {
            PutTimesRight();
            return [.. Files(Finished).Where(n => !_gone.Contains(n)).Order(StringComparer.Ordinal)];
        }
    }

    /// <summary>Whether the site doesn't have this part yet. Its time may have been put right, but it stays the same part.</summary>
    public bool Has(string name)
    {
        var id = "-" + name.Split('-')[^1];
        lock (_gate)
        {
            return Array.Exists([Finished, TimeIsGuessed], ending => Files(ending).Exists(n => n.EndsWith(id, StringComparison.Ordinal) && !_gone.Contains(n)));
        }
    }

    /// <summary>When the oldest part that waits began.</summary>
    public DateTimeOffset? Oldest() => Waiting() is [var first, ..] ? MadeAt(first) : null;

    /// <summary>Null for a file that is damaged, or that was made with another key. Throws when Windows doesn't let it be opened now.</summary>
    public ActivityPart? Read(string name) => Read<ActivityPart>(name, Finished);

    public void Remove(string name)
    {
        lock (_gate)
        {
            if (!Quietly(() => File.Delete(PathOf(name, Finished))))
            {
                _gone.Add(name);
            }
        }
    }

    /// <summary>Forgets what is too old for the site.</summary>
    public void Clean(DateTimeOffset now)
    {
        lock (_gate)
        {
            foreach (var ending in (string[])[Finished, TimeIsGuessed])
            {
                foreach (var name in Files(ending))
                {
                    if (MadeAt(name) is not { } made || now - made > KeptFor)
                    {
                        Quietly(() => File.Delete(PathOf(name, ending)));
                    }
                }
            }
        }
    }

    /// <summary>The PC belongs to no company any more, so nothing of what waits may stay.</summary>
    public void Clear()
    {
        lock (_gate)
        {
            foreach (var ending in (string[])[Finished, TimeIsGuessed, Growing, HalfWritten, StoppedIn, GoingOn])
            {
                foreach (var name in Files(ending))
                {
                    Quietly(() => File.Delete(PathOf(name, ending)));
                }
            }
        }
    }

    /// <summary>
    /// The time is known now. What was written with a guessed time is put right, also when it was written
    /// before this start. The parts that are still growing go away: their writer has what is in them.
    /// </summary>
    public void LearnTime(TimeGuess guess, TimeSpan clockOffset, DateTimeOffset start)
    {
        lock (_gate)
        {
            foreach (var name in Files(Growing))
            {
                Quietly(() => File.Delete(PathOf(name, Growing)));
            }

            _learned = (guess, clockOffset, start);
            PutTimesRight();
        }
    }

    /// <summary>The minute in which the program stops.</summary>
    public void Keep(OpenMinute minute)
    {
        lock (_gate)
        {
            WriteFile(OpenMinuteName, StoppedIn, minute);
        }
    }

    public OpenMinute? TakeOpenMinute()
    {
        lock (_gate)
        {
            OpenMinute? minute = null;
            Quietly(() =>
            {
                minute = Read<OpenMinute>(OpenMinuteName, StoppedIn);
                File.Delete(PathOf(OpenMinuteName, StoppedIn));
            });
            return minute;
        }
    }

    /// <summary>What still goes on, such as Private time. It outlasts any restart.</summary>
    public void KeepLogs(LogMemory memory)
    {
        lock (_gate)
        {
            WriteFile(GoingOnName, GoingOn, memory);
        }
    }

    /// <summary>Null when there is none. Throws when Windows doesn't let it be opened now.</summary>
    public LogMemory? ReadLogs()
    {
        lock (_gate)
        {
            return Read<LogMemory>(GoingOnName, GoingOn);
        }
    }

    /// <summary>What rules have to remember. It outlasts any restart.</summary>
    public void KeepRules(RuleMemory memory)
    {
        lock (_gate)
        {
            WriteFile(RulesName, GoingOn, memory);
        }
    }

    /// <summary>Null when there is none. Throws when Windows doesn't let it be opened now.</summary>
    public RuleMemory? ReadRules()
    {
        lock (_gate)
        {
            return Read<RuleMemory>(RulesName, GoingOn);
        }
    }

    /// <summary>What the site said of apps and sites. It outlasts any restart.</summary>
    public void KeepProfiles(List<KeptAnswers> kept)
    {
        lock (_gate)
        {
            WriteFile(ProfilesName, GoingOn, kept);
        }
    }

    /// <summary>Null when there is none. Throws when Windows doesn't let it be opened now.</summary>
    public List<KeptAnswers>? ReadProfiles()
    {
        lock (_gate)
        {
            return Read<List<KeptAnswers>>(ProfilesName, GoingOn);
        }
    }

    /// <summary>Which alerts were on the screen already. It outlasts any restart.</summary>
    public void KeepAlerts(AlertMemory memory)
    {
        lock (_gate)
        {
            WriteFile(AlertsName, GoingOn, memory);
        }
    }

    /// <summary>Null when there is none. Throws when Windows doesn't let it be opened now.</summary>
    public AlertMemory? ReadAlerts()
    {
        lock (_gate)
        {
            return Read<AlertMemory>(AlertsName, GoingOn);
        }
    }

    private static DateTimeOffset? MadeAt(string name) =>
        DateTimeOffset.TryParseExact(name.Split('-')[0], TimeFormat, CultureInfo.InvariantCulture, DateTimeStyles.AssumeUniversal, out var made) ? made : null;

    private static string Dated(DateTimeOffset at, string id) => at.UtcDateTime.ToString(TimeFormat, CultureInfo.InvariantCulture) + "-" + id;

    /// <summary>What can't be opened now is tried again the next time. Until then it isn't sent.</summary>
    private void PutTimesRight()
    {
        if (_learned is not { } learned)
        {
            return;
        }

        foreach (var name in Files(TimeIsGuessed))
        {
            Quietly(() =>
            {
                if (Read<ActivityPart>(name, TimeIsGuessed) is { IsEmpty: false, Guess: { } guess } part)
                {
                    var right = part.Moved(guess.ClockOffset - learned.Offset);
                    // The clock was set anew in between, so nobody knows when that was.
                    if (guess.Run == learned.Guess.Run || right.Ends <= learned.Start)
                    {
                        WriteFile(Dated(right.Begins, name.Split('-')[^1]), Finished, right);
                    }
                }

                File.Delete(PathOf(name, TimeIsGuessed));
            });
        }
    }

    private T? Read<T>(string name, string ending)
        where T : class
    {
        try
        {
            var bytes = File.ReadAllBytes(PathOf(name, ending)).AsSpan();
            if (bytes.Length < NonceSize + TagSize)
            {
                return null;
            }

            var plain = new byte[bytes.Length - NonceSize - TagSize];
            using var cipher = new AesGcm(_key, TagSize);
            cipher.Decrypt(bytes[..NonceSize], bytes[(NonceSize + TagSize)..], bytes.Slice(NonceSize, TagSize), plain, Encoding.UTF8.GetBytes(name));
            return JsonSerializer.Deserialize<T>(plain, Wire.Json);
        }
        catch (Exception problem) when (problem is CryptographicException or JsonException or FileNotFoundException or DirectoryNotFoundException)
        {
            return null;
        }
    }

    private void WriteFile<T>(string name, string ending, T contents)
    {
        // The folder above it has the rules about who may open it. Without that one, nothing is written.
        if (!Directory.Exists(_folder) && Directory.Exists(Path.GetDirectoryName(_folder)))
        {
            Directory.CreateDirectory(_folder);
        }

        var plain = JsonSerializer.SerializeToUtf8Bytes(contents, Wire.Json);
        var bytes = new byte[NonceSize + TagSize + plain.Length];
        RandomNumberGenerator.Fill(bytes.AsSpan(0, NonceSize));
        using (var cipher = new AesGcm(_key, TagSize))
        {
            cipher.Encrypt(
                bytes.AsSpan(0, NonceSize), plain, bytes.AsSpan(NonceSize + TagSize), bytes.AsSpan(NonceSize, TagSize), Encoding.UTF8.GetBytes(name));
        }

        // Written beside, down to the disk, then swapped: a power cut can't leave half a file.
        var fresh = PathOf(name, HalfWritten);
        using (var file = new FileStream(fresh, FileMode.Create, FileAccess.Write, FileShare.None, 4096, FileOptions.WriteThrough))
        {
            file.Write(bytes);
            file.Flush(flushToDisk: true);
        }

        File.Move(fresh, PathOf(name, ending), overwrite: true);
    }

    private static bool Quietly(Action work)
    {
        try
        {
            work();
            return true;
        }
        catch (Exception problem) when (problem is IOException or UnauthorizedAccessException)
        {
            return false;
        }
    }

    private List<string> Files(string ending)
    {
        var names = new List<string>();
        Quietly(() =>
        {
            if (Directory.Exists(_folder))
            {
                names.AddRange(Directory.GetFiles(_folder, "*" + ending).Where(f => Path.GetExtension(f) == ending).Select(f => Path.GetFileNameWithoutExtension(f)));
            }
        });
        return names;
    }

    private string PathOf(string name, string ending) => Path.Combine(_folder, name + ending);
}
