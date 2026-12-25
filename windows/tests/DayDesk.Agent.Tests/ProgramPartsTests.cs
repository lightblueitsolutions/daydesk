using System.Text;
using DayDesk.Agent.Core;
using Xunit;

namespace DayDesk.Agent.Tests;

public sealed class ProgramPartsTests : IDisposable
{
    private const string IssuedKey = "demo-device-key-not-real";
    private readonly string _folder = Directory.CreateTempSubdirectory("daydesk-test-").FullName;

    public void Dispose() => Directory.Delete(_folder, recursive: true);

    [Fact]
    public void The_store_survives_a_restart_and_its_file_shows_no_key()
    {
        var store = FileStore.Open(_folder);
        store.EnrolmentCode = "DEMO-ENROL-CODE";
        store.DeviceKey = IssuedKey;
        store.Settings = new AgentSettings(3, Record: true);
        store.RunningInBoot = "boot-1";
        store.WaitingEvents.Add(new AgentEvent(Guid.NewGuid(), AgentEventKind.Tamper, DateTimeOffset.UnixEpoch));
        store.Save();

        var again = FileStore.Open(_folder);
        Assert.Equal(IssuedKey, again.DeviceKey);
        Assert.Null(again.EnrolmentCode);
        Assert.Equal(new AgentSettings(3, Record: true), again.Settings);
        Assert.Equal("boot-1", again.RunningInBoot);
        Assert.Equal(store.WaitingEvents, again.WaitingEvents);

        var raw = Encoding.UTF8.GetString(File.ReadAllBytes(Path.Combine(_folder, "state.dat")));
        Assert.DoesNotContain(IssuedKey, raw);
    }

    [Theory]
    [InlineData(@"C:\Downloads\DayDeskSetup-DEMO123.exe", "DEMO123")]
    [InlineData(@"C:\Downloads\DayDeskSetup-DEMO123 (1).exe", "DEMO123")]
    [InlineData(@"C:\Downloads\DayDeskSetup-DEMO-123(1).exe", "DEMO-123")]
    [InlineData(@"C:\Downloads\DayDeskSetup-.exe", null)]
    [InlineData(@"C:\Program Files\DayDesk\DayDeskDeviceManager.exe", null)]
    public void The_company_code_is_read_from_the_installer_name(string path, string? code)
    {
        Assert.Equal(code, Installer.CodeFromFileName(path));
    }

    [Fact]
    public void A_damaged_store_falls_back_to_the_copy_before_it()
    {
        var store = FileStore.Open(_folder);
        store.DeviceKey = IssuedKey;
        store.Save();
        store.Save();
        File.WriteAllText(Path.Combine(_folder, "state.dat"), "damaged");

        Assert.Equal(IssuedKey, FileStore.Open(_folder).DeviceKey);
    }

    [Fact]
    public void A_store_damaged_beyond_repair_starts_empty_instead_of_failing()
    {
        File.WriteAllText(Path.Combine(_folder, "state.dat"), "damaged");
        File.WriteAllText(Path.Combine(_folder, "state.dat.previous"), "damaged");

        var store = FileStore.Open(_folder);
        Assert.Null(store.DeviceKey);
        store.Save();
        Assert.Null(FileStore.Open(_folder).DeviceKey);
    }

    [Fact]
    public void An_installer_of_another_company_changes_nothing_on_a_pc_that_has_one()
    {
        var store = FileStore.Open(_folder);
        store.DeviceKey = IssuedKey;
        store.Settings = new AgentSettings(3, Record: true, Company: "Demo Exports");
        store.Save();

        Assert.Equal(InstallEnd.Stays, Installer.TakeCode(store, "OTHER-COMPANY"));
        store.Save();

        var after = FileStore.Open(_folder);
        Assert.Equal(IssuedKey, after.DeviceKey);
        Assert.Equal("Demo Exports", after.Settings?.Company);
        Assert.Null(after.EnrolmentCode);
    }

    [Fact]
    public void One_damaged_file_does_not_hand_a_pc_to_another_company()
    {
        var store = FileStore.Open(_folder);
        store.DeviceKey = IssuedKey;
        store.Save();
        store.Save();
        File.WriteAllText(Path.Combine(_folder, "state.dat"), "damaged");

        var opened = FileStore.Open(_folder);
        Assert.Equal(InstallEnd.Stays, Installer.TakeCode(opened, "OTHER-COMPANY"));
        Assert.Equal(IssuedKey, opened.DeviceKey);
    }

    /// <summary>The next company gets nothing of the one before: no key, no settings, no confirmed notice.</summary>
    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public void A_pc_whose_key_is_lost_or_cancelled_begins_anew_with_the_code_of_the_installer(bool isCancelled)
    {
        var store = FileStore.Open(_folder);
        store.DeviceKey = isCancelled ? IssuedKey : null;
        store.KeyRefused = isCancelled;
        store.Settings = new AgentSettings(3, Record: true, Company: "Demo Exports");
        store.NoticesConfirmed["account"] = new NoticeRead(2, IsOwnPc: false);

        Assert.Equal(InstallEnd.Joins, Installer.TakeCode(store, "NEW-CODE"));
        Assert.Equal("NEW-CODE", store.EnrolmentCode);
        Assert.Null(store.DeviceKey);
        Assert.False(store.KeyRefused);
        Assert.Null(store.Settings);
        Assert.Empty(store.NoticesConfirmed);
    }

    [Fact]
    public void Without_a_code_a_pc_of_no_company_is_not_said_to_be_installed()
    {
        var store = FileStore.Open(_folder);
        Assert.Equal(InstallEnd.NoCompany, Installer.TakeCode(store, null));
        store.EnrolmentCode = "WAITS-FOR-INTERNET";
        Assert.Equal(InstallEnd.Waits, Installer.TakeCode(store, null));
        Assert.Equal("WAITS-FOR-INTERNET", store.EnrolmentCode);
    }

    [Fact]
    public void A_folder_someone_else_made_is_never_accepted_as_private()
    {
        Assert.ThrowsAny<IOException>(() => PrivateFolder.Create(_folder));
    }
}
