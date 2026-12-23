using System.Security.Cryptography;
using System.Text.Json;
using DayDesk.Agent.Core;

namespace DayDesk.Agent;

/// <summary>
/// The program's memory on disk, encrypted for this PC. The folder opens only for Windows
/// itself and administrators, so a person on the PC can't read the device key.
/// </summary>
internal sealed class FileStore : IAgentStore
{
    private readonly string _path;
    private readonly Contents _contents;

    private FileStore(string path, Contents contents)
    {
        _path = path;
        _contents = contents;
    }

    public string? EnrolmentCode { get => _contents.EnrolmentCode; set => _contents.EnrolmentCode = value; }

    public string? Server { get => _contents.Server; set => _contents.Server = value; }

    public string? DeviceKey
    {
        get => _contents.DeviceKey;
        set
        {
            _contents.DeviceKey = value;
            if (value is not null)
            {
                _contents.EnrolmentCode = null; // Used once, then forgotten.
            }
        }
    }

    public Guid? EnrolRequestId { get => _contents.EnrolRequestId; set => _contents.EnrolRequestId = value; }

    public bool KeyRefused { get => _contents.KeyRefused; set => _contents.KeyRefused = value; }

    public AgentSettings? Settings { get => _contents.Settings; set => _contents.Settings = value; }

    public string? RunningInBoot { get => _contents.RunningInBoot; set => _contents.RunningInBoot = value; }

    public List<AgentEvent> WaitingEvents => _contents.WaitingEvents;

    public Dictionary<string, NoticeRead> NoticesConfirmed => _contents.NoticesConfirmed;

    public HashSet<string> AccountsNamed => _contents.AccountsNamed;

    public List<NoticeConfirmation> WaitingNotices => _contents.WaitingNotices;

    public TimeSpan ClockOffset { get => _contents.ClockOffset; set => _contents.ClockOffset = value; }

    /// <summary>Opens the files of the outbox. Made anew when there is none.</summary>
    public byte[] OutboxKey => _contents.OutboxKey ??= Outbox.NewKey();

    public UploadBatch? BatchInFlight { get => _contents.BatchInFlight; set => _contents.BatchInFlight = value; }

    public Guid? Removal { get => _contents.Removal; set => _contents.Removal = value; }

    public List<UninstallRequest> OfflineTries => _contents.OfflineTries;

    /// <summary>
    /// Opens the saved file, or the copy before it if that one is damaged. With neither, it
    /// starts empty, so the program still runs and a new install can join the PC again.
    /// </summary>
    public static FileStore Open(string folder)
    {
        var path = Path.Combine(folder, "state.dat");
        return new FileStore(path, Read(path) ?? Read(path + ".previous") ?? new Contents());
    }

    public void Save()
    {
        var plain = JsonSerializer.SerializeToUtf8Bytes(_contents, Wire.Json);
        var secret = ProtectedData.Protect(plain, null, DataProtectionScope.LocalMachine);

        // Written beside the old file, then swapped, so a power cut can't leave half a file.
        var fresh = _path + ".new";
        using (var file = new FileStream(fresh, FileMode.Create, FileAccess.Write, FileShare.None, 4096, FileOptions.WriteThrough))
        {
            file.Write(secret);
        }

        if (Read(_path) is not null)
        {
            File.Move(_path, _path + ".previous", overwrite: true);
        }

        File.Move(fresh, _path, overwrite: true);
    }

    private static Contents? Read(string path)
    {
        try
        {
            var plain = ProtectedData.Unprotect(File.ReadAllBytes(path), null, DataProtectionScope.LocalMachine);
            return JsonSerializer.Deserialize<Contents>(plain, Wire.Json);
        }
        catch (Exception problem) when (problem is FileNotFoundException or DirectoryNotFoundException
            or CryptographicException or JsonException)
        {
            return null;
        }
    }

    private sealed class Contents
    {
        public string? EnrolmentCode { get; set; }

        public string? Server { get; set; }

        public string? DeviceKey { get; set; }

        public Guid? EnrolRequestId { get; set; }

        public bool KeyRefused { get; set; }

        public AgentSettings? Settings { get; set; }

        public string? RunningInBoot { get; set; }

        public List<AgentEvent> WaitingEvents { get; set; } = [];

        public Dictionary<string, NoticeRead> NoticesConfirmed { get; set; } = [];

        public HashSet<string> AccountsNamed { get; set; } = [];

        public List<NoticeConfirmation> WaitingNotices { get; set; } = [];

        public TimeSpan ClockOffset { get; set; }

        public byte[]? OutboxKey { get; set; }

        public UploadBatch? BatchInFlight { get; set; }

        public Guid? Removal { get; set; }

        public List<UninstallRequest> OfflineTries { get; set; } = [];
    }
}
