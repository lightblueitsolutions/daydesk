using System.Collections.Concurrent;
using System.Net.Sockets;
using DayDesk.Agent.Core;
using SIPSorcery.Net;
using SIPSorceryMedia.Abstractions;

namespace DayDesk.Agent.Video;

/// <summary>
/// The PC's end of one live view: the screen as H.264 and, when it was asked for, the sound of the speakers.
/// It only sends. It answers each new offer with a new connection, and the one before it goes on until
/// that one works, so a viewer who keeps watching sees no gap.
/// </summary>
/// <param name="withSound">Whether the site asked for the speakers. A browser that would take sound isn't enough.</param>
public sealed class VideoCall(bool withSound) : IDisposable
{
    private const int VideoClock = 90_000;

    /// <summary>What a relay needs to give an address. The browser waits longer than this for the whole answer.</summary>
    private static readonly TimeSpan LongestSearch = TimeSpan.FromSeconds(3);

    private readonly Lock _gate = new();
    private RTCPeerConnection? _current;
    private RTCPeerConnection? _next;
    private bool _isClosed;

    /// <summary>A browser can begin only with a whole picture. It is raised at the beginning, and when a browser lost its thread.</summary>
    public event Action? NeedsKeyPicture;

    /// <summary>About each second: how much of the video got lost on its way, from 0 to 1.</summary>
    public event Action<double>? LossHeard;

    public bool IsConnected
    {
        get
        {
            lock (_gate)
            {
                return _current?.connectionState == RTCPeerConnectionState.connected;
            }
        }
    }

    /// <summary>This PC's half of the connection, with its addresses, or null when the offer can't be read or has no H.264 in it.</summary>
    public async Task<string?> AnswerAsync(string offer, IReadOnlyList<RelayServer> servers, CancellationToken cancel)
    {
        var connection = new RTCPeerConnection(new RTCConfiguration
        {
            iceServers = [.. servers.SelectMany(s => s.Urls.Where(IsUsable), (s, url) => new RTCIceServer { urls = url, username = s.Username, credential = s.Credential })],
            X_UseRtpFeedbackProfile = true,
        });

        // The library writes only those into its answer that it has at that moment, and those of a relay come later.
        var addresses = new ConcurrentQueue<string>();
        connection.onicecandidate += found =>
        {
            if (found is not null)
            {
                addresses.Enqueue($"a=candidate:{found}");
            }
        };
        try
        {
            var answer = Answer(connection, offer);
            if (answer is null)
            {
                connection.Dispose();
                return null;
            }

            var found = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
            connection.onicegatheringstatechange += state =>
            {
                if (state == RTCIceGatheringState.complete)
                {
                    found.TrySetResult();
                }
            };
            connection.onconnectionstatechange += state => Changed(connection, state);
            connection.OnReceiveReport += (_, kind, report) =>
            {
                if (kind != SDPMediaTypesEnum.video)
                {
                    return;
                }

                foreach (var heard in report.ReceiverReport?.ReceptionReports ?? [])
                {
                    LossHeard?.Invoke(heard.FractionLost / 256.0);
                }

                if (report.Feedback?.Header is { PacketType: RTCPReportTypesEnum.PSFB } head
                    && head.PayloadFeedbackMessageType is PSFBFeedbackTypesEnum.PLI or PSFBFeedbackTypesEnum.FIR)
                {
                    NeedsKeyPicture?.Invoke();
                }
            };

            RTCPeerConnection? before;
            lock (_gate)
            {
                ObjectDisposedException.ThrowIf(_isClosed, this);
                (before, _next) = (_next, connection);
            }

            before?.Dispose();
            await connection.setLocalDescription(answer).ConfigureAwait(false);
            if (connection.iceGatheringState != RTCIceGatheringState.complete)
            {
                await Task.WhenAny(found.Task, Task.Delay(LongestSearch, cancel)).ConfigureAwait(false);
                cancel.ThrowIfCancellationRequested();
            }

            return WithAddresses(connection.localDescription.sdp.ToString(), addresses);
        }
        catch
        {
            Drop(connection);
            throw;
        }
    }

    /// <param name="picture">One picture as the encoder made it.</param>
    /// <param name="shownFor">How long after the one before it this one was taken.</param>
    public void Show(byte[] picture, TimeSpan shownFor) => Send(c => c.SendVideo((uint)(shownFor.TotalSeconds * VideoClock), picture));

    /// <param name="piece">What SoundWriter made of 20 milliseconds.</param>
    public void Play(byte[] piece)
    {
        if (withSound)
        {
            Send(c => c.SendAudio(SoundWriter.SamplesInPiece, piece));
        }
    }

    public void Dispose()
    {
        RTCPeerConnection?[] open;
        lock (_gate)
        {
            _isClosed = true;
            open = [_current, _next];
            (_current, _next) = (null, null);
        }

        foreach (var connection in open)
        {
            connection?.Dispose();
        }
    }

    /// <summary>All tracks go through one connection, so the addresses stand once, with the first of them.</summary>
    private static string WithAddresses(string answer, IEnumerable<string> addresses)
    {
        const string address = "a=candidate:";
        const string noMore = "a=end-of-candidates";
        var lines = answer.Split("\r\n").ToList();
        var all = lines.Where(l => l.StartsWith(address, StringComparison.Ordinal)).Concat(addresses).Distinct().ToList();
        lines.RemoveAll(l => l.StartsWith(address, StringComparison.Ordinal) || l == noMore);
        var first = lines.FindIndex(l => l.StartsWith("m=", StringComparison.Ordinal));
        var end = lines.FindIndex(first + 1, l => l.StartsWith("m=", StringComparison.Ordinal) || l.Length == 0);
        lines.InsertRange(end < 0 ? lines.Count : end, [.. all, noMore]);
        return string.Join("\r\n", lines);
    }

    private RTCSessionDescriptionInit? Answer(RTCPeerConnection connection, string offer)
    {
        // Which of a browser's many kinds of H.264 is meant goes by these words. This one is what each of them takes.
        const string kind = "level-asymmetry-allowed=1;packetization-mode=1;profile-level-id=42e01f";
        connection.addTrack(new MediaStreamTrack(new VideoFormat(VideoCodecsEnum.H264, 102, VideoClock, kind), MediaStreamStatusEnum.SendOnly));
        if (withSound)
        {
            connection.addTrack(new MediaStreamTrack(
                new AudioFormat(AudioCodecsEnum.OPUS, 111, SoundWriter.SamplesASecond, SoundWriter.Channels, "minptime=10;useinbandfec=1"),
                MediaStreamStatusEnum.SendOnly));
        }

        try
        {
            var result = connection.setRemoteDescription(new RTCSessionDescriptionInit { type = RTCSdpType.offer, sdp = offer });
            return result == SetDescriptionResultEnum.OK && offer.Contains("H264/", StringComparison.OrdinalIgnoreCase) ? connection.createAnswer(null) : null;
        }
        catch (Exception problem) when (problem is not OutOfMemoryException)
        {
            // Whatever a viewer's browser wrote, it only means that there is no video.
            return null;
        }
    }

    private void Changed(RTCPeerConnection connection, RTCPeerConnectionState state)
    {
        RTCPeerConnection? before = null;
        lock (_gate)
        {
            if (state == RTCPeerConnectionState.connected && connection == _next)
            {
                (before, _current, _next) = (_current, connection, null);
            }
            else if (state != RTCPeerConnectionState.connected || connection != _current)
            {
                return;
            }
        }

        NeedsKeyPicture?.Invoke();
        before?.Dispose();
    }

    private void Send(Action<RTCPeerConnection> how)
    {
        RTCPeerConnection? to;
        lock (_gate)
        {
            to = _current;
        }

        if (to?.connectionState != RTCPeerConnectionState.connected)
        {
            return;
        }

        try
        {
            how(to);
        }
        catch (Exception problem) when (problem is SocketException or ObjectDisposedException or InvalidOperationException)
        {
            // It has just been closed.
        }
    }

    private void Drop(RTCPeerConnection connection)
    {
        lock (_gate)
        {
            _next = _next == connection ? null : _next;
        }

        connection.Dispose();
    }

    private static bool IsUsable(string url) => STUNUri.TryParse(url, out _);
}
