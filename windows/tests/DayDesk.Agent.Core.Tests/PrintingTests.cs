using System.Buffers.Binary;
using DayDesk.Agent.Core;
using Microsoft.Extensions.Time.Testing;
using Xunit;

namespace DayDesk.Agent.Tests;

/// <summary>M13: print jobs with the images of their pages, and the text that was read on a picture.</summary>
public sealed class PrintingTests : IDisposable
{
    private static readonly WindowsAccount Asha = WindowsAccount.Of(@"DEMO-PC-01\asha", "S-1-5-21-1-1-1-1001");
    private static readonly WindowsAccount Ravi = WindowsAccount.Of(@"DEMO-PC-01\ravi", "S-1-5-21-1-1-1-1002");
    private static readonly DateTimeOffset Start = new(2027, 1, 4, 4, 0, 0, TimeSpan.Zero);

    private readonly string _folder = Directory.CreateTempSubdirectory("daydesk-print-").FullName;
    private readonly byte[] _key = Outbox.NewKey();
    private readonly FakeTimeProvider _time = new(Start);
    private readonly StandInServer _server = new();
    private readonly MemoryStore _store = new() { DeviceKey = StandInServer.IssuedKey };
    private readonly Outbox _outbox;
    private readonly MediaBox _box;
    private readonly AgentLoop _loop;
    private readonly PrintDesk _desk;
    private readonly MediaSender _sender;

    public PrintingTests()
    {
        _outbox = new Outbox(Path.Combine(_folder, "waiting"), _key);
        _box = new MediaBox(Path.Combine(_folder, "pictures"), _key, leaveFree: 0);
        _loop = new AgentLoop(_server, _store, _time, new PcFacts("DEMO-PC-01", "10.0", "0.1.0"), StandInServer.GoodCode, _outbox);
        _desk = new PrintDesk(_time, _loop.Clock, _outbox, _box);
        _sender = new MediaSender(_server, _box, _time, _loop.KeyFor, _outbox.Has);
        _store.AccountsNamed.Add(Asha.Fingerprint);
        _server.ServerTime = Start;
        _server.Settings = Settings(wholePc: true);
    }

    public void Dispose() => Directory.Delete(_folder, recursive: true);

    private static AgentSettings Settings(bool wholePc, bool record = true) => new(
        Version: wholePc ? 1 : 2, Record: true, Company: "Demo Exports Private Limited", NoticeVersion: 1, WholePcSignals: wholePc,
        OtherAccounts: new AccountRules(record));

    private static PrintNews Bill(Guid? job = null, bool images = true) =>
        new(job ?? Guid.NewGuid(), TimeSpan.FromSeconds(4), "Shipping bill.pdf", "Port-Laser-01", 3, 2, Colour: false, "Adobe Acrobat", images);

    private static byte[] WebP(int length = 5000)
    {
        var file = new byte[length];
        Random.Shared.NextBytes(file);
        "RIFF"u8.CopyTo(file);
        "WEBP"u8.CopyTo(file.AsSpan(8));
        return file;
    }

    private Task Round() => _loop.RunOnceAsync(CancellationToken.None);

    private Task Send() => _sender.RunOnceAsync(CancellationToken.None);

    private List<PrintJob> Printed => [.. _server.Batches.Values.SelectMany(b => b.Prints ?? [])];

    private List<PageLinkRequest> PagesAsked => [.. _server.LinksAsked.OfType<PageLinkRequest>()];

    /// <summary>Test 3 of M13.</summary>
    [Fact]
    public async Task A_print_job_arrives_with_all_that_is_known_of_it()
    {
        await Round();
        _time.Advance(TimeSpan.FromSeconds(10));
        _desk.Take(Asha, Bill());
        await Round();

        var job = Assert.Single(Printed);
        Assert.Equal(
            new PrintJob(job.Id, Start.AddSeconds(6), Asha.Fingerprint, "Shipping bill.pdf", "Port-Laser-01", 3, 2, false, "Adobe Acrobat", true), job);
        Assert.Empty(_outbox.Waiting());
    }

    [Fact]
    public async Task The_image_of_a_page_goes_after_its_print_job_and_never_before()
    {
        await Round();
        var bill = Bill();
        _desk.Take(Asha, bill);
        _desk.Take(Asha, new PrintedPage(bill.Job, 1, WebP()));
        _desk.Take(Asha, new PrintedPage(bill.Job, 2, WebP()));
        await Send();
        Assert.Empty(PagesAsked);

        await Round();
        await Send();
        Assert.Equal([1, 2], PagesAsked.Select(p => p.Page));
        Assert.All(PagesAsked, p => Assert.Equal((Printed[0].Id, 5000), (p.Print, p.Bytes)));
        Assert.Equal(2, _server.Files.Count);
        Assert.All(_server.Texts.Values, Assert.Null);
        Assert.Empty(_box.Waiting());
    }

    /// <summary>The same after a restart, and when the time was only put right later.</summary>
    [Fact]
    public async Task Without_internet_both_wait_and_arrive_in_the_right_order_with_the_right_time()
    {
        _server.ServerTime = Start.AddDays(-3);
        var recorder = new Recorder(_time, _loop.Clock, _outbox);
        var capture = new CaptureDesk(_time, _loop.Clock, _box);
        var bill = Bill();
        _desk.Take(Asha, bill);
        _desk.Take(Asha, new PrintedPage(bill.Job, 1, WebP()));
        await Send();
        Assert.Empty(PagesAsked);

        await Round();
        recorder.Tick();
        await Send();
        Assert.Empty(PagesAsked);
        await Round();
        await Send();
        Assert.Empty(PagesAsked);
        capture.Tick();
        Assert.Equal(Start.AddDays(-3), Assert.Single(_box.Waiting()).At);
        await new MediaSender(_server, new MediaBox(Path.Combine(_folder, "pictures"), _key, leaveFree: 0), _time, _loop.KeyFor, _outbox.Has)
            .RunOnceAsync(CancellationToken.None);
        Assert.Equal(Start.AddDays(-3).AddSeconds(-4), Assert.Single(Printed).At);
        Assert.Single(PagesAsked);
    }

    [Fact]
    public async Task Pages_of_a_job_that_the_site_refused_go_away()
    {
        await Round();
        var bill = Bill();
        _desk.Take(Asha, bill);
        _desk.Take(Asha, new PrintedPage(bill.Job, 1, WebP()));
        foreach (var part in _outbox.Waiting())
        {
            _outbox.Remove(part);
        }

        await Send();
        Assert.Empty(_box.Waiting());
        Assert.Empty(_server.Files);
    }

    /// <summary>A helper runs as the person, who could make it say anything about the person's own account.</summary>
    [Fact]
    public async Task What_a_helper_makes_up_counts_for_nothing()
    {
        await Round();
        var (bill, plain) = (Bill(), Bill(images: false));
        _desk.Take(Asha, bill);
        _desk.Take(Asha, bill);
        _desk.Take(Asha, plain);
        _desk.Take(Ravi, new PrintedPage(bill.Job, 1, WebP()));
        _desk.Take(Asha, new PrintedPage(plain.Job, 1, WebP()));
        _desk.Take(Asha, new PrintedPage(Guid.NewGuid(), 1, WebP()));
        _desk.Take(Asha, new PrintedPage(bill.Job, 0, WebP()));
        _desk.Take(Asha, new PrintedPage(bill.Job, 501, WebP()));
        _desk.Take(Asha, new PrintedPage(bill.Job, 1, new byte[500]));
        _desk.Take(Asha, new PrintedPage(bill.Job, 1, WebP(700_001)));
        Assert.Empty(_box.Waiting());
        _desk.Take(Asha, new PrintedPage(bill.Job, 1, WebP()));
        _desk.Take(Asha, new PrintedPage(bill.Job, 1, WebP()));
        Assert.Single(_box.Waiting());

        _desk.Take(Asha, new PrintNews(
            Guid.NewGuid(), TimeSpan.FromDays(400), "\u0000 \n", new string('p', 500), -4, 0, true, "", false));
        await Round();
        Assert.Equal(3, Printed.Count);
        var odd = Printed.Single(p => p.Colour);
        Assert.Equal((null, 120, 1, 1, "Unknown program"), (odd.Document, odd.Printer.Length, odd.Pages, odd.Copies, odd.App));
        Assert.InRange(odd.At, Start.AddHours(-1), Start);

        for (var i = 0; i < 600; i++)
        {
            _desk.Take(Asha, Bill());
        }

        Assert.Equal(497, _outbox.Waiting().Count);
        _desk.Take(Ravi, Bill());
        Assert.Equal(498, _outbox.Waiting().Count);
        _time.Advance(TimeSpan.FromMinutes(61));
        _desk.Take(Asha, Bill());
        Assert.Equal(499, _outbox.Waiting().Count);
    }

    [Fact]
    public async Task Printing_is_noted_only_after_the_notice_and_never_on_an_employees_own_pc()
    {
        Assert.False(_loop.MayNotePc(Asha));
        await Round();
        Assert.False(_loop.MayNotePc(Asha));
        _store.NoticesConfirmed[Asha.Fingerprint] = new NoticeRead(1, IsOwnPc: false);
        Assert.True(_loop.MayNotePc(Asha));
        Assert.False(_loop.MayNotePc(Ravi));

        _store.NoticesConfirmed[Asha.Fingerprint] = new NoticeRead(1, IsOwnPc: true);
        _server.Settings = Settings(wholePc: false);
        await Round();
        Assert.True(_loop.MayKeep(new SignedIn(1, Asha, true, false)));
        Assert.False(_loop.MayNotePc(Asha));
    }

    // ---- what Windows keeps of a job

    private static byte[] Record(uint kind, byte[] data)
    {
        var record = new byte[8 + data.Length];
        BinaryPrimitives.WriteUInt32LittleEndian(record, kind);
        BinaryPrimitives.WriteUInt32LittleEndian(record.AsSpan(4), (uint)data.Length);
        data.CopyTo(record, 8);
        return record;
    }

    private static byte[] Picture(int length)
    {
        var emf = new byte[length];
        emf[0] = 1;
        " EMF"u8.CopyTo(emf.AsSpan(40));
        return emf;
    }

    private static byte[] Head() => [0, 0, 1, 0, 24, 0, 0, 0, .. new byte[16]];

    [Fact]
    public void Each_page_of_a_windows_spool_file_is_found()
    {
        byte[] file = [.. Head(), .. Record(3, new byte[220]), .. Record(0xC, Picture(120)), .. Record(0xD, new byte[8]), .. Record(7, new byte[40]), .. Record(1, Picture(100))];
        var spool = SpoolFile.Of(file);
        Assert.Equal(SpoolKind.Pictures, spool.Kind);
        Assert.Equal([120, 100], spool.Pages.Select(p => file[p].Length));
        Assert.All(spool.Pages, p => Assert.Equal(1, file[p][0]));
    }

    [Fact]
    public void A_cut_or_strange_file_is_no_problem()
    {
        byte[] file = [.. Head(), .. Record(1, Picture(100)), .. Record(1, Picture(100))];
        for (var length = 0; length < file.Length; length++)
        {
            Assert.InRange(SpoolFile.Of(file.AsSpan(0, length)).Pages.Count, 0, 1);
        }

        Assert.Equal(SpoolKind.Xps, SpoolFile.Of("PK\u0003\u0004 and more"u8).Kind);
        Assert.Equal(SpoolKind.Raw, SpoolFile.Of("\u001B%-12345X@PJL SET COPIES=2"u8).Kind);
        Assert.Equal(SpoolKind.Raw, SpoolFile.Of([.. Head(), .. Record(1, new byte[200])]).Kind);
        Assert.Equal(SpoolKind.Raw, SpoolFile.Of([0, 0, 1, 0, 255, 255, 255, 255, .. new byte[50]]).Kind);
        Assert.Equal(SpoolKind.Raw, SpoolFile.Of([.. Head(), 1, 0, 0, 0, 255, 255, 255, 255, .. new byte[50]]).Kind);
    }

    // ---- what may be noted at all (M14)

    private void Confirm(WindowsAccount who) => Assert.True(_loop.ConfirmNotice(who, _loop.OrdersFor(new SignedIn(0, who, false, false))!.Notice!));

    [Fact]
    public async Task Each_kind_of_log_has_its_own_condition()
    {
        var rules = new AccountRules(true, AccountMode.Interactive, PrivateTime: true);
        _server.Settings = Settings(wholePc: true) with { OtherAccounts = rules, Clipboard = true, PrivateMinutes = 60 };
        await Round();
        Assert.False(_loop.MayNoteSignIns || _loop.MayNoteClipboard(Asha) || _loop.MayBePrivate(Asha));
        Confirm(Asha);
        Assert.True(_loop.MayNoteSignIns && _loop.MayNoteClipboard(Asha) && _loop.MayBePrivate(Asha) && _loop.MayNotePc(Asha));
        Assert.Equal(60, _loop.PrivateMinutes);
        Assert.False(_loop.MayNoteClipboard(Ravi) || _loop.MayBePrivate(Ravi));

        var asha = new SignedIn(1, Asha, InFront: true, IsLocked: false);
        Assert.True(_loop.OrdersFor(asha) is { Capture: true, Tray: true });
        Assert.Null(_loop.WhyNotShown(asha));
        _loop.IsPrivate = account => account == Asha;
        Assert.False(_loop.MayNoteClipboard(Asha) || _loop.MayBePrivate(Asha) || _loop.MayNotePc(Asha));
        Assert.True(_loop.OrdersFor(asha) is { Capture: false, Tray: true, Notice: null });
        Assert.Equal(LiveRefusal.Private, _loop.WhyNotShown(asha));
        _loop.IsPrivate = null;

        // A newer notice, or the one for an own PC, says something else than what they read.
        _store.NoticesConfirmed[Asha.Fingerprint] = new NoticeRead(0, IsOwnPc: false);
        Assert.False(_loop.MayNoteSignIns);
        foreach (var other in new[] { new NoticeRead(1, IsOwnPc: true), new NoticeRead(1, IsOwnPc: false, HasPrivateAccounts: true) })
        {
            _store.NoticesConfirmed[Asha.Fingerprint] = other;
            Assert.False(_loop.MayNoteSignIns);
        }

        _store.NoticesConfirmed[Asha.Fingerprint] = new NoticeRead(1, IsOwnPc: false);
        Assert.True(_loop.MayNoteSignIns);

        // The employee's own PC: only the clipboard of the work account.
        _server.Settings = Settings(wholePc: false) with { Version = 3, OtherAccounts = rules with { Mode = AccountMode.Background }, Clipboard = true };
        await Round();
        Confirm(Asha);
        Assert.True(_loop.MayNoteClipboard(Asha));
        Assert.False(_loop.MayNoteSignIns || _loop.MayBePrivate(Asha) || _loop.MayNotePc(Asha));
        Assert.True(_loop.OrdersFor(asha) is { Capture: true, Tray: false });
    }

    /// <summary>Windows needs a moment for a job, and Private time can begin in between.</summary>
    [Fact]
    public async Task A_job_that_was_sent_before_Private_time_is_told_and_a_later_one_never()
    {
        _server.Settings = Settings(wholePc: true);
        await Round();
        Confirm(Asha);
        var logs = new LogDesk(_time, _loop.Clock, _outbox);
        _loop.IsPrivate = logs.IsPrivate;
        logs.SetFront(Asha, mayNote: true);
        _time.Advance(TimeSpan.FromMinutes(1));
        logs.SetPrivate(Asha, true);
        _time.Advance(TimeSpan.FromSeconds(2));
        Assert.False(_loop.MayNotePc(Asha));
        Assert.True(_loop.MayNotePrinting(Asha) && !_loop.MayNotePrinting(Ravi));

        var before = Bill();
        var after = Bill() with { Before = TimeSpan.FromSeconds(1) };
        foreach (var bill in new[] { before, after })
        {
            _desk.Take(Asha, bill, at => logs.WasPrivate(Asha, at));
            _desk.Take(Asha, new PrintedPage(bill.Job, 1, WebP()));
        }

        await Round();
        Assert.Equal(_time.GetUtcNow() - before.Before, Assert.Single(Printed).At);
        Assert.Single(_box.Waiting());
    }

    /// <summary>The program checks in every 5 seconds while someone watches, and the site takes 120 batches in an hour.</summary>
    [Fact]
    public async Task Logs_alone_go_once_a_minute_and_Private_time_at_once()
    {
        await Round();
        var logs = new LogDesk(_time, _loop.Clock, _outbox);
        logs.SetFront(Asha, mayNote: true);
        var before = _server.Uploads;
        for (var i = 0; i < 120; i++)
        {
            logs.Take(Asha, new CopyNews($"copy {i}"));
            _time.Advance(TimeSpan.FromSeconds(5));
            await Round();
        }

        Assert.InRange(_server.Uploads - before, 8, 12);
        before = _server.Uploads;
        logs.SetPrivate(Asha, true);
        await Round();
        Assert.Equal(1, _server.Uploads - before);
        logs.SetPrivate(Asha, false);
        logs.Take(Asha, new CopyNews("the last one"));
        await Round();
        Assert.Equal(2, _server.Uploads - before);
        Assert.True(_loop.HasSentAll);
        logs.Take(Asha, new CopyNews("before it is removed"));
        await Round();
        Assert.False(_loop.HasSentAll);
        _loop.Hurry();
        await Round();
        Assert.True(_loop.HasSentAll);
    }

    // ---- text on a picture

    [Fact]
    public void Text_is_kept_as_the_site_takes_it()
    {
        Assert.Equal("Shipping bill SB-77120\nTotal 4,200", Words.OfLines(["  Shipping bill SB-77120 ", "", "Total 4,200", "Shipping bill SB-77120", "\u0000"]));
        Assert.Equal(string.Empty, Words.OfLines([]));
        var full = Words.OfLines(Enumerable.Range(0, 5000).Select(i => $"line {i}"));
        Assert.InRange(full.Length, 19_900, 20_000);
        Assert.EndsWith(full.Split('\n')[^1], full, StringComparison.Ordinal);
        Assert.Equal("aaa", Words.Cut("aaa\uD83D\uDE00", 4));
    }

    [Fact]
    public async Task The_text_goes_with_its_picture_also_after_a_restart()
    {
        await Round();
        var items = new[] { "Shipping bill SB-77120\nशिपिंग बिल", "", null }.Select(text =>
        {
            var item = new MediaItem(Guid.NewGuid(), MediaKind.Screenshot, Start, Asha.Fingerprint, 1, 0);
            _box.PutShot(item, WebP(), WebP(300), text);
            return (item.Id, text);
        }).ToList();
        var again = new MediaBox(Path.Combine(_folder, "pictures"), _key, leaveFree: 0);
        Assert.DoesNotContain(Directory.GetFiles(Path.Combine(_folder, "pictures")), f => File.ReadAllText(f).Contains("77120", StringComparison.Ordinal));
        await new MediaSender(_server, again, _time, _loop.KeyFor).RunOnceAsync(CancellationToken.None);
        Assert.All(items, i => Assert.Equal(i.text, _server.Texts[i.Id]));
        Assert.Empty(Directory.GetFiles(Path.Combine(_folder, "pictures")));
    }
}
