using System.Globalization;
using System.Security.Cryptography;

namespace DayDesk.Agent.Core;

/// <summary>
/// Gets a newer version of the program when the site tells this PC to (docs/device-messages.md). It hands over nothing
/// but the file whose fingerprint came with the site's own answer. The folder must be one that only administrators can open.
/// </summary>
/// <param name="told">What the site says now, or null when this PC isn't told to update.</param>
/// <param name="isBusy">Whether someone watches, or a clip is being made. An install would cut it off.</param>
/// <param name="install">Takes the file away and begins the install, which stops this program.</param>
public sealed class UpdateDesk(
    IServerConnection server,
    TimeProvider time,
    string version,
    string folder,
    Func<AgentCommand?> told,
    Func<string?> key,
    Func<bool> isBusy,
    Action<string, string> install,
    Func<long>? free = null)
{
    private const string PartEnding = ".part";
    private const long Largest = 1_000_000_000;

    /// <summary>Beside the file itself: its copy in the program's folder, one of the version before, and some room for what is recorded.</summary>
    private const int TimesItsSize = 4;
    private static readonly TimeSpan Often = TimeSpan.FromMinutes(1);
    private static readonly TimeSpan LongestRetry = TimeSpan.FromMinutes(15);
    private static readonly TimeSpan WhileDiskIsFull = TimeSpan.FromHours(1);
    private static readonly TimeSpan InstallTakes = TimeSpan.FromMinutes(15);

    private TimeSpan _nextRetry = Often;
    private string? _handedOver;
    private string? _fetchedWhole;

    /// <summary>What went wrong the last time, for the program's own log.</summary>
    public string? Problem { get; private set; }

    /// <summary>Does one round and says how long to wait before the next.</summary>
    public async Task<TimeSpan> RunOnceAsync(CancellationToken cancel)
    {
        if (Wanted() is not { } wanted || key() is not { } deviceKey)
        {
            return Often;
        }

        if (_handedOver == wanted.Version)
        {
            _handedOver = null;
            return Fail(wanted.Version, "NotInstalled");
        }

        try
        {
            return await GetAsync(wanted, deviceKey, cancel).ConfigureAwait(false);
        }
        catch (Exception problem) when (problem is ServerUnreachableException or ServerBusyException or BatchRefusedException or DeviceKeyRefusedException)
        {
            return Later();
        }
        catch (Exception problem) when (problem is IOException or UnauthorizedAccessException)
        {
            Problem = problem.GetType().Name;
            return Later();
        }
    }

    private async Task<TimeSpan> GetAsync(Newer wanted, string deviceKey, CancellationToken cancel)
    {
        Directory.CreateDirectory(folder);
        var path = Path.Combine(folder, wanted.Version + PartEnding);
        foreach (var other in Directory.EnumerateFiles(folder, "*" + PartEnding).Where(f => f != path))
        {
            File.Delete(other);
        }

        var place = await server.UpdateLinkAsync(deviceKey, new UpdateLinkRequest(wanted.Version), cancel).ConfigureAwait(false);
        if (place is not { File: { } link, Bytes: > 0 and <= Largest })
        {
            return Later();
        }

        var before = Length(path);
        if (before > place.Bytes)
        {
            File.Delete(path);
            before = 0;
        }

        if (before < place.Bytes)
        {
            if ((free?.Invoke() ?? new DriveInfo(folder).AvailableFreeSpace) < (place.Bytes * TimesItsSize) - before)
            {
                Problem = "DiskFull";
                return WhileDiskIsFull;
            }

            if (!await server.FetchAsync(link, path, place.Bytes, cancel).ConfigureAwait(false) || Length(path) != place.Bytes)
            {
                if (Length(path) > before)
                {
                    _nextRetry = Often;
                }

                return Later();
            }
        }

        _nextRetry = Often;
        if (!await IsRightAsync(path, wanted.Sha256, cancel).ConfigureAwait(false))
        {
            File.Delete(path);

            // One that was fetched in parts can be damaged where a power cut broke it off. Once more, from the beginning.
            if (before > 0 && _fetchedWhole != wanted.Version)
            {
                _fetchedWhole = wanted.Version;
                return Often;
            }

            return Fail(wanted.Version, "WrongFingerprint");
        }

        // It took a while. A version that was held back meanwhile goes to nobody.
        if (Wanted() != wanted || isBusy())
        {
            return Often;
        }

        try
        {
            install(path, wanted.Version);
        }
        catch (Exception problem)
        {
            File.Delete(path);
            return Fail(wanted.Version, problem.GetType().Name);
        }

        (_handedOver, Problem) = (wanted.Version, null);
        return InstallTakes;
    }

    /// <summary>Only a newer version counts, and one that didn't work is left alone for a day.</summary>
    private Newer? Wanted()
    {
        if (told() is not { Version: { } offered, Sha256: { } fingerprint } || !IsFingerprint(fingerprint)
            || UpdateNotes.Parts(offered) is not { } parts || UpdateNotes.Parts(version) is not { } own || parts <= own
            || UpdateNotes.HasFailed(folder, offered, time.GetUtcNow()))
        {
            return null;
        }

        return new Newer(offered, fingerprint);
    }

    private TimeSpan Fail(string failed, string why)
    {
        Problem = why;
        UpdateNotes.Failed(folder, failed, time.GetUtcNow());
        return Often;
    }

    private TimeSpan Later()
    {
        var wait = _nextRetry;
        _nextRetry = wait * 2 < LongestRetry ? wait * 2 : LongestRetry;
        return wait;
    }

    private static bool IsFingerprint(string text) => text.Length == SHA256.HashSizeInBytes * 2 && text.All(char.IsAsciiHexDigit);

    private static long Length(string path) => File.Exists(path) ? new FileInfo(path).Length : 0;

    private static async Task<bool> IsRightAsync(string path, string fingerprint, CancellationToken cancel)
    {
        var file = File.OpenRead(path);
        await using (file.ConfigureAwait(false))
        {
            var found = await SHA256.HashDataAsync(file, cancel).ConfigureAwait(false);
            return found.AsSpan().SequenceEqual(Convert.FromHexString(fingerprint));
        }
    }

    private sealed record Newer(string Version, string Sha256);
}

/// <summary>
/// What the program and the part that updates it tell each other. They never run as one, so it is kept in small files,
/// in a folder that only administrators can open.
/// </summary>
public static class UpdateNotes
{
    private static readonly TimeSpan LeftAloneFor = TimeSpan.FromDays(1);

    /// <summary>Three numbers with dots, such as 0.2.0, and nothing else. It also becomes the name of a file.</summary>
    public static Version? Parts(string text) =>
        text.Count(c => c == '.') == 2 && text.All(c => char.IsAsciiDigit(c) || c == '.') && Version.TryParse(text, out var parts) ? parts : null;

    public static void Failed(string folder, string version, DateTimeOffset now) => Write(folder, "failed.txt", $"{version} {now:O}");

    public static bool HasFailed(string folder, string version, DateTimeOffset now) =>
        Read(folder, "failed.txt") is [var failed, var at] && failed == version
            && DateTimeOffset.TryParse(at, CultureInfo.InvariantCulture, DateTimeStyles.RoundtripKind, out var when)
            && now - when < LeftAloneFor && when - now < LeftAloneFor;

    public static void ForgetFailure(string folder) => Forget(folder, "failed.txt");

    /// <summary>The site answered this version, so it works.</summary>
    public static void Arrived(string folder, string version) => Write(folder, "arrived.txt", version);

    public static bool HasArrived(string folder, string version) => Read(folder, "arrived.txt") is [var arrived] && arrived == version;

    public static void ForgetArrival(string folder) => Forget(folder, "arrived.txt");

    private static void Forget(string folder, string name) => File.Delete(Path.Combine(Directory.CreateDirectory(folder).FullName, name));

    private static void Write(string folder, string name, string text)
    {
        Directory.CreateDirectory(folder);
        File.WriteAllText(Path.Combine(folder, name), text);
    }

    private static string[] Read(string folder, string name)
    {
        try
        {
            return File.ReadAllText(Path.Combine(folder, name)).Split(' ');
        }
        catch (Exception problem) when (problem is IOException or UnauthorizedAccessException)
        {
            // Not written, or being written at this moment.
            return [];
        }
    }
}
