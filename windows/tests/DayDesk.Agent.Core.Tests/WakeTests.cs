using System.Net;
using System.Net.WebSockets;
using System.Text;
using System.Text.Json.Nodes;
using DayDesk.Agent.Core;
using Xunit;

namespace DayDesk.Agent.Tests;

/// <summary>M6: the channel on which a PC hears "check in now", against a stand-in for Supabase Realtime.</summary>
public sealed class WakeTests : IAsyncDisposable
{
    private readonly StandInRealtime _realtime = new();
    private readonly CancellationTokenSource _stop = new();
    private Task _listening = Task.CompletedTask;
    private WakeChannel? _where;
    private int _woken;

    public async ValueTask DisposeAsync()
    {
        await _stop.CancelAsync();
        await _listening;
        _realtime.Dispose();
        _stop.Dispose();
    }

    /// <param name="heartbeat">
    /// In milliseconds. A line that is silent for 2.5 of them is given up, and a busy machine can stand still for a second. So only
    /// what is about heartbeats asks for short ones; the rest has the program's own 25 seconds.
    /// </param>
    private void Listen(int heartbeat = 25_000)
    {
        _where = new WakeChannel(_realtime.Address, "a-long-random-name");
        var listener = new WakeListener(() => _where, () => Interlocked.Increment(ref _woken))
        {
            HeartbeatEvery = TimeSpan.FromMilliseconds(heartbeat),
            LookEvery = TimeSpan.FromMilliseconds(20),
            FirstRetry = TimeSpan.FromMilliseconds(30),
        };
        _listening = Task.Run(() => listener.RunAsync(_stop.Token));
    }

    private static async Task Until(Func<bool> isSo)
    {
        for (var i = 0; i < 500 && !isSo(); i++)
        {
            await Task.Delay(20);
        }

        Assert.True(isSo());
    }

    private static string Broadcast(string channel, string happened) => new JsonObject
    {
        ["topic"] = $"realtime:{channel}",
        ["event"] = "broadcast",
        ["payload"] = new JsonObject { ["event"] = happened, ["type"] = "broadcast", ["payload"] = new JsonObject() },
        ["ref"] = null,
    }.ToJsonString();

    [Fact]
    public async Task It_joins_its_own_public_channel_and_wakes_the_program_at_each_call()
    {
        Listen();
        await Until(() => _realtime.Joined.Count == 1);
        var join = _realtime.Joined[0];
        Assert.Equal("realtime:a-long-random-name", (string?)join["topic"]);
        Assert.False((bool)join["payload"]!["config"]!["private"]!);
        Assert.Contains("apikey=made-up&vsn=1.0.0", _realtime.Queries[0], StringComparison.Ordinal);

        // What was asked before it could hear is covered by a check-in too.
        await Until(() => _woken == 1);
        await _realtime.Say(Broadcast("a-long-random-name", "check-in"));
        await Until(() => _woken == 2);
        await _realtime.Say(Broadcast("a-long-random-name", "check-in"));
        await Until(() => _woken == 3);
    }

    [Fact]
    public async Task Anything_else_on_the_channel_does_nothing()
    {
        Listen();
        await Until(() => _woken == 1);
        await _realtime.Say(Broadcast("a-long-random-name", "remove-everything"));
        await _realtime.Say("not json");
        await _realtime.Say("[]");
        await _realtime.Say("""{"event":"broadcast","payload":"check-in"}""");
        await _realtime.Say("""{"event":7}""");
        await _realtime.Say(new string('x', 300_000));
        await _realtime.Say(Broadcast("a-long-random-name", "check-in"));

        // The last one is heard, so those before it did no harm and nothing more.
        await Until(() => _woken == 2);
        Assert.Single(_realtime.Joined);
    }

    [Fact]
    public async Task It_keeps_the_line_open_and_takes_a_new_one_when_it_breaks()
    {
        Listen(heartbeat: 1_000);
        await Until(() => _realtime.Heartbeats >= 2);
        await _realtime.HangUp();
        await Until(() => _realtime.Joined.Count == 2);
        await Until(() => _woken == 2);
    }

    [Fact]
    public async Task A_line_that_has_gone_silent_is_given_up()
    {
        _realtime.AnswersHeartbeats = false;
        Listen(heartbeat: 200);
        await Until(() => _realtime.Joined.Count >= 2);
    }

    [Fact]
    public async Task A_refused_channel_is_tried_again_and_does_not_wake()
    {
        _realtime.Refuses = true;
        Listen();
        await Until(() => _realtime.Joined.Count >= 3);
        Assert.Equal(0, _woken);
    }

    [Fact]
    public async Task A_new_name_is_followed_and_none_at_all_ends_the_line()
    {
        Listen();
        await Until(() => _realtime.Joined.Count == 1);
        _where = _where! with { Name = "another-name" };
        await Until(() => _realtime.Joined.Count == 2);
        Assert.Equal("realtime:another-name", (string?)_realtime.Joined[1]["topic"]);

        _where = null;
        await Until(() => _realtime.IsAlone);
    }

    [Theory]
    [InlineData("ws://wake.example/realtime/v1/websocket?apikey=a", "name")]
    [InlineData("https://wake.example/", "name")]
    [InlineData("nonsense", "name")]
    [InlineData(null, "name")]
    [InlineData("wss://wake.example/realtime/v1/websocket?apikey=a", null)]
    [InlineData("wss://wake.example/realtime/v1/websocket?apikey=a", "")]
    public void Only_a_safe_line_is_used(string? address, string? name) => Assert.Null(WakeChannel.From(address, name));

    [Fact]
    public void A_line_over_https_is_used() =>
        Assert.Equal("name", WakeChannel.From("wss://wake.example/realtime/v1/websocket?apikey=a", "name")!.Name);

    /// <summary>Speaks as Realtime does: a join is answered, and so is each heartbeat.</summary>
    private sealed class StandInRealtime : IDisposable
    {
        private readonly HttpListener _http;
        private WebSocket? _line;

        public StandInRealtime()
        {
            for (var port = Random.Shared.Next(20_000, 60_000); ; port++)
            {
                // One that couldn't start is of no use any more.
                _http = new HttpListener();
                try
                {
                    _http.Prefixes.Add($"http://localhost:{port}/");
                    _http.Start();
                    Address = new Uri($"ws://localhost:{port}/realtime/v1/websocket?apikey=made-up");
                    break;
                }
                catch (HttpListenerException)
                {
                    // Taken.
                }
            }

            _ = Task.Run(ServeAsync);
        }

        public Uri Address { get; }

        public bool Refuses { get; set; }

        public bool AnswersHeartbeats { get; set; } = true;

        public int Heartbeats { get; private set; }

        public List<JsonNode> Joined { get; } = [];

        public List<string> Queries { get; } = [];

        public bool IsAlone => _line?.State is not WebSocketState.Open;

        public Task Say(string text) =>
            _line!.SendAsync(Encoding.UTF8.GetBytes(text), WebSocketMessageType.Text, endOfMessage: true, CancellationToken.None);

        public Task HangUp()
        {
            _line!.Abort();
            return Task.CompletedTask;
        }

        public void Dispose() => _http.Close();

        private async Task ServeAsync()
        {
            while (_http.IsListening)
            {
                try
                {
                    var context = await _http.GetContextAsync();
                    Queries.Add(context.Request.Url!.Query);
                    _line = (await context.AcceptWebSocketAsync(null)).WebSocket;
                    var buffer = new byte[10_000];
                    while (_line.State == WebSocketState.Open)
                    {
                        var got = await _line.ReceiveAsync(buffer, CancellationToken.None);
                        if (got.MessageType == WebSocketMessageType.Close)
                        {
                            await _line.CloseOutputAsync(WebSocketCloseStatus.NormalClosure, null, CancellationToken.None);
                            break;
                        }

                        await AnswerAsync(JsonNode.Parse(buffer.AsSpan(0, got.Count))!);
                    }
                }
                catch (Exception problem) when (problem is WebSocketException or HttpListenerException or ObjectDisposedException)
                {
                    // That line is over. The next one may come.
                }
            }
        }

        private async Task AnswerAsync(JsonNode message)
        {
            var isJoin = (string?)message["event"] == "phx_join";
            if (!isJoin)
            {
                Assert.Equal(("phoenix", "heartbeat"), ((string?)message["topic"], (string?)message["event"]));
                Heartbeats++;
                if (!AnswersHeartbeats)
                {
                    return;
                }
            }

            await Say(new JsonObject
            {
                ["topic"] = message["topic"]!.DeepClone(),
                ["event"] = "phx_reply",
                ["payload"] = new JsonObject { ["status"] = isJoin && Refuses ? "error" : "ok", ["response"] = new JsonObject() },
                ["ref"] = message["ref"]!.DeepClone(),
            }.ToJsonString());
            if (isJoin)
            {
                Joined.Add(message);
            }
        }
    }
}
