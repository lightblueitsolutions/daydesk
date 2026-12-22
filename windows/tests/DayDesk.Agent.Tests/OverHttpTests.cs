using System.Diagnostics;
using System.Net.Sockets;
using System.Text.Json.Nodes;
using DayDesk.Agent.Core;
using Xunit;

namespace DayDesk.Agent.Tests;

/// <summary>The real store and connection against the stand-in server, over real HTTP.</summary>
public sealed class OverHttpTests : IDisposable
{
    private const int Port = 5081;
    private readonly string _folder = Directory.CreateTempSubdirectory("daydesk-test-").FullName;
    private readonly Process _server;

    public OverHttpTests()
    {
        var program = Path.Combine(AppContext.BaseDirectory, "StandInServer.exe");
        _server = Process.Start(new ProcessStartInfo(program, [$"{Port}", ServerLog, "12"]) { UseShellExecute = false, CreateNoWindow = true })!;
    }

    private string ServerLog => Path.Combine(_folder, "server.jsonl");

    public void Dispose()
    {
        _server.Kill();
        _server.WaitForExit();
        _server.Dispose();
        Directory.Delete(_folder, recursive: true);
    }

    [Fact]
    public async Task Joins_checks_in_and_reports_a_kill_with_server_time()
    {
        await WaitForServerAsync();
        using var connection = new HttpServerConnection(new Uri($"http://localhost:{Port}"));

        var first = NewAgent(connection);
        first.Started();
        Assert.Equal(TimeSpan.FromMinutes(1), await first.RunOnceAsync(CancellationToken.None));
        Assert.True(first.Clock.IsFlagged);

        var afterKill = NewAgent(connection);
        afterKill.Started();
        await afterKill.RunOnceAsync(CancellationToken.None);

        var lines = File.ReadAllLines(ServerLog).Select(l => JsonNode.Parse(l)!).ToList();
        Assert.All(lines, l => Assert.True((bool)l["allowed"]!));
        Assert.Equal(
            ["/api/device/enrol", "/api/device/check-in", "/api/device/check-in", "/api/device/upload-batch"],
            lines.Select(l => (string)l["path"]!));

        var sent = lines[^1]["body"]!["events"]![0]!;
        Assert.Equal("tamper", (string)sent["kind"]!);
        var behind = DateTimeOffset.UtcNow - DateTimeOffset.Parse((string)sent["at"]!, System.Globalization.CultureInfo.InvariantCulture);
        Assert.InRange(behind.TotalMinutes, 11.9, 12.5);
        Assert.Empty(FileStore.Open(_folder).WaitingEvents);
    }

    private AgentLoop NewAgent(IServerConnection connection) => new(
        connection,
        FileStore.Open(_folder),
        TimeProvider.System,
        new PcFacts("DEMO-PC-01", "10.0.19045", "0.1.0"),
        "DEMO-ENROL-CODE");

    private static async Task WaitForServerAsync()
    {
        for (var attempt = 1; ; attempt++)
        {
            try
            {
                using var client = new TcpClient();
                await client.ConnectAsync("localhost", Port);
                return;
            }
            catch (SocketException) when (attempt < 50)
            {
                await Task.Delay(200);
            }
        }
    }
}
