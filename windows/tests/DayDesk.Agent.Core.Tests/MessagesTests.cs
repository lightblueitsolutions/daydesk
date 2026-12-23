using System.Text.Json;
using System.Text.Json.Nodes;
using DayDesk.Agent.Core;
using Xunit;

namespace DayDesk.Agent.Tests;

/// <summary>The site's tests read the same file, so the two sides can't drift apart.</summary>
public sealed class MessagesTests
{
    // Read afresh at each mention, so that no test can change what another one reads.
    private static JsonNode Messages => Open("messages.json");

    private static JsonNode Captured => Open("captured-data.json");

    [Fact]
    public void Requests_are_written_as_the_site_reads_them()
    {
        AssertWritten<EnrolRequest>("enrol");
        AssertWritten<CheckInRequest>("checkIn");
        AssertWritten<UploadBatch>("uploadBatch");
    }

    /// <summary>The examples say themselves which parts the program doesn't send yet.</summary>
    [Fact]
    public void A_pc_that_is_set_up_writes_what_the_site_reads()
    {
        AssertWritten<CheckInRequest>("checkIn", Captured);
        AssertWritten<UploadBatch>("uploadBatch", Captured, without: Captured["notInTheProgramYet"]!["uploadBatch"].Deserialize<string[]>()!);
    }

    [Fact]
    public void Pictures_and_clips_are_asked_for_and_sent_as_the_site_reads_them()
    {
        AssertWritten<UploadLinkRequest>("uploadLink", Captured);
        AssertWritten<ClipLinkRequest>("clipLink", Captured);
        AssertWritten<MediaDoneRequest>("mediaDone", Captured);

        var link = Read<LinkReply>("uploadLink", "reply", Captured);
        Assert.Equal((false, "image/webp", true, true), (link.Done, link.Type, link.Picture is not null, link.Small is not null));
        Assert.True(Read<LinkReply>("uploadLink", "replyWhenItIsThere", Captured).Done);
        Assert.StartsWith("https://", Read<LinkReply>("clipLink", "reply", Captured).Clip!, StringComparison.Ordinal);
        Assert.True(Read<MediaDoneReply>("mediaDone", "reply", Captured).Saved);
        Assert.False(Read<MediaDoneReply>("mediaDone", "replyWhenGivenUp", Captured).Saved);
        Assert.Equal(
            new AgentCommand(AgentCommand.Record, Guid.Parse("b0a4a1de-7f4e-4a0b-9a53-0c6a4c1b7e22"), Screen: 1, Seconds: 120),
            Read<AgentCommand>("record", "command", Captured));
        Assert.Equal((AgentCommand.CaptureNow, 1), Read<AgentCommand>("live", "shotCommand", Captured) is var shot ? (shot.Name, shot.Screen) : default);
    }

    [Fact]
    public void The_settings_of_a_pc_that_is_set_up_are_read()
    {
        var settings = Read<CheckInReply>("checkIn", "reply", Captured).Settings!;

        Assert.Equal((2, true, "Entrance Test", 1, true), (settings.Version, settings.Record, settings.Company, settings.NoticeVersion, settings.WholePcSignals));
        Assert.Equal(new AccountRules(Record: true, AccountMode.Background, Screenshots: new ScreenshotRules(15, Blur: false)), settings.OtherAccounts);
        var named = JsonSerializer.Deserialize<NamedAccountRules>(
            """{"name":"asha","fingerprint":null,"record":true,"mode":"interactive","privateTime":true,"screenshots":null}""", Wire.Json);
        Assert.Equal(new NamedAccountRules("asha", null, Record: true, AccountMode.Interactive, PrivateTime: true), named);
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

    private static JsonNode Open(string file) => JsonNode.Parse(File.ReadAllText(Path.Combine(AppContext.BaseDirectory, file)))!;

    private static T Read<T>(string name, string part, JsonNode? from = null) => (from ?? Messages)[name]![part].Deserialize<T>(Wire.Json)!;

    /// <summary>Reads the example into the program's own type and writes it again. A name that differs would be lost.</summary>
    private static void AssertWritten<T>(string name, JsonNode? from = null, params string[] without)
    {
        var example = (from ?? Messages)[name]!["request"]!.AsObject();
        foreach (var part in without)
        {
            Assert.True(example.Remove(part), part);
        }

        var written = JsonSerializer.SerializeToNode(example.Deserialize<T>(Wire.Json), Wire.Json);
        Assert.True(JsonNode.DeepEquals(example, written), $"{name}\nexample: {example}\nwritten: {written}");
    }
}
