using System.Buffers.Binary;
using System.Text;
using DayDesk.Agent.Core;
using Microsoft.Extensions.Time.Testing;
using Xunit;

namespace DayDesk.Agent.Core.Tests;

/// <summary>M13: the files in which Windows keeps print jobs, which are gone in a blink.</summary>
public sealed class SpoolFolderTests : IDisposable
{
    private readonly string _folder = Directory.CreateTempSubdirectory("daydesk-test-").FullName;
    private readonly SpoolCopies _copies = new(new FakeTimeProvider());
    private readonly SpoolFolder _files;
    private bool _isSameFile = true;

    public SpoolFolderTests() => _files = new SpoolFolder(_folder, _copies, (_, _) => _isSameFile);

    public void Dispose()
    {
        _files.Dispose();
        Directory.Delete(_folder, recursive: true);
    }

    [Theory]
    [InlineData(0)]
    [InlineData(65_536)]
    public void What_a_file_was_at_its_end_is_known_also_when_it_was_gone_before_the_next_look(int seen)
    {
        Write("FP00001.SPL", seen == 0 ? [] : [.. Receipt(1), .. Enumerable.Repeat((byte)9, seen - Length)]);
        _files.Look();
        Write("FP00001.SPL", Receipt(1));
        File.Delete(PathOf("FP00001.SPL"));
        _files.Look();
        Assert.Equal(Receipt(1), Find());
    }

    [Fact]
    public void A_file_that_was_made_anew_under_the_same_name_is_another_job()
    {
        Write("FP00001.SPL", []);
        _files.Look();
        Write("FP00001.SPL", Receipt(1));
        File.Delete(PathOf("FP00001.SPL"));
        Write("FP00001.SPL", Receipt(2));
        _isSameFile = false;
        _files.Look();
        Assert.Equal(Receipt(1), Find());
        Assert.Equal(Receipt(2), Find());
        Assert.Null(Find());
    }

    /// <summary>Its job can be one of before that Windows hasn't told of yet.</summary>
    [Fact]
    public void An_empty_file_is_doubtful_until_some_seconds_after_it_was_made()
    {
        var time = new FakeTimeProvider(DateTimeOffset.UtcNow);
        var copies = new SpoolCopies(time);
        using var files = new SpoolFolder(_folder, copies, (_, _) => true);
        Write("FP00001.SPL", []);
        files.Look();
        copies.MarkOld();
        Assert.False(copies.NoJobIsLeft());
        time.Advance(TimeSpan.FromSeconds(8));
        Assert.True(copies.NoJobIsLeft());
    }

    /// <summary>Windows empties some files instead of deleting them, and uses them again.</summary>
    [Fact]
    public void A_file_that_was_emptied_keeps_what_was_seen_in_it()
    {
        Write("FP00001.SPL", Receipt(1));
        _files.Look();
        Write("FP00001.SPL", []);
        _files.Look();
        Write("FP00001.SPL", Receipt(2));
        _files.Look();
        Assert.Equal(Receipt(1), Find());
        Assert.Equal(Receipt(2), Find());
    }

    [Fact]
    public void Nothing_is_kept_open_once_all_is_quiet()
    {
        Write("FP00001.SPL", []);
        _files.Look();
        _files.Dispose();
        Write("FP00001.SPL", Receipt(1));
        File.Delete(PathOf("FP00001.SPL"));
        _files.Look();
        Assert.Null(Find());
    }

    private const int Length = 60;

    private string PathOf(string name) => Path.Combine(_folder, name);

    /// <summary>In the same file, as Windows does it.</summary>
    private void Write(string name, byte[] bytes)
    {
        using var file = new FileStream(PathOf(name), FileMode.OpenOrCreate, FileAccess.Write, FileShare.ReadWrite | FileShare.Delete);
        file.Write(bytes);
        file.SetLength(bytes.Length);
    }

    private byte[]? Find() => _copies.Find(new SpoolWish(Guid.NewGuid(), "Bill", Length, TimeSpan.Zero));

    /// <summary>The names, and one part up to the end.</summary>
    private static byte[] Receipt(byte fill)
    {
        var name = Encoding.Unicode.GetBytes("Bill\0");
        var file = new byte[Length];
        file.AsSpan().Fill(fill);
        BinaryPrimitives.WriteUInt32LittleEndian(file, 0x0001_0000);
        BinaryPrimitives.WriteInt32LittleEndian(file.AsSpan(4), 16 + name.Length);
        BinaryPrimitives.WriteUInt32LittleEndian(file.AsSpan(8), 16);
        BinaryPrimitives.WriteUInt32LittleEndian(file.AsSpan(12), 0);
        name.CopyTo(file, 16);
        return file;
    }
}
