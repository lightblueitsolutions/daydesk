using System.Text.Json;
using System.Text.Json.Nodes;
using DayDesk.Agent.Core;
using Xunit;

namespace DayDesk.Agent.Tests;

/// <summary>The site's tests read the same file, so the two sides can't drift apart.</summary>
public sealed class MessagesTests
{
    private static readonly JsonNode Messages =
        JsonNode.Parse(File.ReadAllText(Path.Combine(AppContext.BaseDirectory, "messages.json")))!;

    [Fact]
    public void Requests_are_written_as_the_site_reads_them()
    {
        AssertWritten<EnrolRequest>("enrol");
        AssertWritten<CheckInRequest>("checkIn");
        AssertWritten<EventBatch>("uploadBatch");
    }

    [Fact]
    public void Replies_are_read_as_the_site_writes_them()
    {
        Assert.Equal("demo-device-key", Read<EnrolReply>("enrol", "reply").DeviceKey);

        var checkIn = Read<CheckInReply>("checkIn", "reply");
        Assert.Equal(new DateTimeOffset(2026, 12, 22, 6, 10, 0, TimeSpan.Zero), checkIn.ServerTime, TimeSpan.FromSeconds(1));
        Assert.Equal(new AgentSettings(1, Record: false), checkIn.Settings);
        Assert.Null(Read<CheckInReply>("checkIn", "replyWhenNothingChanged").Settings);

        var refused = Read<UploadReply>("uploadBatch", "reply").Refused;
        Assert.Equal([Guid.Parse("c2a7a2de-3a0e-4b57-9a3c-7a4c2f0e9d12")], refused);
    }

    private static T Read<T>(string name, string part) => Messages[name]![part].Deserialize<T>(HttpServerConnection.Json)!;

    /// <summary>Reads the example into the program's own type and writes it again. A name that differs would be lost.</summary>
    private static void AssertWritten<T>(string name)
    {
        var written = JsonSerializer.SerializeToNode(Read<T>(name, "request"), HttpServerConnection.Json);
        Assert.True(JsonNode.DeepEquals(Messages[name]!["request"], written), $"{name}: {written}");
    }
}
