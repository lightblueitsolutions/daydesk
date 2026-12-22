using System.Security.AccessControl;
using System.Security.Cryptography;
using System.Security.Principal;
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

    public AgentSettings? Settings { get => _contents.Settings; set => _contents.Settings = value; }

    public string? RunningInBoot { get => _contents.RunningInBoot; set => _contents.RunningInBoot = value; }

    public List<AgentEvent> WaitingEvents => _contents.WaitingEvents;

    public EventBatch? BatchInFlight { get => _contents.BatchInFlight; set => _contents.BatchInFlight = value; }

    public static FileStore Open(string folder)
    {
        var path = Path.Combine(folder, "state.dat");
        if (!File.Exists(path))
        {
            return new FileStore(path, new Contents());
        }

        var plain = ProtectedData.Unprotect(File.ReadAllBytes(path), null, DataProtectionScope.LocalMachine);
        return new FileStore(path, JsonSerializer.Deserialize<Contents>(plain, HttpServerConnection.Json) ?? new Contents());
    }

    public void Save()
    {
        var plain = JsonSerializer.SerializeToUtf8Bytes(_contents, HttpServerConnection.Json);
        var secret = ProtectedData.Protect(plain, null, DataProtectionScope.LocalMachine);

        // Written beside the old file, then swapped, so a power cut can't leave half a file.
        var fresh = _path + ".new";
        using (var file = new FileStream(fresh, FileMode.Create, FileAccess.Write, FileShare.None, 4096, FileOptions.WriteThrough))
        {
            file.Write(secret);
        }

        File.Move(fresh, _path, overwrite: true);
    }

    /// <summary>Makes a new folder that only Windows and administrators can open.</summary>
    public static void CreatePrivateFolder(string folder)
    {
        var rules = new DirectorySecurity();
        rules.SetAccessRuleProtection(isProtected: true, preserveInheritance: false);
        foreach (var who in new[] { WellKnownSidType.LocalSystemSid, WellKnownSidType.BuiltinAdministratorsSid })
        {
            rules.AddAccessRule(new FileSystemAccessRule(
                new SecurityIdentifier(who, null),
                FileSystemRights.FullControl,
                InheritanceFlags.ContainerInherit | InheritanceFlags.ObjectInherit,
                PropagationFlags.None,
                AccessControlType.Allow));
        }

        new DirectoryInfo(folder).Create(rules);
    }

    private sealed class Contents
    {
        public string? EnrolmentCode { get; set; }

        public string? Server { get; set; }

        public string? DeviceKey { get; set; }

        public AgentSettings? Settings { get; set; }

        public string? RunningInBoot { get; set; }

        public List<AgentEvent> WaitingEvents { get; set; } = [];

        public EventBatch? BatchInFlight { get; set; }
    }
}
