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
        AssertWritten<PageLinkRequest>("pageLink", Captured);
        AssertWritten<MediaDoneRequest>("mediaDone", Captured);

        var link = Read<LinkReply>("uploadLink", "reply", Captured);
        Assert.Equal((false, "image/webp", true, true), (link.Done, link.Type, link.Picture is not null, link.Small is not null));
        Assert.True(Read<LinkReply>("uploadLink", "replyWhenItIsThere", Captured).Done);
        Assert.StartsWith("https://", Read<LinkReply>("clipLink", "reply", Captured).Clip!, StringComparison.Ordinal);
        Assert.StartsWith("https://", Read<LinkReply>("pageLink", "reply", Captured).Picture!, StringComparison.Ordinal);
        Assert.True(Read<LinkReply>("pageLink", "replyWhenItIsThere", Captured).Done);
        Assert.True(Read<MediaDoneReply>("mediaDone", "reply", Captured).Saved);
        Assert.False(Read<MediaDoneReply>("mediaDone", "replyWhenGivenUp", Captured).Saved);
        Assert.Equal(
            new AgentCommand(AgentCommand.Record, Guid.Parse("b0a4a1de-7f4e-4a0b-9a53-0c6a4c1b7e22"), Screen: 1, Seconds: 120),
            Read<AgentCommand>("record", "command", Captured));
        Assert.Equal((AgentCommand.CaptureNow, 1), Read<AgentCommand>("live", "shotCommand", Captured) is var shot ? (shot.Name, shot.Screen) : default);
    }

    [Fact]
    public void An_alert_is_read_as_the_site_writes_it()
    {
        var alert = Read<AgentCommand>("alert", "command", Captured);
        Assert.Equal((AgentCommand.Alert, "Long idle", "Idle for 40 minutes (limit 30)"), (alert.Name, alert.Title, alert.Text));
        Assert.Equal(new DateTimeOffset(2026, 12, 22, 6, 12, 0, TimeSpan.Zero), alert.At);
    }

    [Fact]
    public void What_a_profile_says_is_asked_and_read_as_the_site_does()
    {
        var all = Captured["judge"]!;
        AssertWritten<JudgeRequest>("judge", Captured);
        var reply = Read<JudgeReply>("judge", "reply", Captured);
        Assert.Equal(("5f0d6c1e8a7b4c39a1e2d3f4b5c6d7e8", 2), (reply.Version, reply.Answers!.Count));
        Assert.Equal(("Stamp Album", null, ProfileAnswer.Ask, null), (reply.Answers[0].App, reply.Answers[0].Site, reply.Answers[0].Answer, reply.Answers[0].State));
        Assert.Equal(("shop.example", ProfileAnswer.Block), (reply.Answers[1].Site, reply.Answers[1].Answer));
        Assert.Equal("waiting", all["replyAfterIt"].Deserialize<ProfileAnswer[]>(Wire.Json)![1].State);
        var rule = all["inTheSettings"].Deserialize<PcRule>(Wire.Json)!;
        Assert.Equal((PcRule.Profile, 0, new RuleDo(Block: true, Ask: true)), (rule.Type, rule.Minutes, rule.Do));
        Assert.Equal(rule.Id, reply.Answers[0].Rule);
        AssertSame(all["ruleFires"]!, all["ruleFires"].Deserialize<RuleFire[]>(Wire.Json)!);
        AssertSame(all["ruleAnswers"]!, all["ruleAnswers"].Deserialize<RuleAnswer[]>(Wire.Json)!);
        Assert.Equal(BlockResult.Ask, JsonSerializer.Deserialize<BlockResult>("\"ask\"", Wire.Json));
    }

    private static void AssertSame<T>(JsonNode asWritten, T read) =>
        Assert.True(JsonNode.DeepEquals(asWritten, JsonSerializer.SerializeToNode(read, Wire.Json)), JsonSerializer.Serialize(read, Wire.Json));

    [Fact]
    public void An_update_is_read_and_its_file_asked_for_as_the_site_says_it()
    {
        var reply = Read<CheckInReply>("checkIn", "replyWithAnUpdate");
        Assert.Equal(new AgentCommand(AgentCommand.UpdateProgram, Version: "0.2.0", Sha256: new string('a', 64)), Assert.Single(reply.Commands!));

        AssertWritten<UpdateLinkRequest>("updateLink");
        var link = Read<UpdateLinkReply>("updateLink", "reply");
        Assert.Equal((true, 169_000_000), (link.File!.StartsWith("https://", StringComparison.Ordinal), link.Bytes));
        Assert.Null(Read<UpdateLinkReply>("updateLink", "replyWhenThereIsNoFile").File);
    }

    [Fact]
    public void A_stop_says_how_only_when_the_program_was_held_back()
    {
        var stopped = new AgentEvent(Guid.NewGuid(), AgentEventKind.Tamper, DateTimeOffset.UnixEpoch);
        Assert.Null(JsonSerializer.SerializeToNode(stopped, Wire.Json)!["how"]);
        Assert.Equal("blocked", JsonSerializer.SerializeToNode(stopped with { How = TamperHow.Blocked }, Wire.Json)!["how"]!.GetValue<string>());
    }

    [Fact]
    public void A_live_view_is_asked_for_and_answered_as_the_site_reads_it()
    {
        AssertWritten<LiveAnswer>("liveAnswer", Captured);
        AssertWritten<LivePicturesRequest>("livePictures", Captured);
        var without = Captured["liveAnswer"]!["requestWithoutVideo"]!;
        Assert.True(JsonNode.DeepEquals(without, JsonSerializer.SerializeToNode(without.Deserialize<LiveAnswer>(Wire.Json), Wire.Json)));
        Assert.Equal(LiveRefusal.NoVideo, without.Deserialize<LiveAnswer>(Wire.Json)!.Refused);

        Assert.True(Read<LiveReply>("liveAnswer", "reply", Captured).GoOn);
        Assert.False(Read<LiveReply>("liveAnswer", "replyWhenItHasEnded", Captured).GoOn);
        var places = Read<LivePicturesReply>("livePictures", "reply", Captured);
        Assert.Equal((true, "image/webp", 1), (places.GoOn, places.Type, Assert.Single(places.Places!).Screen));
        Assert.False(Read<LivePicturesReply>("livePictures", "replyWhenItHasEnded", Captured).GoOn);

        var video = Read<AgentCommand>("live", "videoCommand", Captured);
        Assert.Equal((AgentCommand.LiveStart, true, 1, 297, false, 1), (video.Name, video.Video, video.Screen, video.Seconds, video.Sound, video.OfferNo));
        Assert.StartsWith("v=0", video.Offer!, StringComparison.Ordinal);
        Assert.Empty(video.Servers!);
        Assert.False(Read<AgentCommand>("live", "picturesCommand", Captured).Video);
    }

    [Fact]
    public void A_removal_is_asked_for_and_ended_as_the_site_reads_it()
    {
        AssertWritten<UninstallRequest>("uninstallRequest", Captured);
        AssertWritten<UninstallCode>("uninstallCode", Captured);
        AssertWritten<UninstallDone>("uninstallDone", Captured);
        var offline = Captured["uninstallRequest"]!["requestAboutAnOfflineTry"]!;
        Assert.True(JsonNode.DeepEquals(offline, JsonSerializer.SerializeToNode(offline.Deserialize<UninstallRequest>(Wire.Json), Wire.Json)));

        Assert.Equal(new UninstallReply(UninstallState.CodeSent, 4), Read<UninstallReply>("uninstallRequest", "replyWhenACodeWasSent", Captured));
        Assert.Equal(new UninstallReply(UninstallState.Refused, 3), Read<UninstallReply>("uninstallRequest", "replyWhenRefused", Captured));
        Assert.Equal(new UninstallReply(UninstallState.TooMany, WaitSeconds: 3600), Read<UninstallReply>("uninstallRequest", "replyWhenTooMany", Captured));
        Assert.Equal(UninstallState.Approved, Read<UninstallReply>("uninstallRequest", "replyWhenApprovedAlready", Captured).State);
        Assert.Equal(new UninstallReply(UninstallState.Refused, 3, 2), Read<UninstallReply>("uninstallCode", "replyWhenWrong", Captured));
        Assert.Equal(AgentCommand.Uninstall, Read<AgentCommand>("uninstall", "command", Captured).Name);
        Assert.True(Read<UninstallDoneReply>("uninstallDone", "reply", Captured).Done);
    }

    /// <summary>The password works for the relay for 10 minutes, so it must not reach a log.</summary>
    [Fact]
    public void The_password_for_the_relay_is_read_and_never_written_out()
    {
        var server = JsonSerializer.Deserialize<RelayServer>("""{"urls":["turn:relay.example:3478"],"username":"made-up-name","credential":"made-up-word"}""", Wire.Json)!;

        Assert.Equal(("turn:relay.example:3478", "made-up-name", "made-up-word"), (server.Urls[0], server.Username, server.Credential));
        Assert.DoesNotContain("made-up", server.ToString(), StringComparison.Ordinal);
    }

    [Fact]
    public void The_way_to_be_woken_is_read_and_never_written_out()
    {
        var reply = Read<CheckInReply>("checkIn", "reply");

        Assert.StartsWith("wss://", reply.WakeAddress!, StringComparison.Ordinal);
        Assert.Equal(64, reply.WakeChannel!.Length);
        Assert.DoesNotContain(reply.WakeChannel, reply.ToString(), StringComparison.Ordinal);
    }

    [Fact]
    public void The_settings_of_a_pc_that_is_set_up_are_read()
    {
        var settings = Read<CheckInReply>("checkIn", "reply", Captured).Settings!;

        Assert.Equal((2, true, "Entrance Test", 2, true), (settings.Version, settings.Record, settings.Company, settings.NoticeVersion, settings.WholePcSignals));
        Assert.Equal(5, settings.IdleAfterMinutes);
        Assert.Null(settings.Owner);
        var withPrivateAccounts = Read<AgentSettings>("checkIn", "settingsWithPrivateAccounts");
        Assert.Equal((true, false, "company"), (withPrivateAccounts.Record, withPrivateAccounts.WholePcSignals, withPrivateAccounts.Owner));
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
