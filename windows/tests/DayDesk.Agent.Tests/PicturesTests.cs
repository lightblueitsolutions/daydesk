using System.Collections.Concurrent;
using System.Diagnostics;
using DayDesk.Agent.Core;
using DayDesk.Agent.Helper;
using SkiaSharp;
using Xunit;

namespace DayDesk.Agent.Tests;

/// <summary>M5: pictures and clips, made by the real Windows from the real screen.</summary>
public sealed class PicturesTests
{
    private static readonly string Library = Directory.CreateTempSubdirectory("daydesk-test-").FullName;

    static PicturesTests()
    {
        PictureLibrary.LayBeside(Library);
        PictureLibrary.LoadFrom(Library);
    }

    [Fact]
    public void The_library_is_laid_down_once()
    {
        PictureLibrary.LayBeside(Library);
        Assert.Equal("libSkiaSharp.dll", Path.GetFileName(Assert.Single(Directory.GetFiles(Library))));
    }

    [Fact]
    public void A_picture_is_the_whole_screen_and_its_small_copy_is_320_wide()
    {
        var place = Screens.InOrder().First().Bounds;
        using var camera = new Camera(place);
        using var screen = camera.Take();
        var (picture, small) = Pictures.Write(screen, blur: false);

        using var opened = SKBitmap.Decode(picture);
        using var openedSmall = SKBitmap.Decode(small);
        Assert.Equal((place.Width, place.Height), (opened.Width, opened.Height));
        Assert.Equal((320, 320 * place.Height / place.Width), (openedSmall.Width, openedSmall.Height));
        Assert.InRange(picture.Length, 500, 250_000);
        Assert.InRange(small.Length, 100, 100_000);
    }

    [Fact]
    public void A_large_screen_becomes_1920_and_stays_below_the_limit()
    {
        using var snow = Drawn(3840, 2160, (x, y) => (byte)Random.Shared.Next(256));
        var (picture, small) = Pictures.Write(snow, blur: false);
        Assert.InRange(picture.Length, 1, 700_000);
        Assert.InRange(small.Length, 1, 200_000);

        using var calm = Drawn(3840, 2160, (x, y) => (byte)(x / 100));
        using var opened = SKBitmap.Decode(Pictures.Write(calm, blur: false).Picture);
        Assert.Equal((1920, 1080), (opened.Width, opened.Height));
    }

    [Fact]
    public void Nothing_can_be_read_on_a_blurred_picture()
    {
        // Lines as thick as those of large letters.
        using var lines = Drawn(1920, 1080, (x, y) => (byte)(x / 6 % 2 * 255));
        Assert.True(Contrast(Pictures.Write(lines, blur: false).Picture) > 200);
        Assert.InRange(Contrast(Pictures.Write(lines, blur: true).Picture), 0, 40);
        Assert.InRange(Contrast(Pictures.Write(lines, blur: true).Small), 0, 40);

        static int Contrast(byte[] picture)
        {
            using var opened = SKBitmap.Decode(picture);
            var row = Enumerable.Range(20, opened.Width - 40).Select(x => (int)opened.GetPixel(x, opened.Height / 2).Green).ToList();
            return row.Max() - row.Min();
        }
    }

    [Fact]
    public void Colours_are_those_that_films_use()
    {
        Assert.Equal((235, 128, 128), Of(SKColors.White));
        Assert.Equal((16, 128, 128), Of(SKColors.Black));
        Assert.Equal((63, 102, 240), Of(SKColors.Red));

        static (int Light, int Blue, int Red) Of(SKColor colour)
        {
            using var picture = new SKBitmap(new SKImageInfo(4, 4, SKColorType.Bgra8888, SKAlphaType.Opaque));
            picture.Erase(colour);
            var film = new byte[24];
            MediaFoundation.ToNv12(picture, film);
            return (film[0], film[16], film[17]);
        }
    }

    [Fact]
    public async Task A_clip_is_a_film_with_its_index_in_front()
    {
        var news = new ConcurrentQueue<ClipNews>();
        var over = new TaskCompletionSource();
        var maker = new ClipMaker(n =>
        {
            news.Enqueue(n);
            if (n.IsLast || n.Failed)
            {
                over.TrySetResult();
            }

            return Task.CompletedTask;
        }, new LastPictures());
        var order = new ClipOrder(Guid.NewGuid(), Screen: 1, Seconds: 60, Blur: false);
        maker.Follow(order);
        await Task.Delay(2500, TestContext.Current.CancellationToken);
        maker.Follow(order with { Seconds = 3 });
        await over.Task.WaitAsync(TimeSpan.FromSeconds(20), TestContext.Current.CancellationToken);

        var all = news.ToList();
        Assert.True(all[0].Began, all[0].Problem);
        Assert.All(all, n => Assert.Equal((order.Id, false), (n.Order, n.Failed)));
        Assert.Equal(Enumerable.Range(0, all.Count - 1), all.Skip(1).Select(n => n.Number));
        Assert.Equal((true, 3), (all[^1].IsLast, all[^1].Seconds));
        var clip = all.Skip(1).SelectMany(n => n.Bytes!).ToArray();
        var kinds = Mp4.Kinds(clip).ToList();
        Assert.Equal("ftyp", kinds[0]);
        Assert.True(kinds.IndexOf("moov") < kinds.IndexOf("mdat"), string.Join(' ', kinds));
    }

    [Fact]
    public async Task A_clip_about_words_opens_with_what_was_on_the_screen_before()
    {
        using var last = new LastPictures();
        last.Take(isWanted: true);
        await Task.Delay(5000, TestContext.Current.CancellationToken);
        last.Take(isWanted: false);
        Assert.InRange(last.Of(1, TimeSpan.FromSeconds(30)).Count, 3, 6);
        Assert.Empty(last.Of(2, TimeSpan.FromSeconds(30)));
        var oldest = last.Of(1, TimeSpan.FromSeconds(30))[0].TakenAt;
        long begunAt = 0;

        var (begun, all) = await MakeAsync(new ClipOrder(Guid.NewGuid(), Screen: 1, Seconds: 2, Blur: true, Before: 30));
        // Everything since the oldest picture, however long this PC takes to begin a film.
        var since = (int)Math.Ceiling(Stopwatch.GetElapsedTime(oldest, begunAt).TotalSeconds);
        Assert.InRange(since, 4, 30);
        Assert.InRange(begun.Before, since - 1, since);
        Assert.InRange(all.Seconds, begun.Before + 1, begun.Before + 3);
        Assert.Equal(0, (await MakeAsync(new ClipOrder(Guid.NewGuid(), Screen: 1, Seconds: 1, Blur: false))).Began.Before);
        last.Forget();
        Assert.Empty(last.Of(1, TimeSpan.FromSeconds(30)));

        async Task<(ClipNews Began, ClipNews Last)> MakeAsync(ClipOrder order)
        {
            var news = new ConcurrentQueue<ClipNews>();
            var over = new TaskCompletionSource();
            new ClipMaker(n =>
            {
                if (n.Began && begunAt == 0)
                {
                    begunAt = Stopwatch.GetTimestamp();
                }

                news.Enqueue(n);
                if (n.IsLast || n.Failed)
                {
                    over.TrySetResult();
                }

                return Task.CompletedTask;
            }, last).Follow(order);
            await over.Task.WaitAsync(TimeSpan.FromSeconds(20), TestContext.Current.CancellationToken);
            Assert.All(news, n => Assert.False(n.Failed, n.Problem));
            return (news.First(), news.Last());
        }
    }

    [Fact]
    public async Task A_clip_of_a_screen_that_isnt_there_fails_and_says_so()
    {
        var said = new TaskCompletionSource<ClipNews>();
        new ClipMaker(n =>
        {
            said.TrySetResult(n);
            return Task.CompletedTask;
        }, new LastPictures()).Follow(new ClipOrder(Guid.NewGuid(), Screen: 9, Seconds: 2, Blur: false));
        Assert.True((await said.Task.WaitAsync(TimeSpan.FromSeconds(10), TestContext.Current.CancellationToken)).Failed);
    }

    private static SKBitmap Drawn(int width, int height, Func<int, int, byte> light)
    {
        var pixels = new byte[width * height * 4];
        for (var i = 0; i < width * height; i++)
        {
            pixels.AsSpan(i * 4, 3).Fill(light(i % width, i / width));
            pixels[(i * 4) + 3] = 255;
        }

        var picture = new SKBitmap(new SKImageInfo(width, height, SKColorType.Bgra8888, SKAlphaType.Opaque));
        System.Runtime.InteropServices.Marshal.Copy(pixels, 0, picture.GetPixels(), pixels.Length);
        return picture;
    }
}
