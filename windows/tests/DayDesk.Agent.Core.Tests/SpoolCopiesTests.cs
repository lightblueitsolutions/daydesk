using System.Buffers.Binary;
using System.Text;
using DayDesk.Agent.Core;
using Microsoft.Extensions.Time.Testing;
using Xunit;

namespace DayDesk.Agent.Core.Tests;

/// <summary>M13: which of Windows' own print files belongs to which job.</summary>
public sealed class SpoolCopiesTests
{
    private const string One = @"C:\spool\FP00000.SPL";
    private const string Two = @"C:\spool\FP00001.SPL";
    private readonly FakeTimeProvider _time = new();
    private readonly SpoolCopies _copies;

    public SpoolCopiesTests() => _copies = new SpoolCopies(_time);

    [Fact]
    public void A_job_gets_the_file_with_its_name()
    {
        See(One, Named("Receipt 1", 500));
        See(Two, Named("Receipt 2", 500));
        Assert.Null(Find("Receipt 1", 400));
        Assert.Equal(Named("Receipt 2", 500), Find("Receipt 2", 500));
        Assert.Equal(Named("Receipt 1", 500), Find("Receipt 1", 500));
    }

    [Fact]
    public void The_copy_stays_when_Windows_empties_the_file_and_uses_it_for_the_next_job()
    {
        See(One, Named("Receipt 1", 500));
        See(One, []);
        See(One, Named("Receipt 2", 700));
        Assert.Equal(Named("Receipt 1", 500), Find("Receipt 1", 500));
        Assert.Equal(Named("Receipt 2", 700), Find("Receipt 2", 700));
    }

    [Fact]
    public void Also_when_nobody_saw_that_it_was_empty()
    {
        See(One, Named("Receipt 1", 500));
        See(One, Named("Receipt 2", 700));
        Assert.Equal(Named("Receipt 1", 500), Find("Receipt 1", 500));
        Assert.Equal(Named("Receipt 2", 700), Find("Receipt 2", 700));
    }

    [Fact]
    public void Two_jobs_of_the_same_name_get_the_older_file_first()
    {
        See(One, Named("Receipt", 500, 1));
        See(One, []);
        See(One, Named("Receipt", 500, 2));
        Assert.Equal(Named("Receipt", 500, 1), Find("Receipt", 500));
        Assert.Equal(Named("Receipt", 500, 2), Find("Receipt", 500));
        Assert.Null(Find("Receipt", 500));
    }

    [Fact]
    public void After_a_job_got_its_file_the_next_one_in_it_is_a_new_one()
    {
        See(One, Named("Receipt", 500, 1));
        Assert.NotNull(Find("Receipt", 500));
        See(One, Named("Receipt", 600, 2));
        Assert.Equal(Named("Receipt", 600, 2), Find("Receipt", 600));
    }

    [Fact]
    public void A_file_that_grows_is_one_job()
    {
        See(One, Xps(3000)[..1000]);
        See(One, [.. Xps(3000), .. new byte[1000]]);
        See(One, Xps(3000));
        Assert.Equal(Xps(3000), Find("page.pdf", 3000));
        Assert.Null(Find("page.pdf", 3000));
    }

    [Fact]
    public void Room_that_Windows_made_for_a_job_isnt_a_copy_and_what_it_fills_in_later_makes_no_second_one()
    {
        See(One, new byte[65_536]);
        Assert.Empty(_copies.Describe());

        byte[] begun = [.. Named("Receipt", 500), .. new byte[65_036]];
        begun.AsSpan(32, 8).Clear();
        See(One, begun);
        See(One, Named("Receipt", 500));
        Assert.Equal(Named("Receipt", 500), Find("Receipt", 500));
        Assert.Null(Find("Receipt", 500));
    }

    [Fact]
    public void A_file_that_is_cut_to_its_length_stays_one_job_also_when_it_was_given_before()
    {
        // Beyond the job there is what happened to be in Windows' memory, and also in it while it isn't all there yet.
        byte[] uncut = [.. Named("Receipt", 500), .. Enumerable.Repeat((byte)9, 65_036)];
        byte[] begun = [.. Named("Receipt", 500)[..40], .. Enumerable.Repeat((byte)8, 65_496)];
        See(One, begun);
        See(One, uncut);
        See(One, Named("Receipt", 500));
        See(One, []);
        See(One, uncut);
        Assert.Equal(Named("Receipt", 500), Find("Receipt", 500));

        // The second one isn't cut yet, and what stands behind its name could be the first one's page.
        Assert.Null(Find("Receipt", 500));
        See(One, Named("Receipt", 500));
        Assert.Equal(Named("Receipt", 500), Find("Receipt", 500));
        See(One, Named("Receipt", 500));
        Assert.Null(Find("Receipt", 500));
    }

    [Fact]
    public void What_Windows_added_ahead_of_time_is_cut_off()
    {
        See(One, [.. Xps(3000), .. new byte[62_536]]);
        Assert.Equal(Xps(3000), Find("page.pdf", 3000));
    }

    /// <summary>Windows writes the names first. The size that it tells then can be the room or less, so it proves nothing.</summary>
    [Theory]
    [InlineData(64_692)]
    [InlineData(65_536)]
    public void A_file_is_given_only_once_its_page_is_there(long said)
    {
        byte[] begun = [.. Named("Receipt 1", 500)[..60], .. Enumerable.Repeat((byte)8, 65_476)];
        See(One, begun);
        Assert.Null(Find("Receipt 1", said));
        See(One, Named("Receipt 1", 500));
        Assert.Equal(Named("Receipt 1", 500), Find("Receipt 1", 500));
    }

    /// <summary>Behind the new names there may still be the page of an earlier job.</summary>
    [Fact]
    public void An_earlier_page_behind_the_new_names_is_never_given()
    {
        See(One, [.. Named("Letter 2", 700), .. Enumerable.Repeat((byte)9, 64_836)]);
        Assert.Null(Find("Letter 2", 500));
        Assert.Null(Find("Letter 2", 64_692));
        Assert.Null(Find("Letter 2", 65_536));
    }

    [Fact]
    public void What_comes_in_an_old_file_is_old_until_the_file_was_empty_or_gone()
    {
        byte[] rubbish = [.. Enumerable.Repeat((byte)3, 65_536)];
        See(One, []);
        See(Two, rubbish);
        _copies.MarkOld();
        See(One, rubbish);
        See(One, Named("Letter", 500, 1));
        See(Two, Named("Letter", 500, 2));
        Assert.Null(Find("Letter", 500));
        See(One, []);
        See(One, Named("Letter", 500, 3));
        Assert.Equal(Named("Letter", 500, 3), Find("Letter", 500));
    }

    /// <summary>A job of Private time may only have an empty file when Private time ends.</summary>
    [Fact]
    public void What_had_only_begun_before_is_never_given()
    {
        See(One, []);
        See(Two, new byte[65_536]);
        _copies.MarkOld();
        See(One, Named("Letter", 500, 1));
        See(Two, Named("Letter", 500, 2));
        Assert.Null(Find("Letter", 500));

        // The next ones in the same files are new.
        _copies.OnlyThere([]);
        See(One, Named("Letter", 500, 3));
        Assert.Equal(Named("Letter", 500, 3), Find("Letter", 500));
    }

    /// <summary>Windows keeps empty files for the next jobs. With no job from before, nothing of before can come in them.</summary>
    [Fact]
    public void An_empty_file_is_as_good_as_new_when_no_job_is_left_from_before()
    {
        See(One, []);
        _copies.MarkOld();
        _copies.NoJobIsLeft();
        See(One, Named("Letter", 500, 1));
        Assert.Equal(Named("Letter", 500, 1), Find("Letter", 500));
    }

    /// <summary>Such a file still has the time at which it was made for an earlier job.</summary>
    [Fact]
    public void A_job_in_a_file_that_Windows_kept_begins_when_it_is_seen()
    {
        var made = Now;
        See(One, [], made);
        _copies.MarkOld();
        _time.Advance(TimeSpan.FromSeconds(10));
        _copies.NoJobIsLeft();
        var came = Now;
        _time.Advance(TimeSpan.FromMilliseconds(30));
        See(One, Named("Letter", 1916), made);
        Assert.Equal(Named("Letter", 1916), FindAt("Letter", 1916, came));
    }

    [Fact]
    public void Only_an_empty_file_is_as_good_as_new_when_no_job_is_left_from_before()
    {
        See(One, Named("Letter", 500, 1));
        _copies.CantRead(Two);
        _copies.MarkOld();
        _copies.NoJobIsLeft();
        See(One, Named("Letter", 500, 1));
        See(Two, Named("Letter", 500, 2));
        Assert.Null(Find("Letter", 500));
    }

    [Theory]
    [InlineData(2000)]
    [InlineData(4000)]
    [InlineData(0)]
    public void A_file_without_a_name_and_of_another_size_is_never_given(long size)
    {
        See(One, [.. Xps(3000), .. new byte[62_536]]);
        Assert.Null(Find("page.pdf", size));
    }

    [Fact]
    public void Nothing_is_given_when_two_files_without_a_name_could_be_it()
    {
        See(One, Xps(3000));
        See(Two, Xps(3000, 9));
        Assert.Null(Find("page.pdf", 3000));
    }

    [Fact]
    public void Somebody_elses_name_is_never_given()
    {
        See(One, Named("Salaries", 500));
        Assert.Null(Find("Receipt", 500));
        Assert.Null(Find(null, 500));
    }

    [Fact]
    public void What_was_there_before_is_never_given()
    {
        See(One, Named("Receipt", 500));
        _copies.MarkOld();
        See(One, Named("Receipt", 500));
        Assert.Null(Find("Receipt", 500));

        // Nor when it grows on.
        See(One, Named("Receipt", 600));
        Assert.Null(Find("Receipt", 600));
        See(One, []);
        See(One, Named("Receipt", 700, 2));
        Assert.Equal(Named("Receipt", 700, 2), Find("Receipt", 700));
    }

    [Fact]
    public void Of_a_file_that_somebody_waits_for_all_is_read()
    {
        See(One, Xps(8_500_000));
        Assert.False(_copies.Wants(One, 10_000_000));
        Assert.True(_copies.Wants(One, 10_000_001, isLast: true));
    }

    [Fact]
    public void Too_many_long_files_are_read_once_and_the_oldest_goes_without_becoming_new()
    {
        const int large = 90_000_000;
        var reads = 0;
        for (var look = 0; look < 10; look++)
        {
            foreach (var path in new[] { One, Two })
            {
                if (_copies.Wants(path, large))
                {
                    reads++;
                    _copies.Take(path, Xps(large, path == One ? (byte)5 : (byte)6));
                }
            }
        }

        Assert.Equal(2, reads);
        Assert.Equal(6, Find("page.pdf", large)![^1]);
        Assert.Null(Find("page.pdf", large));
        See(One, []);
        See(One, Xps(3000));
        Assert.Equal(Xps(3000), Find("page.pdf", 3000));
    }

    [Fact]
    public void Files_that_were_deleted_are_forgotten_once_they_were_given()
    {
        See(One, Named("Receipt 1", 500));
        See(Two, Named("Receipt 2", 500));
        Assert.NotNull(Find("Receipt 1", 500));
        _copies.OnlyThere([]);
        Assert.Single(_copies.Describe());
        Assert.NotNull(Find("Receipt 2", 500));
    }

    [Fact]
    public void A_file_that_came_long_before_the_job_isnt_its_own()
    {
        See(One, Named("Receipt", 500));
        _time.Advance(TimeSpan.FromSeconds(10));
        Assert.Null(Find("Receipt", 500));
        Assert.NotNull(Find("Receipt", 500, TimeSpan.FromSeconds(9)));
    }

    [Fact]
    public void Copies_go_after_a_while()
    {
        See(One, Named("Receipt", 500));
        See(One, []);
        _time.Advance(TimeSpan.FromMinutes(3));
        Assert.Null(Find("Receipt", 500, TimeSpan.FromMinutes(5)));
        Assert.Empty(_copies.Describe());
    }

    [Fact]
    public void A_file_that_waits_for_its_printer_isnt_read_all_the_time()
    {
        var file = Named("Receipt", 500);
        var reads = 0;
        for (var look = 0; look < 10_000; look++)
        {
            if (_copies.Wants(One, file.Length))
            {
                reads++;
                _copies.Take(One, file);
            }
        }

        Assert.InRange(reads, 100, 1000);
        Assert.True(_copies.Wants(One, 600));
    }

    [Fact]
    public void A_long_file_is_read_when_it_has_grown_and_when_it_stands_still()
    {
        const int large = 1_000_000;
        _copies.Take(One, Xps(large));
        Assert.False(_copies.Wants(One, large));
        Assert.False(_copies.Wants(One, large + 1000));
        Assert.True(_copies.Wants(One, large + 1000));
        Assert.True(_copies.Wants(One, large * 2));
    }

    /// <summary>As on a busy PC: Windows says 64,692 bytes of a file of 1,916, or nothing, and never comes back to it.</summary>
    [Theory]
    [InlineData(64_692)]
    [InlineData(836)]
    [InlineData(0)]
    public void A_file_that_began_with_the_job_is_its_own_whatever_size_Windows_says(long said)
    {
        var came = Now;
        See(One, Named("Receipt 1", 1916), came.AddMilliseconds(3));
        Assert.Equal(Named("Receipt 1", 1916), FindAt("Receipt 1", said, came));
    }

    [Fact]
    public void Jobs_of_one_name_get_the_file_that_began_with_each()
    {
        var came = Now;
        See(One, Named("Receipt", 1916, 1), came);
        _time.Advance(TimeSpan.FromMilliseconds(300));
        See(Two, Named("Receipt", 1916, 2), Now);
        Assert.Equal(Named("Receipt", 1916, 2), FindAt("Receipt", 0, came.AddMilliseconds(300)));
        Assert.Equal(Named("Receipt", 1916, 1), FindAt("Receipt", 0, came, came.AddMilliseconds(300)));
    }

    [Fact]
    public void A_job_whose_file_was_missed_doesnt_get_the_next_one_of_its_name()
    {
        var came = Now;
        See(Two, Named("Receipt", 1916), came.AddMilliseconds(300));
        Assert.Null(FindAt("Receipt", 1916, came, came.AddMilliseconds(300)));
        Assert.NotNull(FindAt("Receipt", 1916, came.AddMilliseconds(300)));
    }

    [Fact]
    public void A_file_that_was_seen_after_the_jobs_were_asked_for_isnt_given_yet()
    {
        var (came, until) = (Now, _time.GetTimestamp());
        _time.Advance(TimeSpan.FromMilliseconds(300));
        See(Two, Named("Receipt", 1916), Now);
        Assert.Null(_copies.Find(new SpoolWish(Guid.NewGuid(), "Receipt", 1916, TimeSpan.Zero), new JobTime(came), until));
    }

    [Fact]
    public void Two_files_of_one_name_in_the_time_of_one_job_are_nobodys()
    {
        var came = Now;
        See(One, Named("Receipt", 1916, 1), came);
        See(Two, Named("Receipt", 1916, 2), came.AddMilliseconds(5));
        Assert.Null(FindAt("Receipt", 1916, came));
    }

    /// <summary>It keeps the time at which it was made, so then counts when something came in it again.</summary>
    [Fact]
    public void A_file_that_Windows_uses_again_begins_with_each_job()
    {
        var made = Now;
        See(One, Named("Receipt", 1916, 1), made);
        See(One, []);
        _time.Advance(TimeSpan.FromSeconds(1));
        var second = Now;
        See(One, Named("Receipt", 1916, 2), made);
        Assert.Equal(Named("Receipt", 1916, 1), FindAt("Receipt", 0, made, second));
        Assert.Equal(Named("Receipt", 1916, 2), FindAt("Receipt", 0, second));
    }

    [Fact]
    public void A_file_that_isnt_all_there_is_never_given_by_its_time_alone()
    {
        var came = Now;
        See(One, Named("Receipt", 1916)[..1500], came);
        Assert.Null(FindAt("Receipt", 0, came));
        See(Two, [.. Named("Letter", 1916), .. new byte[65536 - 1916]], came);
        Assert.Null(FindAt("Letter", 64_692, came));

        // An earlier page of the same length may still stand behind the name, until Windows cuts the file.
        Assert.Null(FindAt("Letter", 1916, came));
        See(Two, Named("Letter", 1916), came);
        Assert.Equal(Named("Letter", 1916), FindAt("Letter", 64_692, came));
    }

    /// <summary>Of the first job only the empty file was seen, and Windows used it again for the next one.</summary>
    [Fact]
    public void A_file_that_is_used_again_before_anything_was_seen_in_it_isnt_the_first_jobs()
    {
        var came = Now;
        See(One, [], came);
        _time.Advance(TimeSpan.FromSeconds(1));
        See(One, Named("Receipt", 1916), came);
        Assert.Null(FindAt("Receipt", 1916, came, Now));
    }

    /// <summary>The short time in which the file was empty between two jobs wasn't seen.</summary>
    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public void What_comes_in_a_file_after_it_was_cut_is_the_next_job(bool isCut)
    {
        var came = Now;
        See(One, isCut ? Named("Receipt", 1916, 1) : Uncut(Named("Receipt", 1916, 1)), came);
        _time.Advance(TimeSpan.FromMilliseconds(300));
        var next = Now;
        See(One, Uncut(Named("Receipt", 1916, 2)), came);
        See(One, Named("Receipt", 1916, 2), came);
        var first = FindAt("Receipt", 1916, came, next);
        Assert.True(first is null || first.SequenceEqual(Named("Receipt", 1916, 1)));
        var second = _copies.Find(new SpoolWish(Guid.NewGuid(), "Receipt", 1916, TimeSpan.Zero), new JobTime(next, came));
        Assert.Equal(isCut ? Named("Receipt", 1916, 2) : null, second);
    }

    /// <summary>The file was used by the job before until just now, and of this one it isn't cut yet.</summary>
    [Fact]
    public void The_page_of_the_job_before_is_never_given_while_the_next_one_comes_in()
    {
        var made = Now;
        See(One, Named("Other", 1916), made);
        _time.Advance(TimeSpan.FromSeconds(1));
        See(One, [], made);
        See(One, Named("Receipt", 1916, 1), made);
        _time.Advance(TimeSpan.FromMilliseconds(10));
        See(One, [], made);
        See(One, Uncut(Named("Receipt", 1916, 2)), made);
        Assert.Null(FindAt("Receipt", 1916, Now));
    }

    [Fact]
    public void Something_without_a_name_is_given_only_when_it_says_what_it_is_or_ends_where_Windows_says()
    {
        See(One, [.. Enumerable.Repeat((byte)7, 65_536)]);
        Assert.Null(Find("page", 65_536));
    }

    [Fact]
    public void Jobs_that_came_at_the_same_moment_cant_be_told_apart()
    {
        var came = Now;
        DateTime? next = came.AddMilliseconds(300);
        Assert.Equal(new JobTime(came, came.AddMilliseconds(-200), next), JobTime.Of(came, [null, next, came.AddSeconds(2), came.AddMilliseconds(-200), came.AddSeconds(-1)]));
        Assert.Equal(new JobTime(came), JobTime.Of(came, []));
        Assert.Null(JobTime.Of(came, [came]));
        Assert.Null(JobTime.Of(came, [came.AddMilliseconds(-45)]));
        Assert.Null(JobTime.Of(came, [came.AddMilliseconds(45)]));
    }

    /// <summary>Windows makes the file a little before it writes down when the job came, on a busy PC up to 37 ms as measured.</summary>
    [Fact]
    public void A_job_has_the_file_that_was_made_just_before_it()
    {
        var came = Now;
        See(One, Named("Receipt", 1916, 1), came.AddMilliseconds(-60));
        _time.Advance(TimeSpan.FromMilliseconds(100));
        See(Two, Named("Receipt", 1916, 2), Now.AddMilliseconds(-40));
        var (first, second) = (new JobTime(came, null, Now), new JobTime(Now, came));

        // The next one's file was there before the next one came, and is still not the first one's.
        Assert.Equal(Named("Receipt", 1916, 2), _copies.Find(new SpoolWish(Guid.NewGuid(), "Receipt", 0, TimeSpan.Zero), second));
        Assert.Equal(Named("Receipt", 1916, 1), _copies.Find(new SpoolWish(Guid.NewGuid(), "Receipt", 0, TimeSpan.Zero), first));
        Assert.Null(_copies.Find(new SpoolWish(Guid.NewGuid(), "Receipt", 0, TimeSpan.Zero), first));
    }

    /// <summary>
    /// On a PC that is busy all over, Windows makes the file, gets its next turn seconds later, writes down then when
    /// the job came, and only after that what is printed. Seen with 12 of about 5,800 receipts.
    /// </summary>
    [Fact]
    public void A_job_has_the_file_that_was_made_seconds_before_it_when_Windows_lost_its_turn_in_between()
    {
        var made = Now;
        _time.Advance(TimeSpan.FromSeconds(3.9));
        var came = Now;
        _time.Advance(TimeSpan.FromMilliseconds(20));
        See(One, Uncut(Named("Receipt", 1916)), made);
        See(One, Named("Receipt", 1916), made);

        // Only for whoever knows each job of the PC: it could be that of one that isn't listed.
        Assert.Null(FindAt("Receipt", 64_692, came));
        Assert.Equal(Named("Receipt", 1916), FindLate("Receipt", came));
    }

    /// <summary>The job of the second one may not be known yet, and then nobody can say which is whose.</summary>
    [Fact]
    public void Of_two_files_that_can_be_meant_none_is_given_late()
    {
        var made = Now;
        _time.Advance(TimeSpan.FromSeconds(3));
        var came = Now;
        See(One, Named("Receipt", 1916, 1), made);
        var until = _time.GetTimestamp();
        _time.Advance(TimeSpan.FromMilliseconds(500));
        See(Two, Uncut(Named("Receipt", 1916, 2)), came);
        Assert.Null(FindLate("Receipt", came, until: until));
    }

    [Fact]
    public void Late_only_a_whole_file_with_the_name_of_the_job_is_given_and_not_at_once()
    {
        var made = Now;
        _time.Advance(TimeSpan.FromSeconds(3));
        var came = Now;
        See(One, Xps(1916), made);
        See(Two, Uncut(Named("Letter", 1916)), made);
        Assert.Null(FindLate("page.pdf", came));
        Assert.Null(FindLate("Letter", came));
        var until = _time.GetTimestamp();
        _time.Advance(TimeSpan.FromMilliseconds(20));
        See(Two, Named("Letter", 1916), made);
        Assert.Null(FindLate("Letter", came, until: until));

        // Asking whether there is one gives it to nobody yet.
        Assert.NotNull(_copies.FindLate(new SpoolWish(Guid.NewGuid(), "Letter", 0, TimeSpan.Zero), new JobTime(came), long.MaxValue, isCertain: false));
        Assert.NotNull(FindLate("Letter", came));
        Assert.Null(FindLate("Letter", came));
    }

    /// <summary>It was seen late, and the moment counts at which it was looked at, not that at which it was read.</summary>
    [Fact]
    public void What_was_looked_at_before_the_job_came_is_another_ones_also_when_reading_it_took_long()
    {
        var made = Now;
        _time.Advance(TimeSpan.FromSeconds(2));
        Assert.True(_copies.Wants(One, 1916, madeAt: made));
        _time.Advance(TimeSpan.FromMilliseconds(100));
        var came = Now;
        _time.Advance(TimeSpan.FromMilliseconds(100));
        _copies.Take(One, Named("Receipt", 1916), made);
        Assert.Null(FindLate("Receipt", came));
    }

    /// <summary>Its job can still be told of, when Windows has its next turn.</summary>
    [Fact]
    public void An_empty_file_that_was_made_just_before_the_turn_stays_doubtful_for_some_seconds()
    {
        var (made, old) = (Now, Now.AddMinutes(-1));
        _copies.Wants(One, 0, madeAt: made);
        _copies.Wants(Two, 0, madeAt: old);
        _copies.MarkOld();
        _time.Advance(TimeSpan.FromMilliseconds(300));
        Assert.False(_copies.NoJobIsLeft());
        See(Two, Named("Receipt 2", 1916), old);
        Assert.NotNull(Find("Receipt 2", 1916));
        _time.Advance(TimeSpan.FromSeconds(3));
        See(One, Named("Receipt 1", 1916), made);
        Assert.Null(Find("Receipt 1", 1916));
    }

    [Fact]
    public void After_some_seconds_nothing_is_doubtful_any_more()
    {
        var made = Now;
        _copies.Wants(One, 0, madeAt: made);
        _copies.MarkOld();
        _time.Advance(TimeSpan.FromSeconds(7));
        Assert.True(_copies.NoJobIsLeft());
        See(One, Named("Receipt", 1916), made);
        Assert.NotNull(Find("Receipt", 1916));
    }

    [Fact]
    public void A_file_with_something_in_it_before_the_job_came_is_another_ones()
    {
        var made = Now;
        _time.Advance(TimeSpan.FromSeconds(1));
        See(One, Uncut(Named("Receipt", 1916)), made);
        _time.Advance(TimeSpan.FromSeconds(1));
        var came = Now;
        See(One, Named("Receipt", 1916), made);
        Assert.Null(FindLate("Receipt", came));
    }

    [Fact]
    public void A_file_that_was_made_long_before_the_job_is_another_ones()
    {
        var made = Now;
        _time.Advance(TimeSpan.FromSeconds(7));
        See(One, Named("Receipt", 1916), made);
        Assert.Null(FindLate("Receipt", Now));
    }

    /// <summary>Of the first one no file was seen, and the next one's was there before the first one came.</summary>
    [Fact]
    public void Of_two_jobs_that_lost_their_turn_none_gets_the_page_of_the_other()
    {
        var made = Now;
        _time.Advance(TimeSpan.FromSeconds(3));
        var first = Now;
        _time.Advance(TimeSpan.FromMilliseconds(200));
        var second = Now;
        _time.Advance(TimeSpan.FromMilliseconds(20));
        See(One, Named("Receipt", 1916), made);
        Assert.Null(FindLate("Receipt", first, next: second));
        Assert.Null(FindLate("Receipt", second, previous: first));
    }

    /// <summary>In a file that is used again a page can be seen late, when the next job of its name has come.</summary>
    [Theory]
    [InlineData(45)]
    [InlineData(80)]
    public void A_job_never_gets_the_page_of_the_one_before_that_was_seen_late(int late)
    {
        var made = Now;
        See(One, Named("Other", 1916), made);
        See(One, [], made);
        _time.Advance(TimeSpan.FromSeconds(1));
        var (first, second) = (Now, Now.AddMilliseconds(60));
        _time.Advance(TimeSpan.FromMilliseconds(late));
        See(One, Named("Receipt", 1916, 1), made);
        Assert.Null(_copies.Find(new SpoolWish(Guid.NewGuid(), "Receipt", 1916, TimeSpan.Zero), new JobTime(second, first)));
    }

    /// <summary>It was there before the turn began, and nobody could look into it then.</summary>
    [Fact]
    public void A_file_that_couldnt_be_read_when_all_became_old_is_old()
    {
        _copies.CantRead(One);
        _copies.MarkOld();
        See(One, Named("Receipt", 1916));
        Assert.Null(Find("Receipt", 1916));
    }

    [Fact]
    public void A_file_that_began_long_after_the_job_is_another_ones_also_when_no_other_is_known()
    {
        var came = Now;
        _time.Advance(TimeSpan.FromSeconds(5));
        See(One, Named("Receipt", 1916), Now);
        Assert.Null(FindAt("Receipt", 1916, came));
    }

    [Fact]
    public void A_file_without_a_name_from_before_the_job_is_never_given()
    {
        See(One, Xps(3000), Now);
        Assert.Null(_copies.Find(new SpoolWish(Guid.NewGuid(), "page.pdf", 3000, TimeSpan.Zero), new JobTime(Now.AddSeconds(1))));
        Assert.NotNull(_copies.Find(new SpoolWish(Guid.NewGuid(), "page.pdf", 3000, TimeSpan.Zero), new JobTime(Now)));
    }

    /// <summary>Windows can go on giving the size that a job had while it came in, also when the job is done.</summary>
    [Fact]
    public void A_document_without_a_name_says_itself_that_it_is_whole_when_Windows_never_says_its_size()
    {
        var (made, came) = (Now, Now.AddMilliseconds(11));
        _time.Advance(TimeSpan.FromMilliseconds(12));
        See(One, Document(3000), made);
        Assert.Null(_copies.Find(new SpoolWish(Guid.NewGuid(), "page.pdf", 1400, TimeSpan.Zero), new JobTime(came)));
        Assert.Equal(Document(3000), FindUnnamed(came));
        Assert.Null(FindUnnamed(came));
    }

    [Fact]
    public void One_that_isnt_all_there_is_never_given_by_itself()
    {
        See(One, Document(3000)[..2000], Now);
        Assert.Null(FindUnnamed(Now));
        _copies.Clear();
        See(Two, [.. Document(3000), .. new byte[62_536]], Now);
        Assert.Null(FindUnnamed(Now));
    }

    [Fact]
    public void One_that_could_be_another_jobs_is_nobodys()
    {
        See(One, Document(3000), Now);
        Assert.Null(FindUnnamed(Now, others: [Now.AddMilliseconds(5)]));
        Assert.Null(FindUnnamed(Now, others: [Now.AddMilliseconds(-3)]));

        // Those are surely of other files: this one was made after the first, and had something in it before the second.
        Assert.NotNull(FindUnnamed(Now, others: [Now.AddSeconds(-2), Now.AddSeconds(2)]));
    }

    [Fact]
    public void What_the_next_job_writes_into_the_same_file_is_never_given_to_the_one_before()
    {
        // Nobody saw that the file was empty in between, and both files begin alike.
        var (came, next) = (Now, Now.AddMilliseconds(500));
        See(One, Document(3000), came);
        _time.Advance(TimeSpan.FromMilliseconds(510));
        See(One, Document(4000), came);
        Assert.Null(FindUnnamed(came, others: [next]));
    }

    [Fact]
    public void What_another_job_writes_into_a_file_that_was_empty_until_then_is_never_given_to_the_one_before()
    {
        var came = Now;
        See(One, [], came);
        _time.Advance(TimeSpan.FromSeconds(8));
        var next = Now;
        _time.Advance(TimeSpan.FromMilliseconds(10));
        See(One, Document(3000), came);
        Assert.Null(FindUnnamed(came, others: [next]));
    }

    [Fact]
    public void Of_two_without_a_name_in_the_time_of_a_job_none_is_given()
    {
        See(One, Document(3000), Now);
        See(Two, Document(4000), Now);
        Assert.Null(FindUnnamed(Now));
    }

    [Fact]
    public void One_from_before_or_of_another_name_or_seen_too_late_is_never_given_by_itself()
    {
        See(One, Document(3000), Now);
        _copies.MarkOld();
        Assert.Null(FindUnnamed(Now));
        _copies.Clear();

        See(One, Named("Receipt", 1916), Now);
        Assert.Null(FindUnnamed(Now));
        _copies.Clear();

        var seen = _time.GetTimestamp();
        _time.Advance(TimeSpan.FromMilliseconds(5));
        See(One, Document(3000), Now);
        Assert.Null(FindUnnamed(Now, until: seen));

        // In a file that Windows uses again its time says too little.
        See(Two, Document(4000));
        _copies.OnlyThere([Two]);
        Assert.Null(FindUnnamed(Now.AddSeconds(-1)));
    }

    [Fact]
    public void Only_asking_whether_there_is_one_doesnt_give_it_away()
    {
        See(One, Document(3000), Now);
        Assert.NotNull(FindUnnamed(Now, isCertain: false));
        Assert.NotNull(FindUnnamed(Now));
    }

    private DateTime Now => _time.GetUtcNow().UtcDateTime;

    private void See(string path, byte[] file, DateTime? madeAt = null)
    {
        if (_copies.Wants(path, file.Length))
        {
            _copies.Take(path, file, madeAt);
        }
    }

    private byte[]? FindAt(string document, long size, DateTime sentAt, DateTime? nextAt = null) =>
        _copies.Find(new SpoolWish(Guid.NewGuid(), document, size, TimeSpan.Zero), new JobTime(sentAt, NextAt: nextAt));

    private byte[]? FindLate(string document, DateTime sentAt, DateTime? previous = null, DateTime? next = null, long until = long.MaxValue) =>
        _copies.FindLate(new SpoolWish(Guid.NewGuid(), document, 1916, TimeSpan.Zero), new JobTime(sentAt, previous, next), until, isCertain: true);

    private byte[]? FindUnnamed(DateTime sentAt, DateTime[]? others = null, long until = long.MaxValue, bool isCertain = true) =>
        _copies.FindUnnamed(new SpoolWish(Guid.NewGuid(), "page.pdf", 1400, TimeSpan.Zero), new JobTime(sentAt), others ?? [], until, isCertain);

    private byte[]? Find(string? document, long size, TimeSpan before = default) =>
        _copies.Find(new SpoolWish(Guid.NewGuid(), document, size, before));

    /// <summary>A file of pictures: a kind, the size of the beginning, where the names are, and then one page that fills it.</summary>
    private static byte[] Named(string document, int length, byte fill = 7)
    {
        var name = Encoding.Unicode.GetBytes(document + "\0");
        var file = new byte[length];
        file.AsSpan().Fill(fill);
        BinaryPrimitives.WriteUInt32LittleEndian(file, 0x0001_0000);
        BinaryPrimitives.WriteUInt32LittleEndian(file.AsSpan(4), (uint)(16 + name.Length));
        BinaryPrimitives.WriteUInt32LittleEndian(file.AsSpan(8), 16);
        BinaryPrimitives.WriteUInt32LittleEndian(file.AsSpan(12), 0);
        name.CopyTo(file, 16);
        var page = file.AsSpan(16 + name.Length);
        BinaryPrimitives.WriteUInt32LittleEndian(page, 1);
        BinaryPrimitives.WriteUInt32LittleEndian(page[4..], (uint)(page.Length - 8));
        BinaryPrimitives.WriteUInt32LittleEndian(page[8..], 1);
        " EMF"u8.CopyTo(page[48..]);
        return file;
    }

    /// <summary>In the room that Windows made for it, with anything behind it.</summary>
    private static byte[] Uncut(byte[] file) => [.. file, .. Enumerable.Repeat((byte)9, 65_536 - file.Length)];

    private static byte[] Xps(int length, byte fill = 5)
    {
        var file = new byte[length];
        file.AsSpan().Fill(fill);
        "PK\u0003\u0004"u8.CopyTo(file);
        return file;
    }

    /// <summary>The same with the two parts that a whole one ends with: the list of what is in it, and where that list is.</summary>
    private static byte[] Document(int length)
    {
        const int end = 22;
        const int list = 46;
        var file = Xps(length);
        var at = length - end - list;
        "PK\u0001\u0002"u8.CopyTo(file.AsSpan(at));
        var last = file.AsSpan(length - end);
        last.Clear();
        "PK\u0005\u0006"u8.CopyTo(last);
        BinaryPrimitives.WriteUInt16LittleEndian(last[8..], 1);
        BinaryPrimitives.WriteUInt16LittleEndian(last[10..], 1);
        BinaryPrimitives.WriteUInt32LittleEndian(last[12..], list);
        BinaryPrimitives.WriteUInt32LittleEndian(last[16..], (uint)at);
        return file;
    }
}
