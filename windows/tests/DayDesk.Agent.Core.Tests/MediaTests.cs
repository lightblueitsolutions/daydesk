using System.Buffers.Binary;
using System.Text;
using DayDesk.Agent.Core;
using Microsoft.Extensions.Time.Testing;
using Xunit;

namespace DayDesk.Agent.Tests;

/// <summary>M5: when pictures and clips are made, how they are kept, and how they reach the file store.</summary>
public sealed class MediaTests : IDisposable
{
    private static readonly WindowsAccount Asha = WindowsAccount.Of(@"DEMO-PC-01\asha", "S-1-5-21-1-1-1-1001");
    private static readonly WindowsAccount Ravi = WindowsAccount.Of(@"DEMO-PC-01\ravi", "S-1-5-21-1-1-1-1002");
    private static readonly DateTimeOffset Start = new(2027, 1, 4, 4, 0, 0, TimeSpan.Zero);
    private static readonly AccountRules Every5 = new(Record: true, Screenshots: new ScreenshotRules(5, Blur: false));
    private static readonly AccountRules Blurred = new(Record: true, Screenshots: new ScreenshotRules(5, Blur: true));
    private static readonly AccountRules Off = new(Record: true);

    private readonly string _folder = Directory.CreateTempSubdirectory("daydesk-media-").FullName;
    private readonly byte[] _key = Outbox.NewKey();
    private readonly FakeTimeProvider _time = new(Start);
    private readonly ServerClock _clock;
    private readonly MediaBox _box;
    private readonly CaptureDesk _desk;
    private readonly StandInServer _server = new();

    public MediaTests()
    {
        _clock = new ServerClock(_time);
        _clock.Learn(Start);
        _box = new MediaBox(_folder, _key, leaveFree: 0);
        _desk = new CaptureDesk(_time, _clock, _box, later: TimeSpan.FromSeconds(40));
    }

    public void Dispose() => Directory.Delete(_folder, recursive: true);

    private static SignedIn At(WindowsAccount who, bool locked = false) => new(1, who, InFront: true, locked);

    private static byte[] WebP(int length = 5000)
    {
        var file = new byte[length];
        Random.Shared.NextBytes(file);
        "RIFF"u8.CopyTo(file);
        "WEBP"u8.CopyTo(file.AsSpan(8));
        return file;
    }

    private static TakenPicture Picture(ShotOrder order, int screen = 1) => new(order.Id, screen, order.Blur, WebP(), WebP(300));

    /// <summary>Lives through some seconds. A helper with two screens brings each picture at once.</summary>
    private void Live(int seconds, WindowsAccount who, bool brings = true)
    {
        for (var i = 0; i < seconds; i++)
        {
            _time.Advance(TimeSpan.FromSeconds(1));
            _desk.Tick();
            if (brings && _desk.OrdersFor(who).Shot is { } order)
            {
                foreach (var screen in order.Screen == 0 ? new[] { 1, 2 } : [order.Screen])
                {
                    _desk.Take(who, Picture(order, screen));
                }
            }
        }
    }

    private MediaSender Sender() => new(_server, _box, _time, _ => StandInServer.IssuedKey);

    private MediaItem Keep(DateTimeOffset at, ShotReason reason = ShotReason.Schedule, int size = 5000)
    {
        var item = new MediaItem(Guid.NewGuid(), MediaKind.Screenshot, at, Asha.Fingerprint, 1, 0, Reason: reason);
        _box.PutShot(item, WebP(size), WebP(300));
        return _box.Waiting().Single(i => i.Id == item.Id);
    }

    private static string Text(Stream file)
    {
        using var reader = new StreamReader(file, Encoding.Latin1);
        return reader.ReadToEnd();
    }

    // ---- when

    [Fact]
    public void A_picture_of_each_screen_is_taken_at_the_set_frequency()
    {
        _desk.SetFront(At(Asha), Every5);
        Live(3600, Asha);

        var shots = _box.Waiting();
        Assert.Equal(26, shots.Count);
        var times = shots.Where(s => s.Screen == 1).Select(s => s.At).Order().ToList();
        Assert.Equal((Start.AddSeconds(1), Start.AddSeconds(40)), (times[0], times[1]));
        Assert.All(times.Skip(1).Zip(times.Skip(2)), two => Assert.Equal(TimeSpan.FromMinutes(5), two.Second - two.First));
        Assert.Equal(times, shots.Where(s => s.Screen == 2).Select(s => s.At).Order());
        Assert.All(shots, s => Assert.Equal((Asha.Fingerprint, ShotReason.Schedule, false), (s.Account, s.Reason, s.Blurred)));
    }

    [Fact]
    public void Nothing_is_taken_of_a_locked_screen_or_when_screenshots_are_off_or_nobody_may_be_recorded()
    {
        _desk.SetFront(At(Asha, locked: true), Every5);
        Live(700, Asha);
        _desk.SetFront(At(Asha), Off);
        Live(700, Asha);
        _desk.SetFront(At(Asha), null);
        Live(700, Asha);
        _desk.SetFront(null, null);
        Live(700, Asha);

        Assert.Empty(_box.Waiting());
    }

    [Fact]
    public void Someone_who_comes_back_has_their_picture_then_and_one_for_each_stretch_only()
    {
        _desk.SetFront(At(Asha), Every5 with { Screenshots = new ScreenshotRules(60, false) });
        Live(10, Asha);
        for (var i = 0; i < 20; i++)
        {
            _desk.SetFront(At(Asha, locked: true), Every5);
            Live(10, Asha);
            _desk.SetFront(At(Asha), Every5 with { Screenshots = new ScreenshotRules(60, false) });
            Live(10, Asha);
        }

        Assert.Equal(2, _box.Waiting().Count(s => s.Screen == 1));
    }

    [Fact]
    public void What_a_helper_brings_without_an_order_counts_for_nothing()
    {
        _desk.SetFront(At(Asha), Blurred);
        _time.Advance(TimeSpan.FromSeconds(1));
        _desk.Tick();
        var order = _desk.OrdersFor(Asha).Shot!;
        Assert.Null(_desk.OrdersFor(Ravi).Shot);

        _desk.Take(Ravi, Picture(order));
        _desk.Take(Asha, Picture(order with { Id = Guid.NewGuid() }));
        _desk.Take(Asha, Picture(order) with { Blurred = false });
        _desk.Take(Asha, Picture(order) with { Picture = new byte[5000] });
        _desk.Take(Asha, Picture(order) with { Picture = WebP(800_000) });
        _desk.Take(Asha, Picture(order, screen: 17));
        Assert.Empty(_box.Waiting());

        _desk.Take(Asha, Picture(order));
        _desk.Take(Asha, Picture(order)); // The same screen again.
        Assert.True(Assert.Single(_box.Waiting()).Blurred);
    }

    [Fact]
    public void A_picture_that_was_ordered_before_the_blur_came_on_isnt_kept()
    {
        _desk.SetFront(At(Asha), Every5);
        Live(1, Asha, brings: false);
        var order = _desk.OrdersFor(Asha).Shot!;
        _desk.SetFront(At(Asha), Blurred);
        _desk.Take(Asha, Picture(order));

        Assert.Empty(_box.Waiting());
    }

    [Fact]
    public void A_screenshot_that_was_asked_for_has_the_id_of_its_command_and_is_taken_once()
    {
        var command = new AgentCommand(AgentCommand.CaptureNow, Guid.NewGuid(), Screen: 2);
        _desk.SetFront(At(Asha), Every5);
        Live(30, Asha);
        _desk.Follow([command, new AgentCommand("something_new", Guid.NewGuid())]);
        Live(30, Asha, brings: false); // The first time nothing comes, so it is tried again.
        Live(30, Asha);

        Assert.Single(_box.Waiting(), s => s.Reason == ShotReason.OnDemand);
        var shot = _box.Waiting()[0]; // It goes before the others.
        Assert.Equal((command.Id, 2, ShotReason.OnDemand), (shot.Id, shot.Screen, shot.Reason));
        _box.Remove(shot.Id);
        Live(60, Asha);
        Assert.DoesNotContain(_box.Waiting(), s => s.Id == command.Id);
    }

    // ---- clips

    private readonly AgentCommand _record = new(AgentCommand.Record, Guid.NewGuid(), Screen: 1, Seconds: 120);

    private ClipOrder Begin(AccountRules? rules = null)
    {
        _desk.SetFront(At(Asha), rules ?? Every5);
        _desk.Follow([_record]);
        Live(1, Asha);
        var order = _desk.OrdersFor(Asha).Clip!;
        _desk.Take(Asha, new ClipNews(order.Id, Began: true));
        return order;
    }

    private void Bring(int seconds, params string[] pieces)
    {
        for (var i = 0; i < pieces.Length; i++)
        {
            _desk.Take(Asha, new ClipNews(_record.Id, Number: i, Bytes: Encoding.Latin1.GetBytes(pieces[i]), IsLast: i == pieces.Length - 1, Seconds: seconds));
        }
    }

    private MediaItem? TheClip() => _box.Waiting().SingleOrDefault(i => i.Kind == MediaKind.Clip);

    [Fact]
    public void A_clip_is_kept_with_its_start_its_length_and_its_command()
    {
        Assert.Equal(new ClipOrder(_record.Id, 1, 120, Blur: false), Begin());
        var began = _time.GetUtcNow();
        Live(120, Asha);
        Bring(120, "one", "two", "three");

        var clip = TheClip()!;
        Assert.Equal((_record.Id, began, 120, 1, 11L, Asha.Fingerprint), (clip.Id, clip.At, clip.Seconds, clip.Screen, clip.Bytes, clip.Account));
        Assert.Equal("onetwothree", Text(_box.Open(clip)!));
        Live(5, Asha);
        Assert.Null(_desk.OrdersFor(Asha).Clip); // It isn't made a second time.
    }

    [Fact]
    public void A_clip_gets_longer_and_shorter_and_ends_when_it_is_told_to()
    {
        Begin();
        _desk.Follow([_record with { Seconds = 240 }]);
        Live(1, Asha);
        Assert.Equal(240, _desk.OrdersFor(Asha).Clip!.Seconds);
        Live(30, Asha);
        _desk.Follow([_record with { Stop = true }]);
        Live(1, Asha);
        Assert.Null(_desk.OrdersFor(Asha).Clip);
        Live(3, Asha);
        Bring(500, "all"); // It can't be longer than the time that went by.

        Assert.InRange(TheClip()!.Seconds, 31, 34);
    }

    [Theory]
    [InlineData("another account")]
    [InlineData("locked")]
    [InlineData("off")]
    [InlineData("blur")]
    public void A_clip_ends_when_it_may_not_go_on_and_what_there_is_counts(string why)
    {
        Begin();
        Live(20, Asha);
        _ = why switch
        {
            "another account" => Set(At(Ravi), Every5),
            "locked" => Set(At(Asha, locked: true), Every5),
            "off" => Set(At(Asha), Off),
            _ => Set(At(Asha), Blurred),
        };
        Live(1, Ravi);
        Assert.Equal((null, null), (_desk.OrdersFor(Asha).Clip, _desk.OrdersFor(Ravi).Clip));
        Bring(20, "all");
        Assert.Equal(20, TheClip()!.Seconds);

        bool Set(SignedIn who, AccountRules rules)
        {
            _desk.SetFront(who, rules);
            return true;
        }
    }

    [Fact]
    public void No_clip_is_made_when_screenshots_are_off_and_a_blurred_one_when_they_are_blurred()
    {
        _desk.SetFront(At(Asha), Off);
        _desk.Follow([_record]);
        Live(5, Asha);
        Assert.Null(_desk.OrdersFor(Asha).Clip);

        Assert.True(Begin(Blurred).Blur);
    }

    /// <summary>One check-in can bring both. What it says about blur counts at once, not only at the next look at who is in front.</summary>
    [Fact]
    public void A_command_never_goes_by_older_settings_than_those_it_came_with()
    {
        _desk.SetFront(At(Asha), Every5);
        _desk.Follow([_record, new AgentCommand(AgentCommand.CaptureNow, Guid.NewGuid(), Screen: 1)], person => person.Account == Asha ? Blurred : null);
        _time.Advance(TimeSpan.FromSeconds(1));
        Assert.True(_desk.Tick());
        Assert.Equal((true, true), (_desk.OrdersFor(Asha).Clip!.Blur, _desk.OrdersFor(Asha).Shot!.Blur));

        _desk.Follow([_record], _ => null);
        Assert.Equal((null, null), _desk.OrdersFor(Asha));
    }

    [Fact]
    public void A_clip_that_cant_be_made_isnt_tried_again_and_the_log_says_why_in_one_line()
    {
        _desk.SetFront(At(Asha), Every5);
        _desk.Follow([_record]);
        Live(2, Asha);
        var order = _desk.OrdersFor(Asha).Clip!;
        _desk.Take(Asha, new ClipNews(order.Id, Failed: true, Problem: "No encoder\r\nfaked line " + new string('x', 500)));
        Live(60, Asha);
        Assert.Null(_desk.OrdersFor(Asha).Clip);
        Assert.StartsWith("no clip could be made: No encoderfaked line xxx", _desk.Problem, StringComparison.Ordinal);
        Assert.InRange(_desk.Problem!.Length, 1, 150);
    }

    [Fact]
    public void One_that_is_stopped_before_it_began_isnt_made_and_a_second_one_waits_for_the_first()
    {
        var second = _record with { Id = Guid.NewGuid() };
        var never = _record with { Id = Guid.NewGuid(), Stop = true };
        _desk.SetFront(At(Asha), Every5);
        _desk.Follow([never, _record, second]);
        Live(1, Asha);
        Assert.Equal(_record.Id, _desk.OrdersFor(Asha).Clip!.Id);
        _desk.Take(Asha, new ClipNews(_record.Id, Began: true));
        Live(30, Asha);
        Bring(30, "all");
        _desk.Follow([never with { Stop = false }, second]);
        Live(1, Asha);

        Assert.Equal(second.Id, _desk.OrdersFor(Asha).Clip!.Id);
    }

    [Fact]
    public void A_clip_in_the_wrong_order_or_of_a_helper_that_ended_leaves_nothing_behind()
    {
        Begin();
        Live(10, Asha);
        _desk.Take(Asha, new ClipNews(_record.Id, Number: 0, Bytes: [1]));
        _desk.Take(Asha, new ClipNews(_record.Id, Number: 2, Bytes: [3], IsLast: true, Seconds: 5));
        Assert.NotNull(_desk.Problem);
        _box.Clear();
        Assert.Null(TheClip());

        var other = _record with { Id = Guid.NewGuid() };
        _desk.Follow([other]);
        Live(1, Asha);
        _desk.Take(Asha, new ClipNews(other.Id, Began: true));
        _desk.Take(Asha, new ClipNews(other.Id, Number: 0, Bytes: [1]));
        _desk.HelperEnded(Asha);
        Assert.DoesNotContain(Directory.GetFiles(_folder), f => f.EndsWith(".whole", StringComparison.Ordinal) && f.Contains($"{other.Id:N}", StringComparison.Ordinal));
        Assert.Null(TheClip());
    }

    // ---- on the PC

    [Fact]
    public void What_waits_can_only_be_read_with_the_programs_key_and_only_whole()
    {
        var item = Keep(Start);
        var again = new MediaBox(_folder, _key, leaveFree: 0);
        Assert.Equal(item, Assert.Single(again.Waiting()));
        Assert.StartsWith("RIFF", Text(again.Open(item)!), StringComparison.Ordinal);
        Assert.All(Directory.GetFiles(_folder), f => Assert.DoesNotContain("RIFF", File.ReadAllText(f, Encoding.Latin1), StringComparison.Ordinal));

        var whole = Directory.GetFiles(_folder, "*.whole").Single();
        var bytes = File.ReadAllBytes(whole);
        bytes[^1] ^= 1;
        File.WriteAllBytes(whole, bytes);
        Assert.Throws<InvalidDataException>(() => Text(again.Open(item)!));

        Assert.Empty(new MediaBox(_folder, Outbox.NewKey(), leaveFree: 0).Waiting());
        Assert.Empty(Directory.GetFiles(_folder)); // What nobody can read any more goes away.
    }

    [Fact]
    public void A_large_file_is_the_same_after_it_was_sealed_and_cant_be_cut_short()
    {
        var path = Path.Combine(_folder, "large");
        var bytes = new byte[(3 << 20) + 17];
        Random.Shared.NextBytes(bytes);
        using (var writer = new SealedWriter(path, _key, "large"))
        {
            foreach (var piece in bytes.Chunk(700_001))
            {
                writer.Append(piece);
            }

            writer.Finish();
        }

        using (var reader = new SealedReader(path, _key, "large", bytes.Length))
        {
            using var copy = new MemoryStream();
            reader.CopyTo(copy);
            Assert.True(copy.ToArray().AsSpan().SequenceEqual(bytes));
        }

        var file = File.ReadAllBytes(path);
        File.WriteAllBytes(path, file[..((1 << 20) + 32)]); // Exactly after the first piece.
        using var cut = new SealedReader(path, _key, "large", bytes.Length);
        Assert.Throws<InvalidDataException>(() => cut.CopyTo(Stream.Null));
    }

    [Fact]
    public void When_there_is_no_room_the_oldest_screenshots_go_first()
    {
        var box = new MediaBox(Path.Combine(_folder, "small"), _key, most: 300_000_000, leaveFree: 1000, free: () => 1_000_000_000);
        MediaItem Put(int minute, MediaKind kind)
        {
            var item = new MediaItem(Guid.NewGuid(), kind, Start.AddMinutes(minute), Asha.Fingerprint, 1, 0);
            if (kind == MediaKind.Clip)
            {
                using var clip = box.StartClip(item.Id);
                clip.Append(new byte[1000]);
                clip.Finish(item);
            }
            else
            {
                box.PutShot(item, new byte[60_000_000], new byte[10]);
            }

            return item;
        }

        var clip = Put(0, MediaKind.Clip);
        var shots = Enumerable.Range(1, 5).Select(i => Put(i, MediaKind.Screenshot).Id).ToList();
        Assert.Equal(shots.Skip(1).Prepend(clip.Id), box.Waiting().Select(i => i.Id));

        var full = new MediaBox(Path.Combine(_folder, "full"), _key, leaveFree: 1000, free: () => 900);
        Assert.Throws<IOException>(() => full.PutShot(clip with { Kind = MediaKind.Screenshot }, new byte[10], new byte[10]));
    }

    [Fact]
    public void After_a_week_nothing_is_left()
    {
        Keep(Start);
        Keep(Start.AddDays(2));
        _box.Clean(Start.AddDays(8));
        Assert.Single(_box.Waiting());
    }

    [Fact]
    public void A_guessed_time_is_put_right_before_anything_is_sent()
    {
        var clock = new ServerClock(_time);
        var desk = new CaptureDesk(_time, clock, _box);
        desk.SetFront(At(Asha), Every5);
        _time.Advance(TimeSpan.FromSeconds(1));
        desk.Tick();
        desk.Take(Asha, Picture(desk.OrdersFor(Asha).Shot!));
        Assert.Empty(_box.Waiting());

        clock.Learn(_time.GetUtcNow().AddMinutes(-17));
        desk.Tick();
        Assert.Equal(Start.AddSeconds(1).AddMinutes(-17), Assert.Single(_box.Waiting()).At);
    }

    // ---- to the file store

    [Fact]
    public async Task Pictures_go_with_their_small_copies_what_was_asked_for_first_and_then_the_oldest()
    {
        var second = Keep(Start.AddMinutes(2));
        var first = Keep(Start.AddMinutes(1));
        var asked = Keep(Start.AddMinutes(3), ShotReason.OnDemand);
        await Sender().RunOnceAsync(CancellationToken.None);

        Assert.Equal([asked.Id, first.Id, second.Id], _server.MediaThere);
        Assert.Equal(new UploadLinkRequest(first.Id, MediaKind.Screenshot, first.At, Asha.Fingerprint, 1, 5000, 300, false, ShotReason.Schedule), _server.LinksAsked[1]);
        Assert.Equal(("image/webp", 5000), (_server.Files[$"{first.Id}/picture"].Type, _server.Files[$"{first.Id}/picture"].Bytes.Length));
        Assert.Equal(300, _server.Files[$"{first.Id}/small"].Bytes.Length);
        Assert.Empty(Directory.GetFiles(_folder));
    }

    [Fact]
    public async Task A_clip_goes_the_same_way()
    {
        Begin();
        Live(60, Asha, brings: false);
        Bring(60, "a clip");
        await Sender().RunOnceAsync(CancellationToken.None);

        Assert.Equal("video/mp4", _server.Files[$"{_record.Id}/clip"].Type);
        Assert.Contains(_record.Id, _server.MediaThere);
    }

    [Fact]
    public async Task What_couldnt_be_sent_stays_and_goes_later()
    {
        var item = Keep(Start);
        var sender = Sender();
        _server.IsOnline = false;
        Assert.Equal(TimeSpan.FromSeconds(10), await sender.RunOnceAsync(CancellationToken.None));
        _time.Advance(TimeSpan.FromSeconds(10));
        Assert.Equal(TimeSpan.FromSeconds(20), await sender.RunOnceAsync(CancellationToken.None));
        _time.Advance(TimeSpan.FromSeconds(20));
        _server.IsOnline = true;
        _server.IsBusy = true;
        Assert.Equal(TimeSpan.FromMinutes(10), await sender.RunOnceAsync(CancellationToken.None));
        _server.IsBusy = false;
        _time.Advance(TimeSpan.FromMinutes(9));
        var asked = _server.LinksAsked.Count;
        Assert.Equal(TimeSpan.FromMinutes(1), await sender.RunOnceAsync(CancellationToken.None));
        Assert.Equal(asked, _server.LinksAsked.Count);
        _time.Advance(TimeSpan.FromMinutes(1));
        _server.LinksHaveEnded = true;
        await sender.RunOnceAsync(CancellationToken.None);
        Assert.Equal(item, Assert.Single(_box.Waiting()));

        _server.LinksHaveEnded = false;
        _server.GaveUp = true; // The site waited for a day. It is sent again from the start.
        await sender.RunOnceAsync(CancellationToken.None);
        Assert.Equal([item.Id], _server.MediaThere);
        Assert.Empty(_box.Waiting());
    }

    [Fact]
    public async Task What_the_site_never_takes_is_deleted_and_blocks_nothing()
    {
        var never = Keep(Start);
        var good = Keep(Start.AddMinutes(1));
        _server.NeverTakes = never.Id;
        var sender = Sender();
        await sender.RunOnceAsync(CancellationToken.None);

        Assert.Equal([good.Id], _server.MediaThere);
        Assert.Equal(1, sender.Refused);
        Assert.Empty(_box.Waiting());
    }

    [Fact]
    public async Task A_damaged_picture_is_deleted_and_blocks_nothing()
    {
        Keep(Start);
        File.WriteAllBytes(Directory.GetFiles(_folder, "*.whole").Single(), new byte[100]);
        var good = Keep(Start.AddMinutes(1));
        await Sender().RunOnceAsync(CancellationToken.None);

        Assert.Equal([good.Id], _server.MediaThere);
        Assert.Empty(Directory.GetFiles(_folder));
    }

    [Fact]
    public async Task What_an_account_did_waits_until_the_site_has_heard_of_it()
    {
        Keep(Start);
        await new MediaSender(_server, _box, _time, _ => null).RunOnceAsync(CancellationToken.None);

        Assert.Empty(_server.LinksAsked);
        Assert.Single(_box.Waiting());
    }

    // ---- the index of a clip

    private static byte[] Part(string kind, params byte[][] inside)
    {
        var body = inside.SelectMany(b => b).ToArray();
        var part = new byte[8 + body.Length];
        BinaryPrimitives.WriteInt32BigEndian(part, part.Length);
        Encoding.ASCII.GetBytes(kind).CopyTo(part, 4);
        body.CopyTo(part, 8);
        return part;
    }

    private static byte[] Number(int number)
    {
        var bytes = new byte[4];
        BinaryPrimitives.WriteInt32BigEndian(bytes, number);
        return bytes;
    }

    private static byte[] Clip(int place) =>
    [
        .. Part("ftyp", "mp42"u8.ToArray()), .. Part("mdat", "the pictures"u8.ToArray()),
        .. Part("moov", Part("mvhd", Number(7)), Part("trak", Part("mdia", Part("minf", Part("stbl", Part("stco", Number(0), Number(1), Number(place))))))),
    ];

    [Fact]
    public void The_index_of_a_clip_comes_first_and_still_points_at_the_pictures()
    {
        const int place = 12 + 8;
        var clip = Clip(place);
        Assert.Equal("the pictures", Encoding.ASCII.GetString(clip, place, 12));

        var better = Mp4.IndexFirst(clip);
        Assert.Equal(["ftyp", "moov", "mdat"], Mp4.Kinds(better));
        Assert.Equal(clip.Length, better.Length);
        var at = Encoding.Latin1.GetString(better).IndexOf("stco", StringComparison.Ordinal) + 12;
        Assert.Equal("the pictures", Encoding.ASCII.GetString(better, BinaryPrimitives.ReadInt32BigEndian(better.AsSpan(at)), 12));
        Assert.Same(better, Mp4.IndexFirst(better));
    }

    [Fact]
    public void A_clip_that_is_cut_off_is_no_clip()
    {
        var clip = Clip(20);
        Assert.Throws<InvalidDataException>(() => Mp4.IndexFirst(clip[..^3]));
        Assert.Throws<InvalidDataException>(() => Mp4.IndexFirst([.. Part("ftyp"), .. Part("mdat")]));
    }
}
