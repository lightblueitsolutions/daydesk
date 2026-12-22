using System.Net;
using System.Text;
using DayDesk.Agent.Core;
using Xunit;

namespace DayDesk.Agent.Tests;

public sealed class ProgramPartsTests : IDisposable
{
    private readonly string _folder = Directory.CreateTempSubdirectory("daydesk-test-").FullName;

    public void Dispose() => Directory.Delete(_folder, recursive: true);

    [Fact]
    public void The_store_survives_a_restart_and_its_file_shows_no_key()
    {
        var store = FileStore.Open(_folder);
        store.EnrolmentCode = StandInServer.GoodCode;
        store.DeviceKey = StandInServer.IssuedKey;
        store.Settings = new AgentSettings(3, Record: true);
        store.RunningInBoot = "boot-1";
        store.WaitingEvents.Add(new AgentEvent(Guid.NewGuid(), AgentEventKind.Tamper, DateTimeOffset.UnixEpoch));
        store.Save();

        var again = FileStore.Open(_folder);
        Assert.Equal(StandInServer.IssuedKey, again.DeviceKey);
        Assert.Null(again.EnrolmentCode);
        Assert.Equal(new AgentSettings(3, Record: true), again.Settings);
        Assert.Equal("boot-1", again.RunningInBoot);
        Assert.Equal(store.WaitingEvents, again.WaitingEvents);

        var raw = Encoding.UTF8.GetString(File.ReadAllBytes(Path.Combine(_folder, "state.dat")));
        Assert.DoesNotContain(StandInServer.IssuedKey, raw);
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
        store.DeviceKey = StandInServer.IssuedKey;
        store.Save();
        store.Save();
        File.WriteAllText(Path.Combine(_folder, "state.dat"), "damaged");

        Assert.Equal(StandInServer.IssuedKey, FileStore.Open(_folder).DeviceKey);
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
    public void A_folder_someone_else_made_is_never_accepted_as_private()
    {
        Assert.ThrowsAny<IOException>(() => PrivateFolder.Create(_folder));
    }

    [Fact]
    public void Plain_http_is_refused_unless_the_server_is_this_pc()
    {
        Assert.Throws<ArgumentException>(() => new HttpServerConnection(new Uri("http://monitor.daydesk.in")));
        new HttpServerConnection(new Uri("http://localhost:5080")).Dispose();
    }

    [Fact]
    public async Task A_refused_key_and_a_refused_code_are_told_apart()
    {
        using var server = Answering(HttpStatusCode.Unauthorized, "{}");

        await Assert.ThrowsAsync<DeviceKeyRefusedException>(() => server.CheckInAsync("k", CheckIn, CancellationToken.None));
        await Assert.ThrowsAsync<ServerRefusedException>(
            () => server.EnrolAsync(new EnrolRequest(Guid.NewGuid(), "c", "p", "w", "v"), CancellationToken.None));
    }

    [Theory]
    [InlineData(HttpStatusCode.InternalServerError, "{}")]
    [InlineData(HttpStatusCode.OK, "<html>hotel sign-in page</html>")]
    public async Task A_broken_or_unexpected_answer_counts_as_offline(HttpStatusCode status, string body)
    {
        using var server = Answering(status, body);

        await Assert.ThrowsAsync<ServerUnreachableException>(() => server.CheckInAsync("k", CheckIn, CancellationToken.None));
    }

    private static CheckInRequest CheckIn => new(0, "0.1.0", DateTimeOffset.UnixEpoch);

    private static HttpServerConnection Answering(HttpStatusCode status, string body) =>
        new(new Uri("https://stand-in.invalid"), new FixedAnswer(status, body));

    private sealed class FixedAnswer(HttpStatusCode status, string body) : HttpMessageHandler
    {
        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken) =>
            Task.FromResult(new HttpResponseMessage(status)
            {
                Content = new StringContent(body, Encoding.UTF8, "application/json"),
            });
    }
}
