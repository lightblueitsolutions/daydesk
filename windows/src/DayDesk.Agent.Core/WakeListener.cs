using System.Net.WebSockets;
using System.Text.Json;

namespace DayDesk.Agent.Core;

/// <summary>Where a PC hears that it should check in now. Only the site and this PC know the name.</summary>
public sealed record WakeChannel(Uri Address, string Name)
{
    /// <summary>Null when the site named none, or one over a line that others could listen in on.</summary>
    public static WakeChannel? From(string? address, string? name) =>
        !string.IsNullOrEmpty(name) && Uri.TryCreate(address, UriKind.Absolute, out var place)
            && (place.Scheme == Uri.UriSchemeWss || (place.Scheme == Uri.UriSchemeWs && place.IsLoopback))
            ? new WakeChannel(place, name)
            : null;

    public override string ToString() => "WakeChannel { (hidden) }";
}

/// <summary>
/// Listens on a channel of Supabase Realtime (docs/04-architecture.md section 3.6). All it ever does is make the
/// program check in: what else stands in a message isn't read. While the line is down, the check-in of each minute
/// covers it.
/// </summary>
/// <param name="where">Asked again and again, because the name changes with the PC's key.</param>
public sealed class WakeListener(Func<WakeChannel?> where, Action wake)
{
    private const int LongestMessage = 64_000;
    private static readonly TimeSpan LongestRetry = TimeSpan.FromMinutes(5);
    private static readonly TimeSpan WorkedFor = TimeSpan.FromMinutes(1);
    private int _number;

    public TimeSpan HeartbeatEvery { get; init; } = TimeSpan.FromSeconds(25);

    public TimeSpan LookEvery { get; init; } = TimeSpan.FromSeconds(1);

    public TimeSpan FirstRetry { get; init; } = TimeSpan.FromSeconds(5);

    /// <summary>For the program's own log: what went wrong last.</summary>
    public string? Problem { get; private set; }

    public async Task RunAsync(CancellationToken stop)
    {
        var wait = FirstRetry;
        while (!stop.IsCancellationRequested)
        {
            if (where() is not { } channel)
            {
                await Pause(LookEvery, stop).ConfigureAwait(false);
                continue;
            }

            var began = Environment.TickCount64;
            try
            {
                await ListenAsync(channel, stop).ConfigureAwait(false);
            }
            catch (Exception problem) when (problem is WebSocketException or IOException or OperationCanceledException or JsonException
                or HttpRequestException or InvalidOperationException)
            {
                Problem = problem.GetType().Name;
            }

            if (channel != where())
            {
                wait = FirstRetry;
                continue;
            }

            // Not all PCs at the same moment after Realtime was away.
            wait = Environment.TickCount64 - began > WorkedFor.TotalMilliseconds ? FirstRetry : wait;
            await Pause(wait * (0.5 + (Random.Shared.NextDouble() / 2)), stop).ConfigureAwait(false);
            wait = wait * 2 < LongestRetry ? wait * 2 : LongestRetry;
        }
    }

    /// <summary>Comes back when the line is over, the name has changed, or nothing was heard for too long.</summary>
    private async Task ListenAsync(WakeChannel channel, CancellationToken stop)
    {
        using var line = new ClientWebSocket();
        using var enough = CancellationTokenSource.CreateLinkedTokenSource(stop);
        enough.CancelAfter(TimeSpan.FromSeconds(30));
        await line.ConnectAsync(new Uri($"{channel.Address}&vsn=1.0.0"), enough.Token).ConfigureAwait(false);
        enough.CancelAfter(Timeout.InfiniteTimeSpan);

        var topic = $"realtime:{channel.Name}";
        var join = Next();
        await SendAsync(line, topic, "phx_join", join, new { config = new { broadcast = new { ack = false, self = false }, @private = false } }, enough.Token)
            .ConfigureAwait(false);

        var heardAt = Environment.TickCount64;
        var hearing = HearAsync();
        var saidAt = Environment.TickCount64;
        while (!hearing.IsCompleted)
        {
            await Task.WhenAny(hearing, Pause(LookEvery, enough.Token)).ConfigureAwait(false);
            var silent = Environment.TickCount64 - Interlocked.Read(ref heardAt);
            if (stop.IsCancellationRequested || channel != where() || silent > 2.5 * HeartbeatEvery.TotalMilliseconds)
            {
                break;
            }

            if (Environment.TickCount64 - saidAt >= HeartbeatEvery.TotalMilliseconds)
            {
                saidAt = Environment.TickCount64;
                await SendAsync(line, "phoenix", "heartbeat", Next(), new { }, enough.Token).ConfigureAwait(false);
            }
        }

        line.Abort();
        await hearing.ConfigureAwait(false);

        async Task HearAsync()
        {
            var buffer = new byte[LongestMessage];
            while (true)
            {
                var length = 0;
                ValueWebSocketReceiveResult got;
                do
                {
                    // Of a message that is too long only the end is kept, and that can't be read.
                    length = length == buffer.Length ? 0 : length;
                    got = await line.ReceiveAsync(buffer.AsMemory(length), enough.Token).ConfigureAwait(false);
                    length += got.Count;
                }
                while (!got.EndOfMessage);

                if (got.MessageType == WebSocketMessageType.Close)
                {
                    return;
                }

                Interlocked.Exchange(ref heardAt, Environment.TickCount64);
                switch (Kind(buffer.AsMemory(0, length), topic, join))
                {
                    case Heard.CheckIn or Heard.Joined:
                        // Joined as well: something may have been asked while nobody listened.
                        wake();
                        break;
                    case Heard.Over:
                        return;
                }
            }
        }
    }

    private enum Heard
    {
        Nothing,
        Joined,
        CheckIn,
        Over,
    }

    private static Heard Kind(ReadOnlyMemory<byte> message, string topic, string join)
    {
        try
        {
            using var read = JsonDocument.Parse(message);
            var root = read.RootElement;
            if (Text(root, "topic") != topic)
            {
                return Heard.Nothing;
            }

            return Text(root, "event") switch
            {
                "broadcast" when Text(Part(root, "payload"), "event") == "check-in" => Heard.CheckIn,
                "phx_reply" when Text(root, "ref") == join => Text(Part(root, "payload"), "status") == "ok" ? Heard.Joined : Heard.Over,
                "phx_error" or "phx_close" => Heard.Over,
                _ => Heard.Nothing,
            };
        }
        catch (JsonException)
        {
            return Heard.Nothing;
        }
    }

    private static JsonElement Part(JsonElement of, string name) =>
        of.ValueKind == JsonValueKind.Object && of.TryGetProperty(name, out var part) ? part : default;

    private static string? Text(JsonElement of, string name) =>
        Part(of, name) is { ValueKind: JsonValueKind.String } text ? text.GetString() : null;

    private string Next() => (++_number).ToString(System.Globalization.CultureInfo.InvariantCulture);

    private static async Task SendAsync(ClientWebSocket line, string topic, string what, string number, object payload, CancellationToken cancel)
    {
        var message = JsonSerializer.SerializeToUtf8Bytes(new Dictionary<string, object> { ["topic"] = topic, ["event"] = what, ["payload"] = payload, ["ref"] = number });
        await line.SendAsync(message, WebSocketMessageType.Text, endOfMessage: true, cancel).ConfigureAwait(false);
    }

    private static async Task Pause(TimeSpan time, CancellationToken stop) =>
        await Task.Delay(time, stop).ConfigureAwait(ConfigureAwaitOptions.SuppressThrowing);
}
