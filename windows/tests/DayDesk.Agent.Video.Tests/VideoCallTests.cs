using System.Collections.Concurrent;
using System.Net;
using System.Net.Sockets;
using DayDesk.Agent.Core;
using DayDesk.Agent.Video;
using SIPSorcery.Net;
using SIPSorceryMedia.Abstractions;
using Xunit;

namespace DayDesk.Agent.Tests;

/// <summary>M6: the PC's end of a live view, against another end in the place of the viewer's browser.</summary>
public sealed class VideoCallTests : IDisposable
{
    private static readonly IReadOnlyList<RelayServer> NoRelay = [];
    private readonly List<IDisposable> _open = [];

    public void Dispose() => _open.ForEach(o => o.Dispose());

    private Viewer NewViewer(bool sound = false, VideoCodecsEnum codec = VideoCodecsEnum.H264)
    {
        var viewer = new Viewer(sound, codec);
        _open.Add(viewer);
        return viewer;
    }

    private VideoCall NewCall(bool sound = false)
    {
        var call = new VideoCall(sound);
        _open.Add(call);
        return call;
    }

    private static async Task Until(Func<bool> isSo)
    {
        for (var i = 0; i < 1000 && !isSo(); i++)
        {
            await Task.Delay(20);
        }

        Assert.True(isSo());
    }

    /// <summary>As an encoder makes it: what a decoder has to know, and then the picture. Long enough to need many packets.</summary>
    private static byte[] KeyPicture(byte seed)
    {
        byte[] start = [0, 0, 0, 1];
        var picture = Enumerable.Range(0, 20_000).Select(i => (byte)(1 + ((i + seed) % 250)));
        return [.. start, 0x67, 0x42, 0xe0, 0x1f, seed, .. start, 0x68, 0xce, 0x3c, 0x80, .. start, 0x65, .. picture];
    }

    private static async Task Connect(VideoCall call, Viewer viewer)
    {
        var answer = await call.AnswerAsync(await viewer.Offer(), NoRelay, CancellationToken.None);
        viewer.TakeAnswer(answer!);
        await Until(() => call.IsConnected && viewer.IsConnected);
    }

    [Fact]
    public async Task A_picture_reaches_the_viewer_whole()
    {
        var (call, viewer) = (NewCall(), NewViewer());
        await Connect(call, viewer);

        await Until(() =>
        {
            call.Show(KeyPicture(7), TimeSpan.FromMilliseconds(125));
            return !viewer.Pictures.IsEmpty;
        });
        Assert.True(viewer.Pictures.TryPeek(out var got));
        Assert.Equal(KeyPicture(7)[^20_000..], got[^20_000..]);
    }

    [Fact]
    public async Task The_answer_only_sends_and_has_one_track_of_the_screen()
    {
        var answer = await NewCall().AnswerAsync(await NewViewer().Offer(), NoRelay, CancellationToken.None);

        Assert.StartsWith("v=0", answer!, StringComparison.Ordinal);
        Assert.True(answer!.Length < 20_000);
        Assert.Single(Lines(answer, "m="));
        Assert.Contains("a=sendonly", answer, StringComparison.Ordinal);
        Assert.DoesNotContain("a=recvonly", answer, StringComparison.Ordinal);
        Assert.DoesNotContain("a=sendrecv", answer, StringComparison.Ordinal);
        Assert.NotEmpty(Lines(answer, "a=candidate"));
    }

    [Fact]
    public async Task Sound_is_sent_only_when_it_was_asked_for()
    {
        var (call, viewer) = (NewCall(sound: true), NewViewer(sound: true));
        await Connect(call, viewer);
        await Until(() =>
        {
            call.Play([0xfc, 1, 2, 3]);
            return !viewer.Sounds.IsEmpty;
        });

        // The browser would take it, but the site did not say so.
        var silent = (await NewCall(sound: false).AnswerAsync(await NewViewer(sound: true).Offer(), NoRelay, CancellationToken.None))!;
        var audio = silent[silent.IndexOf("m=audio", StringComparison.Ordinal)..];
        audio = audio.IndexOf("m=video", StringComparison.Ordinal) is > 0 and var end ? audio[..end] : audio;
        Assert.DoesNotContain("a=send", audio, StringComparison.Ordinal);
    }

    [Fact]
    public async Task A_viewer_who_joins_needs_a_whole_picture_first_and_can_ask_for_one()
    {
        var (call, viewer) = (NewCall(), NewViewer());
        var asked = 0;
        call.NeedsKeyPicture += () => Interlocked.Increment(ref asked);
        await Connect(call, viewer);
        await Until(() => asked == 1);

        // It can only ask about a track that it has heard of.
        await Until(() =>
        {
            call.Show(KeyPicture(1), TimeSpan.FromMilliseconds(125));
            return !viewer.Pictures.IsEmpty;
        });
        await Until(() =>
        {
            viewer.AskForKeyPicture();
            return asked >= 2;
        });
    }

    [Fact]
    public async Task The_viewer_tells_how_much_gets_lost()
    {
        using var viewer = NewViewer();
        using var call = NewCall();
        var lost = new ConcurrentQueue<double>();
        call.LossHeard += lost.Enqueue;
        await Connect(call, viewer);
        await Until(() =>
        {
            call.Show(KeyPicture(1), TimeSpan.FromMilliseconds(100));
            return !lost.IsEmpty;
        });
        Assert.Equal(0, lost.First());
    }

    [Fact]
    public async Task A_renewed_call_goes_on_without_a_gap_and_the_old_one_closes()
    {
        var (call, first) = (NewCall(), NewViewer());
        await Connect(call, first);

        var second = NewViewer();
        var answer = await call.AnswerAsync(await second.Offer(), NoRelay, CancellationToken.None);
        Assert.True(call.IsConnected);
        await Until(() =>
        {
            call.Show(KeyPicture(1), TimeSpan.FromMilliseconds(125));
            return !first.Pictures.IsEmpty;
        });

        second.TakeAnswer(answer!);
        await Until(() =>
        {
            call.Show(KeyPicture(2), TimeSpan.FromMilliseconds(125));
            return !second.Pictures.IsEmpty;
        });
        await Until(() => !first.IsConnected);
        Assert.True(call.IsConnected);
    }

    [Fact]
    public async Task A_browser_without_our_kind_of_video_gets_none() =>
        Assert.Null(await NewCall().AnswerAsync(await NewViewer(codec: VideoCodecsEnum.VP8).Offer(), NoRelay, CancellationToken.None));

    [Theory]
    [InlineData("v=0")]
    [InlineData("nonsense")]
    [InlineData("")]
    public async Task An_offer_that_can_not_be_read_gets_no_answer(string offer) =>
        Assert.Null(await NewCall().AnswerAsync(offer, NoRelay, CancellationToken.None));

    [Fact]
    public async Task A_relay_that_does_not_answer_holds_nothing_up()
    {
        IReadOnlyList<RelayServer> relay = [new RelayServer(["turn:127.0.0.1:9?transport=udp", "turns:127.0.0.1:9?transport=tcp", "nonsense"], "made-up", "made-up")];
        var (call, viewer) = (NewCall(), NewViewer());
        var watch = System.Diagnostics.Stopwatch.StartNew();
        var answer = await call.AnswerAsync(await viewer.Offer(), relay, CancellationToken.None);
        Assert.InRange(watch.Elapsed.TotalSeconds, 0, 5);
        viewer.TakeAnswer(answer!);
        await Until(() => call.IsConnected);
    }

    /// <summary>Windows keeps some ports for itself, and other ones each time, so one is only good when it has just worked.</summary>
    private static int FreePort()
    {
        while (true)
        {
            using var listener = new TcpListener(IPAddress.Loopback, 0);
            listener.Start();
            var port = ((IPEndPoint)listener.LocalEndpoint).Port;
            try
            {
                using var other = new UdpClient(new IPEndPoint(IPAddress.Loopback, port));
                return port;
            }
            catch (SocketException)
            {
                // Taken for the other kind.
            }
        }
    }

    /// <summary>The first answer of a process takes longer to write than the relay needs, so each later one counts.</summary>
    [Fact]
    public async Task Each_answer_names_the_address_at_the_relay_too()
    {
        var port = FreePort();
#pragma warning disable SIPSORCERY001 // It may change in a later version. Here it only plays the relay.
        using var relay = new TurnServer(new TurnServerConfig
        {
            ListenAddress = IPAddress.Loopback, RelayAddress = IPAddress.Loopback, Port = port, Username = "made-up-name", Password = "made-up-word", Realm = "demo",
        });
#pragma warning restore SIPSORCERY001
        relay.Start();
        IReadOnlyList<RelayServer> servers = [new RelayServer([$"turn:127.0.0.1:{port}?transport=udp"], "made-up-name", "made-up-word")];
        var call = NewCall();
        for (var i = 0; i < 3; i++)
        {
            var answer = await call.AnswerAsync(await NewViewer().Offer(), servers, CancellationToken.None);

            var addresses = Lines(answer!, "a=candidate");
            Assert.Contains(addresses, a => a.Contains("typ relay", StringComparison.Ordinal));
            Assert.Contains(addresses, a => a.Contains("typ host", StringComparison.Ordinal));
            Assert.Equal(addresses.Distinct(), addresses);
        }
    }

    [Fact]
    public async Task A_closed_call_sends_nothing_more()
    {
        var (call, viewer) = (NewCall(), NewViewer());
        await Connect(call, viewer);
        call.Dispose();
        call.Show(KeyPicture(1), TimeSpan.FromMilliseconds(125));
        call.Play([1]);
        await Until(() => !viewer.IsConnected);
        Assert.False(call.IsConnected);
    }

    [Fact]
    public void Sound_becomes_small_pieces()
    {
        var writer = new SoundWriter();
        var tone = new short[SoundWriter.SamplesInPiece * SoundWriter.Channels];
        for (var i = 0; i < tone.Length; i++)
        {
            tone[i] = (short)(8000 * Math.Sin(i / SoundWriter.Channels * 2 * Math.PI * 440 / SoundWriter.SamplesASecond));
        }

        Assert.InRange(writer.Write(tone).Length, 20, 1000);
        Assert.InRange(writer.Write(new short[tone.Length]).Length, 1, 1000);
    }

    private static List<string> Lines(string text, string start) => [.. text.Split("\r\n").Where(l => l.StartsWith(start, StringComparison.Ordinal))];

    /// <summary>Takes video and, when it is asked to, sound, as the site's page does (src/modules/live/video.ts).</summary>
    private sealed class Viewer : IDisposable
    {
        private readonly RTCPeerConnection _connection = new(null);

        public Viewer(bool sound, VideoCodecsEnum codec)
        {
            var kind = codec == VideoCodecsEnum.H264
                ? new VideoFormat(codec, 102, 90000, "level-asymmetry-allowed=1;packetization-mode=1;profile-level-id=42e01f")
                : new VideoFormat(codec, 96);
            _connection.addTrack(new MediaStreamTrack(kind, MediaStreamStatusEnum.RecvOnly));
            if (sound)
            {
                _connection.addTrack(new MediaStreamTrack(new AudioFormat(AudioCodecsEnum.OPUS, 111, 48000, 2), MediaStreamStatusEnum.RecvOnly));
            }

            _connection.OnVideoFrameReceived += (_, _, picture, _) => Pictures.Enqueue([.. picture]);
            _connection.OnRtpPacketReceived += (_, kind, packet) =>
            {
                if (kind == SDPMediaTypesEnum.audio)
                {
                    Sounds.Enqueue([.. packet.Payload]);
                }
            };
        }

        public ConcurrentQueue<byte[]> Pictures { get; } = [];

        public ConcurrentQueue<byte[]> Sounds { get; } = [];

        public bool IsConnected => _connection.connectionState == RTCPeerConnectionState.connected;

        public async Task<string> Offer()
        {
            await _connection.setLocalDescription(_connection.createOffer(null));
            await Until(() => _connection.iceGatheringState == RTCIceGatheringState.complete);
            return _connection.localDescription.sdp.ToString();
        }

        public void TakeAnswer(string answer) => Assert.Equal(
            SetDescriptionResultEnum.OK,
            _connection.setRemoteDescription(new RTCSessionDescriptionInit { type = RTCSdpType.answer, sdp = answer }));

        public void AskForKeyPicture() => _connection.SendRtcpFeedback(
            SDPMediaTypesEnum.video, new RTCPFeedback(_connection.VideoLocalTrack.Ssrc, _connection.VideoRemoteTrack.Ssrc, PSFBFeedbackTypesEnum.PLI));

        public void Dispose() => _connection.Dispose();
    }
}
