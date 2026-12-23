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
    private const string Ending = ".part";
    private const string TimeFormat = "yyyyMMddHHmmss";
    private const int NonceSize = 12;
    private const int TagSize = 16;

    /// <summary>The site refuses anything older.</summary>
    private static readonly TimeSpan KeptFor = TimeSpan.FromDays(10);

    private readonly string _folder;
    private readonly byte[] _key;
    private readonly Lock _gate = new();
    private readonly HashSet<string> _unfinished = [];
    private readonly HashSet<string> _guessed = [];
    private bool _timeIsSure;

    /// <param name="folder">Only Windows itself and administrators may open it.</param>
    /// <param name="key">32 bytes.</param>
    public Outbox(string folder, byte[] key)
    {
        _folder = folder;
        _key = key;
        Directory.CreateDirectory(folder);
        foreach (var half in Directory.GetFiles(folder, "*.new"))
        {
            File.Delete(half);
        }
    }

    public static byte[] NewKey() => RandomNumberGenerator.GetBytes(32);

    public string NewName(DateTimeOffset now) =>
        now.UtcDateTime.ToString(TimeFormat, CultureInfo.InvariantCulture) + "-" + Guid.NewGuid().ToString("N")[..12];

    /// <summary>Writes a part, or writes it again while it grows. Only a finished one is sent.</summary>
    public void Write(string name, ActivityPart part, bool isFinished)
    {
        lock (_gate)
        {
            WriteFile(name, part);
            _ = isFinished ? _unfinished.Remove(name) : _unfinished.Add(name);
            if (!_timeIsSure)
            {
                _guessed.Add(name);
            }
        }
    }

    /// <summary>The oldest parts first. What is too old for the site goes away here.</summary>
    public IReadOnlyList<string> Waiting(DateTimeOffset now)
    {
        lock (_gate)
        {
            var names = new List<string>();
            foreach (var name in Directory.GetFiles(_folder, "*" + Ending).Select(f => Path.GetFileNameWithoutExtension(f)!).Order(StringComparer.Ordinal))
            {
                if (_unfinished.Contains(name))
                {
                    continue;
                }

                if (!DateTimeOffset.TryParseExact(
                        name.Split('-')[0], TimeFormat, CultureInfo.InvariantCulture, DateTimeStyles.AssumeUniversal, out var made)
                    || now - made > KeptFor)
                {
                    Remove(name);
                    continue;
                }

                names.Add(name);
            }

            return names;
        }
    }

    /// <summary>Null for a file that is damaged, or that was made with another key.</summary>
    public ActivityPart? Read(string name)
    {
        try
        {
            var bytes = File.ReadAllBytes(PathOf(name)).AsSpan();
            if (bytes.Length < NonceSize + TagSize)
            {
                return null;
            }

            var plain = new byte[bytes.Length - NonceSize - TagSize];
            using var cipher = new AesGcm(_key, TagSize);
            cipher.Decrypt(bytes[..NonceSize], bytes[(NonceSize + TagSize)..], bytes.Slice(NonceSize, TagSize), plain, Encoding.UTF8.GetBytes(name));
            return JsonSerializer.Deserialize<ActivityPart>(plain, Wire.Json);
        }
        catch (Exception problem) when (problem is CryptographicException or JsonException or FileNotFoundException)
        {
            return null;
        }
    }

    public void Remove(string name) => File.Delete(PathOf(name));

    /// <summary>
    /// The time is known now. What was written with a guessed time since the start is put right, under a
    /// new name because the name says how old it is. A part that is still growing goes: its writer has it.
    /// </summary>
    public void Move(TimeSpan by)
    {
        lock (_gate)
        {
            foreach (var name in _guessed)
            {
                if (!_unfinished.Remove(name) && Read(name) is { } part)
                {
                    var moved = part.Moved(by);
                    WriteFile(NewName(moved.Minutes.FirstOrDefault()?.At ?? moved.Apps[0].From), moved);
                }

                Remove(name);
            }

            _guessed.Clear();
            _timeIsSure = true;
        }
    }

    private void WriteFile(string name, ActivityPart part)
    {
        var plain = JsonSerializer.SerializeToUtf8Bytes(part, Wire.Json);
        var bytes = new byte[NonceSize + TagSize + plain.Length];
        RandomNumberGenerator.Fill(bytes.AsSpan(0, NonceSize));
        using (var cipher = new AesGcm(_key, TagSize))
        {
            cipher.Encrypt(
                bytes.AsSpan(0, NonceSize), plain, bytes.AsSpan(NonceSize + TagSize), bytes.AsSpan(NonceSize, TagSize), Encoding.UTF8.GetBytes(name));
        }

        // Written beside, then swapped: a power cut can't leave half a file.
        var fresh = Path.Combine(_folder, name + ".new");
        File.WriteAllBytes(fresh, bytes);
        File.Move(fresh, PathOf(name), overwrite: true);
    }

    private string PathOf(string name) => Path.Combine(_folder, name + Ending);
}
