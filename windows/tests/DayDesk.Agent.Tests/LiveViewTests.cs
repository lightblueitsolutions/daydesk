using System.Collections.Concurrent;
using DayDesk.Agent.Core;
using DayDesk.Agent.Helper;
using SIPSorcery.Net;
using SIPSorceryMedia.Abstractions;
using SkiaSharp;
using Xunit;

namespace DayDesk.Agent.Tests;

/// <summary>M6: a live view of the real screen, made by the real Windows.</summary>
public sealed class LiveViewTests : IDisposable
{
    private static readonly Guid One = Guid.Parse("00000000-0000-4000-8000-000000000001");
    private static readonly string Library = Directory.CreateTempSubdirectory("daydesk-test-").FullName;
    private readonly ConcurrentQueue<HelperReport> _told = [];
    private readonly LiveView _view;

    static LiveViewTests()
    {
        PictureLibrary.LayBeside(Library);
        PictureLibrary.LoadFrom(Library);
    }

    public LiveViewTests() => _view = new LiveView(_told.Enqueue);

    public void Dispose() => _view.Dispose();

    private static async Task Until(Func<bool> isSo, Func<string>? what = null)
    {
        for (var i = 0; i < 1000 && !isSo(); i++)
        {
            await Task.Delay(20);
        }

        Assert.True(isSo(), what?.Invoke());
    }

    private static List<int> Kinds(byte[] h264)
    {
        var kinds = new List<int>();
        for (var i = 0; i + 3 < h264.Length; i++)
        {
            if (h264[i] == 0 && h264[i + 1] == 0 && h264[i + 2] == 1)
            {
                kinds.Add(h264[i + 3] & 31);
            }
        }

        return kinds;
    }

    [Theory]
    [InlineData(1920, 1080)]
    [InlineData(1366, 768)]
    [InlineData(1080, 1920)]
    public void Each_picture_comes_out_at_once_and_a_whole_one_when_it_is_asked_for(int width, int height)
    {
        const int all = 8;
        const int whole = 5;
        const int change = 1;
        using var encoder = new LiveEncoder(width, height);
        using var screen = new SKBitmap(new SKImageInfo(width, height, SKColorType.Bgra8888, SKAlphaType.Opaque));
        using var canvas = new SKCanvas(screen);
        using var paint = new SKPaint { Color = SKColors.White };
        for (var i = 0; i < 24; i++)
        {
            canvas.Clear(SKColors.DarkBlue);
            canvas.DrawRect(i * 20, 40, 200, 100, paint);
            canvas.Flush();
            var picture = encoder.Write(screen, TimeSpan.FromSeconds(i / 8.0), wholePicture: i % all == 0);
            var kinds = Kinds(picture);
            Assert.Contains(i % all == 0 ? whole : change, kinds);
            if (i % all == 0)
            {
                // Someone who joins now has to know how to read it.
                Assert.Contains(7, kinds);
                Assert.Contains(8, kinds);
            }
        }
    }

    /// <summary>For a viewer on a slow line. The whole picture changes a little each time, so it takes as much as it is given.</summary>
    [Fact]
    public void The_encoder_makes_the_video_smaller_while_it_runs()
    {
        const int width = 640;
        const int height = 480;
        using var encoder = new LiveEncoder(width, height);
        using var screen = new SKBitmap(new SKImageInfo(width, height, SKColorType.Bgra8888, SKAlphaType.Opaque));
        var random = new Random(1);
        var noise = new byte[screen.ByteCount];
        var number = 0;
        BytesOf(20);
        var best = BytesOf(30);
        encoder.BitsASecond = LineQuality.Least;
        BytesOf(20);
        var least = BytesOf(30);
        Assert.True(least * 3 < best, $"{best} bytes at first, {least} later");

        encoder.BitsASecond = LineQuality.Best;
        BytesOf(20);
        var again = BytesOf(30);
        Assert.True(least * 3 < again, $"{least} bytes, then {again}");

        long BytesOf(int pictures)
        {
            var bytes = 0L;
            for (var i = 0; i < pictures; i++, number++)
            {
                random.NextBytes(noise);
                for (var at = 0; at < noise.Length; at++)
                {
                    noise[at] = at % 4 == 3 ? (byte)255 : (byte)(100 + (noise[at] % 40));
                }

                System.Runtime.InteropServices.Marshal.Copy(noise, 0, screen.GetPixels(), noise.Length);
                screen.NotifyPixelsChanged();
                bytes += encoder.Write(screen, TimeSpan.FromSeconds((double)number / LiveEncoder.PicturesASecond), wholePicture: false).Length;
            }

            return bytes;
        }
    }

    [Fact]
    public async Task The_real_screen_reaches_a_viewer_and_stops_with_the_order()
    {
        using var viewer = new RTCPeerConnection(null);
        var pictures = new ConcurrentQueue<byte[]>();
        viewer.addTrack(new MediaStreamTrack(
            new VideoFormat(VideoCodecsEnum.H264, 102, 90000, "level-asymmetry-allowed=1;packetization-mode=1;profile-level-id=42e01f"), MediaStreamStatusEnum.RecvOnly));
        viewer.OnVideoFrameReceived += (_, _, picture, _) => pictures.Enqueue([.. picture]);
        await viewer.setLocalDescription(viewer.createOffer(null));
        await Until(() => viewer.iceGatheringState == RTCIceGatheringState.complete);

        _view.Follow([new LiveOrder(One, Video: true, 1, Blur: false, OfferNo: 3, Offer: viewer.localDescription.sdp.ToString(), Servers: [])]);
        await Until(() => !_told.IsEmpty);
        Assert.True(_told.TryDequeue(out var told));
        Assert.Equal((One, 3, false), (told.Live!.Order, told.Live.OfferNo, told.Live.NoVideo));
        viewer.setRemoteDescription(new RTCSessionDescriptionInit { type = RTCSdpType.answer, sdp = told.Live.Answer });

        await Until(() => pictures.Count > 10, () => $"{viewer.connectionState} {pictures.Count}");
        Assert.Contains(5, Kinds(pictures.First()));
        Assert.True(_view.IsFilming);

        _view.Follow(null);
        await Until(() => viewer.connectionState != RTCPeerConnectionState.connected && !_view.IsFilming);
    }

    [Fact]
    public async Task Fresh_pictures_come_every_few_seconds_at_most_1280_wide_until_the_order_ends()
    {
        _view.Follow([new LiveOrder(One, Video: false, 0, Blur: false)]);
        await Until(() => _told.Count(t => t.LiveShot?.Screen == 1) >= 2);
        _view.Follow(null);

        var shot = _told.First().LiveShot!;
        using var opened = SKBitmap.Decode(shot.Picture);
        Assert.Equal((1, false), (shot.Screen, shot.Blurred));
        Assert.InRange(opened.Width, 300, 1280);
        await Task.Delay(500, TestContext.Current.CancellationToken);
        var before = _told.Count;
        await Task.Delay(4000, TestContext.Current.CancellationToken);
        Assert.Equal(before, _told.Count);
    }

    [Fact]
    public async Task An_offer_that_can_not_be_answered_says_that_there_is_no_video()
    {
        _view.Follow([new LiveOrder(One, Video: true, 1, Blur: false, OfferNo: 1, Offer: "v=0", Servers: [])]);
        await Until(() => !_told.IsEmpty);
        Assert.True(_told.First().Live!.NoVideo);
    }

    /// <summary>GitHub's machine has no speakers. Then a live view has no sound, and nothing else changes.</summary>
    [Fact]
    public void Without_speakers_there_is_no_sound_and_no_trouble()
    {
        using var stop = new CancellationTokenSource(TimeSpan.FromSeconds(2));
        var pieces = 0;
        Speakers.Listen(_ => pieces++, stop.Token);
        Assert.True(pieces > 0 || !stop.IsCancellationRequested, "It neither gave sound nor came back.");
    }
}
