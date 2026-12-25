using System.Diagnostics;
using System.Globalization;
using System.ServiceProcess;
using DayDesk.Agent.Core;
using DayDesk.Agent.Watching;
using Microsoft.Win32;

namespace DayDesk.Agent;

/// <summary>Installs and removes the program. The same file is the installer and the program.</summary>
internal static class Installer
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

    /// <summary>Answers with what the person should read when it is done.</summary>
    public static string Install(string? code, string? server)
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
            return InstallWords.Joins;
        }

        RefuseToMove(FileStore.Open(Folders.Data), server);
        StopService(StopReason.Update);
        InstallEnd end;
        string? company;
        try
        {
            (end, company) = CopyProgramAndSettings(code, server);
            SetServiceRules();
        }
        finally
        {
            // Whatever went wrong above, a PC that was monitored must not be left without the program.
            Sc("start", ServiceIdentity.ServiceName);
        }

        return end switch
        {
            InstallEnd.Stays => InstallWords.StaysWith(company, Version),
            InstallEnd.Leaves => InstallWords.Leaves,
            InstallEnd.Joins => InstallWords.Joins,
            InstallEnd.Waits => InstallWords.Waits,
            _ => throw new InvalidOperationException(InstallWords.NoCompany),
        };
    }

    /// <summary>
    /// Called by the service itself, with a file whose fingerprint is right. The new version puts itself in this one's
    /// place. It begins from Program Files, where only administrators can write.
    /// </summary>
    public static void StartUpdate(string file, string version)
    {
        foreach (var earlier in UpdateFolders())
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

    private static string[] UpdateFolders() =>
        Directory.GetDirectories(Path.GetDirectoryName(Folders.Program)!, Path.GetFileName(Folders.Program) + "-update-*");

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

        // Said first, and taken back when it works: whatever ends this in the middle, it isn't tried again without end.
        UpdateNotes.Failed(Folders.Updates, version, DateTimeOffset.UtcNow);
        var here = Path.GetDirectoryName(Environment.ProcessPath)!;
        var program = new Exchange(InstalledProgram, Path.Combine(here, "before.exe"));
        var pictures = new Exchange(PictureLibrary.PathIn(Folders.Program), Path.Combine(here, "before.dll"));
        var isStopped = false;
        var works = false;
        HashSet<Guid>? eventsBefore = null;
        try
        {
            if (Version != version)
            {
                // Installed all the same, the site would tell this PC to update again, without end.
                throw new InvalidOperationException($"The file of version {version} is of version {Version}.");
            }

            UpdateNotes.ForgetArrival(Folders.Updates);
            using (var library = PictureLibrary.Inside())
            using (var self = File.OpenRead(Environment.ProcessPath!))
            {
                pictures.Prepare(library);
                program.Prepare(self);
            }

            // After those two, because Windows goes by the order.
            DeleteThisCopyAtNextStart();

            // From here until the start it is only a moment.
            isStopped = true;
            StopService(StopReason.Update);
            var store = FileStore.Open(Folders.Data);
            eventsBefore = [.. store.WaitingEvents.Select(e => e.Id)];
            pictures.Do();
            program.Do();
            Sc("start", ServiceIdentity.ServiceName);
            SetServiceRules();
            TakeNoCalls();
            AddToInstalledProgramsList(Version);
            works = Works(version, new Uri(store.Server ?? Folders.DefaultServer));
        }
        catch (Exception problem)
        {
            // Nobody sees this copy, so only the log can tell.
            Log.Write($"The update to {version} went wrong: {problem.GetType().Name} {problem.Message}");
        }

        if (works)
        {
            Quietly(() => UpdateNotes.ForgetFailure(Folders.Updates));
            Quietly(pictures.Settle);
            Quietly(program.Settle);
        }
        else if (isStopped)
        {
            Log.Write($"Version {version} doesn't work here, so the one before comes back");
            PutBack(program, pictures, eventsBefore);
        }
        else
        {
            Quietly(pictures.Undo);
            Quietly(program.Undo);
        }

        // Once more, because Windows deletes a folder only after all that is in it.
        DeleteThisCopyAtNextStart();
    }

    private static bool Works(string version, Uri server)
    {
        var watch = new UpdateWatch();
        while (true)
        {
            Thread.Sleep(TimeSpan.FromSeconds(1));
            if (!ServiceExists() || VersionOf(InstalledProgram) != version)
            {
                // It was removed meanwhile, or an administrator installed another one by hand.
                return true;
            }

            if (watch.Look(!HasStopped(), UpdateNotes.HasArrived(Folders.Updates, version), () => Answers(server)) is { } works)
            {
                return works;
            }
        }
    }

    /// <summary>The site refuses a key that nobody has only when it could look for it, so its database is there too.</summary>
    private static bool Answers(Uri server)
    {
        try
        {
            using var connection = new HttpServerConnection(server);
            Task.Run(() => connection.CheckInAsync("none", new CheckInRequest(0, "0.0.0", DateTimeOffset.UtcNow), CancellationToken.None)).GetAwaiter().GetResult();
            return true;
        }
        catch (DeviceKeyRefusedException)
        {
            return true;
        }
        catch (Exception problem) when (problem is ServerUnreachableException or ServerBusyException)
        {
            return false;
        }
    }

    /// <summary>Whatever fails here, the program is started at the end. What couldn't be put back is put back when Windows starts again.</summary>
    private static void PutBack(Exchange program, Exchange pictures, HashSet<Guid>? eventsBefore)
    {
        Quietly(EndProgram);
        Quietly(pictures.Undo);
        Quietly(program.Undo);
        Quietly(() =>
        {
            if (eventsBefore is not null)
            {
                // The version before says it once, when it starts. The site counts it against the version that failed.
                var store = FileStore.Open(Folders.Data);
                store.WaitingEvents.RemoveAll(e => e.Kind == AgentEventKind.Tamper && !eventsBefore.Contains(e.Id));
                store.RunningInBoot = AgentService.BootId();
                store.Save();
            }
        });
        Quietly(() => AddToInstalledProgramsList(VersionOf(InstalledProgram)));
        Quietly(SetServiceRules);
        StartAgain();
    }

    private static void Quietly(Action work)
    {
        try
        {
            work();
        }
        catch (Exception problem)
        {
            Log.Write($"A step of the update failed: {problem.GetType().Name} {problem.Message}");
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
        catch (Exception problem) when (problem is InvalidOperationException or System.ServiceProcess.TimeoutException or IOException or UnauthorizedAccessException)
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

    private static string VersionOf(string program) =>
        System.Version.TryParse(FileVersionInfo.GetVersionInfo(program).FileVersion, out var version) ? version.ToString(3) : "0.0.0";

    /// <summary>When Windows put the version before back at its start, the list still names the other one.</summary>
    public static void ShowVersion()
    {
        using var machine = RegistryKey.OpenBaseKey(RegistryHive.LocalMachine, RegistryView.Registry64);
        using var entry = machine.OpenSubKey(InstalledProgramEntry.KeyPath);
        if (entry?.GetValue("DisplayVersion") is string shown && shown != Version)
        {
            AddToInstalledProgramsList(Version);
        }
    }

    /// <summary>Whoever could send the program elsewhere could answer in the site's place, and end the monitoring unseen.</summary>
    private static void RefuseToMove(FileStore store, string? server)
    {
        if (!MayMove(store.KeyRefused ? null : store.DeviceKey, store.Server ?? Folders.DefaultServer, server))
        {
            throw new InvalidOperationException("This computer already belongs to a company, so the address of DayDesk can't be changed.");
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

    private static void DeleteAtNextStart(string path) => Exchange.AtNextStart(path, null);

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

    /// <summary>Answers with what became of the PC's company, and that company's name where it is known.</summary>
    private static (InstallEnd End, string? Company) CopyProgramAndSettings(string? code, string? server)
    {
        // Once more: a file that was missing or damaged is written again by the program when it stops.
        var store = FileStore.Open(Folders.Data);
        RefuseToMove(store, server);

        Directory.CreateDirectory(Folders.Program);
        PictureLibrary.LayBeside(Folders.Program);
        ReplaceProgram(Environment.ProcessPath!, InstalledProgram);

        store.Server = server ?? store.Server ?? Folders.DefaultServer;
        var end = TakeCode(store, code);
        if (end == InstallEnd.Joins && code is not null)
        {
            DeleteFolder(Folders.Waiting);
            DeleteFolder(Folders.Pictures);
        }

        store.Save();
        TakeNoCalls();
        AddToInstalledProgramsList(Version);
        return (end, store.Settings?.Company);
    }

    /// <summary>
    /// A PC of a company stays with it, whosever installer this is. One whose key was cancelled or is lost joins again
    /// with the new code.
    /// </summary>
    internal static InstallEnd TakeCode(FileStore store, string? code)
    {
        var end = Joining.With(store, store.EnrolmentCode, code);
        if (end == InstallEnd.Joins && code is not null)
        {
            AgentLoop.PrepareToJoinAgain(store);
            store.EnrolmentCode = code;
        }

        return end;
    }

    /// <summary>
    /// Windows doesn't let go of a program that someone has open, but it lets it be renamed. So the old
    /// one steps aside, and goes when nobody uses it any more. The new one is complete on the disk before that.
    /// </summary>
    internal static void ReplaceProgram(string from, string to)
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

            var aside = $"{to}.{Guid.NewGuid():N}{AsideEnding}";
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

    internal static void CopyToDisk(string from, string to)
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
        foreach (var update in UpdateFolders())
        {
            Clear(update);
        }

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
    internal static void WithRetries(Action work, int times = 20)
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
}
