using System.Net;
using System.Net.WebSockets;
using System.Text;
using System.Text.Json.Nodes;

namespace StandInServer;

/// <summary>
/// One live view at a time: the wake-up channel, the command for the PC, and a page that watches as the site's page does
/// (src/modules/live/video.ts).
/// </summary>
internal sealed class LiveStandIn(int port)
{
    public const string Channel = "0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f";

    private static readonly TimeSpan BrowserWaits = TimeSpan.FromSeconds(75);

    private readonly Lock _gate = new();
    private WebSocket? _line;
    private Guid _id;
    private bool _isOn;
    private bool _isVideo;
    private int _offerNo;
    private string? _offer;
    private TaskCompletionSource<JsonNode> _answer = new();

    public string WakeAddress => $"ws://localhost:{port}/realtime/v1/websocket?apikey=made-up";

    public JsonNode? Command()
    {
        lock (_gate)
        {
            if (!_isOn)
            {
                return null;
            }

            var command = new JsonObject { ["name"] = "live_start", ["id"] = _id.ToString(), ["video"] = _isVideo, ["screen"] = 1, ["seconds"] = 240 };
            if (_isVideo)
            {
                (command["sound"], command["offerNo"]) = (false, _offerNo);
                if (_offer is not null)
                {
                    (command["offer"], command["servers"]) = (_offer, new JsonArray());
                }
            }

            return command;
        }
    }

    public JsonNode Take(JsonNode answer)
    {
        lock (_gate)
        {
            if (!_isOn || (string?)answer["id"] != _id.ToString())
            {
                return new JsonObject { ["goOn"] = false };
            }

            var refused = (string?)answer["refused"];
            if (refused is not null || (int?)answer["offerNo"] == _offerNo)
            {
                _offer = null;
                _answer.TrySetResult(answer.DeepClone());
            }

            _isOn = refused is null or "no_video";
            return new JsonObject { ["goOn"] = _isOn };
        }
    }

    public JsonNode PlacesFor(JsonNode asked)
    {
        lock (_gate)
        {
            var goesOn = _isOn && !_isVideo && (string?)asked["id"] == _id.ToString();
            return !goesOn ? new JsonObject { ["goOn"] = false } : new JsonObject
            {
                ["goOn"] = true,
                ["type"] = "image/webp",
                ["places"] = new JsonArray([.. asked["pictures"]!.AsArray().Select(p => new JsonObject
                {
                    ["screen"] = (int)p!["screen"]!,
                    ["picture"] = $"http://localhost:{port}/files/live-{(int)p["screen"]!}.webp",
                })]),
            };
        }
    }

    /// <summary>False when it is nothing of a live view.</summary>
    public async Task<bool> HandleAsync(HttpListenerContext context, Func<JsonObject, Task> write)
    {
        var path = context.Request.Url!.AbsolutePath;
        if (path == "/realtime/v1/websocket")
        {
            await ServeLineAsync((await context.AcceptWebSocketAsync(null)).WebSocket);
            return true;
        }

        if (!path.StartsWith("/viewer", StringComparison.Ordinal))
        {
            return false;
        }

        using var reader = new StreamReader(context.Request.InputStream);
        var said = await reader.ReadToEndAsync();
        await write(new JsonObject { ["at"] = DateTime.UtcNow.ToString("O"), ["path"] = path, ["allowed"] = true, ["cameTo"] = $"{context.Request.LocalEndPoint.Address}", ["body"] = path == "/viewer/said" ? JsonNode.Parse(said) : null });
        var reply = "{}";
        switch (path)
        {
            case "/viewer":
                context.Response.ContentType = "text/html; charset=utf-8";
                reply = Page;
                break;
            case "/viewer/offer":
                reply = await OfferAsync(said);
                break;
            case "/viewer/pictures":
                lock (_gate)
                {
                    (_id, _isOn, _isVideo) = (Guid.NewGuid(), true, false);
                }

                await WakeAsync();
                break;
            case "/viewer/end":
                lock (_gate)
                {
                    _isOn = false;
                }

                await WakeAsync();
                break;
        }

        await using var writer = new StreamWriter(context.Response.OutputStream);
        await writer.WriteAsync(reply);
        return true;
    }

    private async Task<string> OfferAsync(string offer)
    {
        Task<JsonNode> answer;
        lock (_gate)
        {
            if (!_isOn || !_isVideo)
            {
                (_id, _isOn, _isVideo, _offerNo) = (Guid.NewGuid(), true, true, 0);
            }

            _offerNo++;
            _offer = offer;
            _answer = new TaskCompletionSource<JsonNode>(TaskCreationOptions.RunContinuationsAsynchronously);
            answer = _answer.Task;
        }

        await WakeAsync();
        return await Task.WhenAny(answer, Task.Delay(BrowserWaits)) == answer ? (await answer).ToJsonString() : """{"refused":"nothing"}""";
    }

    public Task WakeAsync() => _line is { State: WebSocketState.Open } line
        ? SayAsync(line, new JsonObject
        {
            ["topic"] = $"realtime:{Channel}",
            ["event"] = "broadcast",
            ["payload"] = new JsonObject { ["event"] = "check-in", ["type"] = "broadcast", ["payload"] = new JsonObject() },
            ["ref"] = null,
        })
        : Task.CompletedTask;

    private async Task ServeLineAsync(WebSocket line)
    {
        _line = line;
        var buffer = new byte[10_000];
        try
        {
            while (line.State == WebSocketState.Open)
            {
                var got = await line.ReceiveAsync(buffer, CancellationToken.None);
                if (got.MessageType == WebSocketMessageType.Close)
                {
                    return;
                }

                var message = JsonNode.Parse(buffer.AsSpan(0, got.Count))!;
                await SayAsync(line, new JsonObject
                {
                    ["topic"] = message["topic"]!.DeepClone(),
                    ["event"] = "phx_reply",
                    ["payload"] = new JsonObject { ["status"] = "ok", ["response"] = new JsonObject() },
                    ["ref"] = message["ref"]!.DeepClone(),
                });
            }
        }
        catch (WebSocketException)
        {
            // The program stopped. It comes again.
        }
    }

    private static Task SayAsync(WebSocket line, JsonObject message) =>
        line.SendAsync(Encoding.UTF8.GetBytes(message.ToJsonString()), WebSocketMessageType.Text, endOfMessage: true, CancellationToken.None);

    private const string Page = """
        <!doctype html><title>watching</title><body style="margin:0"><video id="v" muted autoplay playsinline style="width:100%"></video><script>
        const name = new URLSearchParams(location.search).get('name'), began = Date.now();
        const wait = (time) => new Promise((done) => setTimeout(done, time));
        const post = async (path, body) => (await fetch('/viewer/' + path, { method: 'POST', body })).json();
        const say = (what) => { document.title = 'seen ' + JSON.stringify(what); return post('said', JSON.stringify({ name, ...what })); };
        const until = async (test, time) => { for (const end = Date.now() + time; Date.now() < end; await wait(100)) if (await test()) return true; return false; };
        const takesH264 = async () => {
          const trial = new RTCPeerConnection(); trial.addTransceiver('video', { direction: 'recvonly' });
          const has = (await trial.createOffer()).sdp.includes('H264/'); trial.close(); return has;
        };
        (async () => {
          const ready = await until(takesH264, 150000), readyAfter = Date.now() - began;
          const c = new RTCPeerConnection({ iceServers: [] });
          c.addTransceiver('video', { direction: 'recvonly' });
          const story = [], tell = (what) => story.push(((Date.now() - began) / 1000).toFixed(1) + ' ' + what);
          const addresses = (sdp) => sdp.split('\r\n').filter((l) => l.startsWith('a=candidate:') || l.startsWith('a=setup:'));
          c.oniceconnectionstatechange = () => tell('ice ' + c.iceConnectionState);
          c.onconnectionstatechange = () => tell('connection ' + c.connectionState);
          const ways = async () => { (await c.getStats()).forEach((s) => { if (s.type === 'candidate-pair' || s.type === 'transport') tell(JSON.stringify(s)); }); };
          c.ontrack = ({ track }) => { v.srcObject = new MediaStream([track]); };
          const decoded = async () => { let n = 0; (await c.getStats()).forEach((s) => { if (s.type === 'inbound-rtp') n = s.framesDecoded ?? 0; }); return n; };
          const ask = async (how) => {
            const offer = await c.createOffer(how);
            const found = new Promise((done) => { setTimeout(done, 2500); c.addEventListener('icecandidate', (e) => e.candidate === null && done()); });
            await c.setLocalDescription(offer); await found;
            tell('offer ' + addresses(c.localDescription.sdp));
            const asked = Date.now(), reply = await post('offer', c.localDescription.sdp);
            if (reply.refused) return reply;
            tell('answer ' + addresses(reply.answer));
            await c.setRemoteDescription({ type: 'answer', sdp: reply.answer });
            return { answeredAfter: Date.now() - asked };
          };
          const first = await ask();
          if (first.refused) return say({ refused: first.refused, ready, readyAfter });
          const shows = await until(() => v.videoWidth > 0 && v.currentTime > 0, 15000);
          if (!shows) await ways();
          const showsAfter = Date.now() - began - readyAfter, one = await decoded();
          await wait(3000);
          const two = await decoded(), again = await ask({ iceRestart: true });
          await wait(5000);
          const three = await decoded();
          await wait(3000);
          const four = await decoded();
          await say({ readyAfter, shows, width: v.videoWidth, height: v.videoHeight, answeredAfter: first.answeredAfter, showsAfter, decoded: [one, two, three, four], renewedAfter: again.answeredAfter, state: c.connectionState, story: shows ? undefined : story });
          await until(async () => { const n = await decoded(); await wait(1500); return n === await decoded(); }, 120000);
          await say({ stopped: true });
        })().catch((problem) => say({ problem: String(problem) }));
        </script>
        """;
}
