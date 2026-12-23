using System.Diagnostics;
using System.Globalization;
using System.Runtime.InteropServices;
using System.ServiceProcess;
using DayDesk.Agent.Core;
using DayDesk.Agent.Watching;
using Microsoft.Win32;

namespace DayDesk.Agent;

/// <summary>Installs and removes the program. The same file is the installer and the program.</summary>
internal static partial class Installer
{
    internal const string AsideEnding = ".old";

    /// <summary>Written into the program by the release, such as 0.2.0.</summary>
    internal static string Version { get; } = typeof(Installer).Assembly.GetName().Version?.ToString(3) ?? "0.0.0";

    private static string InstalledProgram => Path.Combine(Folders.Program, "DayDeskDeviceManager.exe");

    /// <summary>The company's code travels in the installer's file name: DayDeskSetup-CODE.exe.</summary>
    public static string? CodeFromFileName(string? path)
    {
        const string start = "DayDeskSetup-";
        var name = Path.GetFileNameWithoutExtension(path) ?? string.Empty;
        if (!name.StartsWith(start, StringComparison.OrdinalIgnoreCase))
        {
            return null;
        }

        // Browsers add " (1)" or "(1)" to a second download.
        var code = new string([.. name[start.Length..].TakeWhile(c => char.IsAsciiLetterOrDigit(c) || c == '-')]);
        return code.Length > 0 ? code : null;
    }

    /// <summary>True when someone opens the program from its installed folder.</summary>
    public static bool IsInstalledCopy =>
        string.Equals(Environment.ProcessPath, InstalledProgram, StringComparison.OrdinalIgnoreCase);

    public static void Install(string? code, string? server)
    {
        var alreadyThere = ServiceExists();
        if (!alreadyThere && code is null)
        {
            throw new InvalidOperationException("This installer has no company code. Download it again from DayDesk.");
        }

        // Refuses a bad address now, instead of installing a program that can't start.
        new HttpServerConnection(new Uri(server ?? Folders.DefaultServer)).Dispose();

        if (!alreadyThere)
        {
            InstallNew(code, server);
            return;
        }

        // Whoever could send the program elsewhere could answer in the site's place, and end the monitoring unseen.
        var kept = FileStore.Open(Folders.Data);
        if (!MayMove(kept.KeyRefused ? null : kept.DeviceKey, kept.Server ?? Folders.DefaultServer, server))
        {
            throw new InvalidOperationException("This PC already belongs to a company, so the address of DayDesk can't be changed.");
        }

        StopService(StopReason.Update);
        try
        {
            CopyProgramAndSettings(code, server);
            SetServiceRules();
        }
        finally
        {
            // Whatever went wrong above, a PC that was monitored must not be left without the program.
            Sc("start", ServiceIdentity.ServiceName);
        }
    }

    /// <summary>
    /// Called by the service itself, with a file whose fingerprint is right. The new version puts itself in this one's
    /// place. It begins from Program Files, where only administrators can write.
    /// </summary>
    public static void StartUpdate(string file, string version)
    {
        foreach (var earlier in Directory.EnumerateDirectories(Path.GetDirectoryName(Folders.Program)!, Path.GetFileName(Folders.Program) + "-update-*"))
        {
            try
            {
                Directory.Delete(earlier, recursive: true);
            }
            catch (Exception problem) when (problem is IOException or UnauthorizedAccessException)
            {
                // It goes when Windows starts again.
            }
        }

        StartFrom("-update-", "DayDeskUpdate.exe", helper => File.Move(file, helper), "update", version);
    }

    /// <summary>
    /// What the new version does then. The one before is kept until the site has answered the new one, and comes back
    /// when that one doesn't stay on or never reaches a site that is there.
    /// </summary>
    public static void Update(string version)
    {
        if (IsInstalledCopy || !ServiceExists())
        {
            throw new InvalidOperationException("There is nothing to update from here.");
        }

        DeleteThisCopyAtNextStart();
        if (Version != version)
        {
            // Installed all the same, the site would tell this PC to update again, without end.
            Log.Write($"The file of version {version} is of version {Version}");
            UpdateNotes.Failed(Folders.Updates, version, DateTimeOffset.UtcNow);
            throw new InvalidOperationException("The file is of another version.");
        }

        var here = Path.GetDirectoryName(Environment.ProcessPath)!;
        var before = Path.Combine(here, "before.exe");
        var picturesBefore = Path.Combine(here, "before.dll");
        var works = false;
        try
        {
            File.Copy(PictureLibrary.PathIn(Folders.Program), picturesBefore);
            UpdateNotes.ForgetArrival(Folders.Updates);
            StopService(StopReason.Update);
            var server = new Uri(FileStore.Open(Folders.Data).Server ?? Folders.DefaultServer);
            CopyProgramAndSettings(code: null, server: null, keep: before);
            SetServiceRules();
            Sc("start", ServiceIdentity.ServiceName);
            works = Works(version, server);
        }
        catch (Exception problem)
        {
            // Nobody sees this copy, so only the log can tell.
            Log.Write($"The update to {version} went wrong: {problem.GetType().Name}");
        }

        if (!works)
        {
            Log.Write($"Version {version} didn't work, so the one before is put back");
            UpdateNotes.Failed(Folders.Updates, version, DateTimeOffset.UtcNow);
            PutBack(before, picturesBefore);
        }

        foreach (var kept in new[] { before, picturesBefore })
        {
            try
            {
                File.Delete(kept);
            }
            catch (Exception problem) when (problem is IOException or UnauthorizedAccessException)
            {
                DeleteAtNextStart(kept);
            }
        }

        // Once more, because Windows deletes a folder only after all that is in it.
        DeleteThisCopyAtNextStart();
    }

    /// <summary>It works when the site has answered it. Without internet it is enough that it stays on.</summary>
    private static bool Works(string version, Uri server)
    {
        const int mostSeconds = 600;
        var stops = 0;
        var wasOn = true;
        for (var second = 0; second < mostSeconds; second++)
        {
            Thread.Sleep(TimeSpan.FromSeconds(1));
            if (!ServiceExists() || UpdateNotes.HasArrived(Folders.Updates, version))
            {
                // Removed meanwhile, or it works.
                return true;
            }

            // Windows starts it again by itself. Once can have another reason.
            var isOn = !HasStopped();
            if (wasOn && !isOn && ++stops == 2)
            {
                return false;
            }

            wasOn = isOn;
        }

        return IsRunning() && !Answers(server);
    }

    private static bool Answers(Uri server)
    {
        try
        {
            using var http = new HttpClient(new SocketsHttpHandler { AllowAutoRedirect = false }) { Timeout = TimeSpan.FromSeconds(20) };
            using var message = new HttpRequestMessage(HttpMethod.Get, server);
            using var reply = http.Send(message, HttpCompletionOption.ResponseHeadersRead);
            return (int)reply.StatusCode < 500;
        }
        catch (Exception problem) when (problem is HttpRequestException or OperationCanceledException)
        {
            return false;
        }
    }

    private static void PutBack(string before, string picturesBefore)
    {
        // Or Windows starts the new one again in the middle of this. It may be about to: it waits 5 seconds.
        Run("sc.exe", ["failure", ServiceIdentity.ServiceName, "reset=", "0", "actions=", string.Empty]);
        Thread.Sleep(TimeSpan.FromSeconds(6));
        try
        {
            if (File.Exists(before))
            {
                EndProgram();
                ReplaceProgram(picturesBefore, PictureLibrary.PathIn(Folders.Program));
                ReplaceProgram(before, InstalledProgram);
                AddToInstalledProgramsList(System.Version.Parse(FileVersionInfo.GetVersionInfo(before).FileVersion!).ToString(3));

                // The site counts it as a version that stopped, which holds the update for the other PCs.
                var store = FileStore.Open(Folders.Data);
                store.RunningInBoot = AgentService.BootId();
                store.Save();
            }
        }
        finally
        {
            SetServiceRules();
            StartAgain();
        }
    }

    /// <summary>One that is still stopping would end after this, and stay off.</summary>
    private static void StartAgain()
    {
        using var service = new ServiceController(ServiceIdentity.ServiceName);
        if (service.Status == ServiceControllerStatus.StopPending)
        {
            service.WaitForStatus(ServiceControllerStatus.Stopped, TimeSpan.FromMinutes(5));
        }

        service.Refresh();
        if (service.Status == ServiceControllerStatus.Stopped)
        {
            Sc("start", ServiceIdentity.ServiceName);
        }
    }

    /// <summary>A version that doesn't work may not listen to Windows either.</summary>
    private static void EndProgram()
    {
        try
        {
            StopService(StopReason.Update);
        }
        catch (Exception problem) when (problem is InvalidOperationException or System.ServiceProcess.TimeoutException)
        {
            foreach (var program in Process.GetProcessesByName(Path.GetFileNameWithoutExtension(InstalledProgram)))
            {
                using (program)
                {
                    program.Kill();
                    program.WaitForExit(TimeSpan.FromSeconds(10));
                }
            }
        }
    }

    /// <summary>A PC of a company stays with the site that it joined.</summary>
    internal static bool MayMove(string? key, string from, string? to) => key is null || to is null || new Uri(from) == new Uri(to);

    /// <summary>Whether anything of the program is still on this PC. An empty folder that someone has open may stay for a while.</summary>
    public static bool IsThere
    {
        get
        {
            using var machine = RegistryKey.OpenBaseKey(RegistryHive.LocalMachine, RegistryView.Registry64);
            using var entry = machine.OpenSubKey(InstalledProgramEntry.KeyPath);
            return entry is not null || File.Exists(InstalledProgram);
        }
    }

    /// <summary>
    /// Someone at the company has to approve, unless the PC belongs to none, or the last removal stopped halfway.
    /// The running program knows it. Only while it doesn't run, its file says it, which an administrator can open.
    /// </summary>
    public static bool NeedsApproval =>
        ServiceExists() && !(Environment.IsPrivilegedProcess && (IsRunning() ? SaysItIsFree() : FileStore.Open(Folders.Data) is { KeyRefused: true } or { DeviceKey: null }));

    public static void UninstallWithoutApproval()
    {
        if (NeedsApproval)
        {
            throw new InvalidOperationException(RemovalWords.NeedsApproval);
        }

        Uninstall();
    }

    /// <summary>Called by the service itself once a removal is approved. It ends when the copy stops the service.</summary>
    public static void RemoveApproved() => StartCopy("uninstall-approved");

    /// <summary>What that copy does.</summary>
    public static void FinishApproved()
    {
        if (ServiceExists() && FileStore.Open(Folders.Data).Removal is null)
        {
            throw new InvalidOperationException(RemovalWords.NeedsApproval);
        }

        // Said first: whatever goes wrong below, this copy doesn't stay.
        DeleteThisCopyAtNextStart();
        try
        {
            Uninstall();
        }
        catch (Exception problem)
        {
            // Nobody sees this copy, so only the log can tell.
            Log.Write($"The approved removal stopped halfway: {problem.GetType().Name}");
            throw;
        }
    }

    /// <summary>Removes everything.</summary>
    private static void Uninstall()
    {
        if (ServiceExists())
        {
            StopService(StopReason.ApprovedRemoval);
            Sc("delete", ServiceIdentity.ServiceName);
        }

        Firewall("delete");
        PutBackAudit();

        Clear(Folders.Data);
        if (!IsInstalledCopy)
        {
            DeleteProgramAndListEntry();
            return;
        }

        StartCopy("uninstall-finish", Environment.ProcessId.ToString(CultureInfo.InvariantCulture));
    }

    /// <summary>What Windows wrote down about sign-ins before is told by a file in the data folder. A failure must not keep the program here.</summary>
    private static void PutBackAudit()
    {
        try
        {
            AuditPolicy.PutBack();
        }
        catch (Exception problem) when (problem is System.ComponentModel.Win32Exception or IOException or UnauthorizedAccessException)
        {
            Log.Write($"What Windows writes down about sign-ins could not be put back: {problem.GetType().Name}");
        }
    }

    /// <summary>
    /// A running program can't delete its own file, so a copy finishes the job. It sits in Program Files,
    /// where only administrators can write.
    /// </summary>
    private static void StartCopy(params string[] what) =>
        StartFrom("-uninstall-", "DayDeskUninstall.exe", helper => File.Copy(InstalledProgram, helper), what);

    private static void StartFrom(string folderName, string name, Action<string> bring, params string[] what)
    {
        var helperFolder = Folders.Program + folderName + Guid.NewGuid().ToString("N");
        PrivateFolder.Create(helperFolder);
        try
        {
            var helper = Path.Combine(helperFolder, name);
            bring(helper);
            Process.Start(new ProcessStartInfo(helper, [.. what, "--quiet"])
            {
                UseShellExecute = false,
                WorkingDirectory = Environment.SystemDirectory,
            })?.Dispose();
        }
        catch
        {
            // It is tried again, and each try has a folder of its own.
            DeleteFolder(helperFolder);
            throw;
        }
    }

    public static void FinishUninstall(int firstProcess)
    {
        // The first part has removed the service. Whoever begins here has skipped that part, and its question.
        if (NeedsApproval)
        {
            throw new InvalidOperationException(RemovalWords.NeedsApproval);
        }

        try
        {
            using var first = Process.GetProcessById(firstProcess);
            first.WaitForExit();
        }
        catch (ArgumentException)
        {
            // Already closed.
        }

        DeleteProgramAndListEntry();

        DeleteThisCopyAtNextStart();
    }

    private static void DeleteThisCopyAtNextStart()
    {
        DeleteAtNextStart(Environment.ProcessPath!);
        DeleteAtNextStart(Path.GetDirectoryName(Environment.ProcessPath)!);
    }

    private static void DeleteAtNextStart(string path)
    {
        const int atNextStart = 4;
        MoveFileEx(path, null, atNextStart);
    }

    private static void InstallNew(string? code, string? server)
    {
        // Any person can make a folder here before the first install, so never trust one found.
        DeleteFolder(Folders.Data);
        PrivateFolder.Create(Folders.Data);
        CopyProgramAndSettings(code, server);
        Sc("create", ServiceIdentity.ServiceName, "binPath=", $"\"{InstalledProgram}\" service", "start=", "auto", "DisplayName=", ServiceIdentity.DisplayName);
        SetServiceRules();
        Sc("start", ServiceIdentity.ServiceName);
    }

    private static void CopyProgramAndSettings(string? code, string? server, string? keep = null)
    {
        Directory.CreateDirectory(Folders.Program);
        PictureLibrary.LayBeside(Folders.Program);
        ReplaceProgram(Environment.ProcessPath!, InstalledProgram, keep);

        var store = FileStore.Open(Folders.Data);
        store.Server = server ?? store.Server ?? Folders.DefaultServer;
        if (code is not null && (store.DeviceKey is null || store.KeyRefused))
        {
            // A PC whose key was cancelled joins again with the new code.
            AgentLoop.PrepareToJoinAgain(store);
            DeleteFolder(Folders.Waiting);
            DeleteFolder(Folders.Pictures);
            store.EnrolmentCode = code;
        }

        store.Save();
        TakeNoCalls();
        AddToInstalledProgramsList(Version);
    }

    /// <summary>
    /// Windows doesn't let go of a program that someone has open, but it lets it be renamed. So the old
    /// one steps aside, and goes when nobody uses it any more. The new one is complete on the disk before that, so a
    /// power cut can't leave the PC without a program.
    /// </summary>
    /// <param name="keep">Where the old one goes when it may be needed again.</param>
    internal static void ReplaceProgram(string from, string to, string? keep = null)
    {
        var fresh = $"{to}.{Guid.NewGuid():N}{AsideEnding}";
        try
        {
            WithRetries(() => CopyToDisk(from, fresh));
            if (!File.Exists(to))
            {
                File.Move(fresh, to);
                return;
            }

            var aside = keep ?? $"{to}.{Guid.NewGuid():N}{AsideEnding}";
            WithRetries(() => File.Move(to, aside));
            try
            {
                WithRetries(() => File.Move(fresh, to));
            }
            catch
            {
                File.Move(aside, to, overwrite: true);
                throw;
            }
        }
        catch
        {
            File.Delete(fresh);
            throw;
        }

        DeleteOldPrograms(Path.GetDirectoryName(to)!);
    }

    private static void CopyToDisk(string from, string to)
    {
        using var source = File.OpenRead(from);
        using var copy = File.Create(to);
        source.CopyTo(copy);
        copy.Flush(flushToDisk: true);
    }

    /// <summary>Those that are still open stay until the next time.</summary>
    internal static void DeleteOldPrograms(string folder)
    {
        foreach (var old in Directory.EnumerateFiles(folder, "*" + AsideEnding))
        {
            try
            {
                File.Delete(old);
            }
            catch (Exception problem) when (problem is IOException or UnauthorizedAccessException)
            {
                // Someone has it open.
            }
        }
    }

    /// <summary>
    /// Nobody can begin a connection to this PC by way of DayDesk: for a live view the program calls out itself.
    /// With this rule Windows also doesn't ask the person at the PC whether it should allow one.
    /// </summary>
    private static void TakeNoCalls()
    {
        Firewall("delete");
        Firewall("add", "dir=in", "action=block", "profile=any", $"program={InstalledProgram}", "description=DayDesk takes no connections from outside.");
    }

    /// <summary>A Windows without its firewall has no use for the rule, so a refusal changes nothing.</summary>
    private static void Firewall(string what, params string[] how) =>
        Run("netsh.exe", ["advfirewall", "firewall", what, "rule", $"name={ServiceIdentity.DisplayName}", .. how]);

    private static void SetServiceRules()
    {
        Sc("config", ServiceIdentity.ServiceName, "start=", "auto");
        Sc("description", ServiceIdentity.ServiceName, ServiceIdentity.Description);
        Sc("failure", ServiceIdentity.ServiceName, "reset=", "86400", "actions=", "restart/5000/restart/5000/restart/5000");
        Sc("failureflag", ServiceIdentity.ServiceName, "1");
    }

    /// <summary>The list entry goes last, so a removal that fails halfway can be tried again.</summary>
    private static void DeleteProgramAndListEntry()
    {
        Clear(Folders.Program);
        using var machine = RegistryKey.OpenBaseKey(RegistryHive.LocalMachine, RegistryView.Registry64);
        machine.DeleteSubKeyTree(
            @"SYSTEM\CurrentControlSet\Services\EventLog\Application\" + ServiceIdentity.ServiceName,
            throwOnMissingSubKey: false);
        machine.DeleteSubKeyTree(InstalledProgramEntry.KeyPath, throwOnMissingSubKey: false);
    }

    /// <summary>
    /// Deletes a folder with all that is in it. What someone still has open goes at the next Windows start, so
    /// that nobody can stop a removal halfway by standing in a folder.
    /// </summary>
    internal static void Clear(string folder)
    {
        if (!Directory.Exists(folder))
        {
            return;
        }

        foreach (var file in Directory.EnumerateFiles(folder, "*", SearchOption.AllDirectories))
        {
            try
            {
                WithRetries(() => File.Delete(file), times: 6);
            }
            catch (Exception problem) when (problem is IOException or UnauthorizedAccessException)
            {
                var away = folder + "-uninstall-" + Guid.NewGuid().ToString("N");
                PrivateFolder.Create(away);
                var moved = Path.Combine(away, Path.GetFileName(file));
                File.Move(file, moved);
                DeleteAtNextStart(moved);
                DeleteAtNextStart(away);
            }
        }

        try
        {
            WithRetries(() => Directory.Delete(folder, recursive: true), times: 6);
        }
        catch (Exception problem) when (problem is IOException or UnauthorizedAccessException)
        {
            // Windows deletes them in this order, and only when they are empty.
            foreach (var inside in Directory.EnumerateDirectories(folder, "*", SearchOption.AllDirectories).OrderByDescending(d => d.Length))
            {
                DeleteAtNextStart(inside);
            }

            DeleteAtNextStart(folder);
        }
    }

    private static void AddToInstalledProgramsList(string version)
    {
        using var machine = RegistryKey.OpenBaseKey(RegistryHive.LocalMachine, RegistryView.Registry64);
        using var entry = machine.CreateSubKey(InstalledProgramEntry.KeyPath);
        foreach (var (name, value) in InstalledProgramEntry.Build(version, Folders.Program))
        {
            entry.SetValue(name, value);
        }

        entry.SetValue("EstimatedSize", (int)(new FileInfo(InstalledProgram).Length / 1024));
    }

    private static bool ServiceExists() =>
        Array.Exists(ServiceController.GetServices(), s => s.ServiceName == ServiceIdentity.ServiceName);

    private static bool IsRunning()
    {
        using var service = new ServiceController(ServiceIdentity.ServiceName);
        return service.Status == ServiceControllerStatus.Running;
    }

    private static bool HasStopped()
    {
        using var service = new ServiceController(ServiceIdentity.ServiceName);
        return service.Status == ServiceControllerStatus.Stopped;
    }

    /// <summary>A missing or damaged file proves nothing while the program itself can be asked.</summary>
    private static bool SaysItIsFree() =>
        Task.Run(async () =>
        {
            if (await RemovalPipe.ConnectAsync(TimeSpan.FromSeconds(10)).ConfigureAwait(false) is not { } pipe)
            {
                return false;
            }

            await using (pipe.ConfigureAwait(false))
            {
                return await RemovalPipe.AskAsync(new Frames(pipe), new RemovalAsk()).ConfigureAwait(false) is { Step: RemovalStep.Free };
            }
        }).GetAwaiter().GetResult();

    private static void StopService(StopReason reason)
    {
        using var service = new ServiceController(ServiceIdentity.ServiceName);
        if (service.Status == ServiceControllerStatus.Stopped)
        {
            return;
        }

        StopNote.Leave(reason);
        service.Stop();
        service.WaitForStatus(ServiceControllerStatus.Stopped, TimeSpan.FromSeconds(30));
    }

    private static void DeleteFolder(string folder)
    {
        if (File.Exists(folder))
        {
            File.Delete(folder);
        }

        WithRetries(() =>
        {
            if (Directory.Exists(folder))
            {
                Directory.Delete(folder, recursive: true);
            }
        });
    }

    /// <summary>Windows can hold a just-closed program's file for a moment.</summary>
    private static void WithRetries(Action work, int times = 20)
    {
        for (var attempt = 1; ; attempt++)
        {
            try
            {
                work();
                return;
            }
            catch (Exception problem) when (attempt < times && problem is (IOException or UnauthorizedAccessException) and not FileNotFoundException)
            {
                Thread.Sleep(500);
            }
        }
    }

    private static void Sc(params string[] arguments)
    {
        if (Run("sc.exe", arguments) is not 0 and var code)
        {
            throw new InvalidOperationException($"Windows refused the service step \"{arguments[0]}\" (code {code}).");
        }
    }

    private static int Run(string tool, string[] arguments)
    {
        var start = new ProcessStartInfo(Path.Combine(Environment.SystemDirectory, tool), arguments)
        {
            UseShellExecute = false,
            CreateNoWindow = true,
        };
        using var process = Process.Start(start)!;
        process.WaitForExit();
        return process.ExitCode;
    }

    [LibraryImport("kernel32.dll", EntryPoint = "MoveFileExW", StringMarshalling = StringMarshalling.Utf16, SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static partial bool MoveFileEx(string from, string? to, int flags);
}
