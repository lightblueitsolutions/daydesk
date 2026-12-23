using System.Runtime.InteropServices;
using System.Runtime.InteropServices.ComTypes;
using DayDesk.Agent.Core;
using SkiaSharp;
using static DayDesk.Agent.Helper.MediaFoundation;

namespace DayDesk.Agent.Helper;

/// <summary>
/// Makes an MP4 with H.264 out of pictures, with what Windows brings for it (Media Foundation). It has no
/// sound track. It stays in memory, so nothing of it lies on the disk before it is encrypted.
/// </summary>
internal sealed unsafe partial class Film : IDisposable
{
    public const int PicturesASecond = 5;
    private const int BitsASecond = 800_000;

    private static readonly Guid Container = new("150ff23f-4abc-478b-ac4f-e1916fba1cca");
    private static readonly Guid Mpeg4 = new("dc6cd05d-b9d0-40ef-bd35-fa622c1ab28a");

    private readonly int _width;
    private readonly int _height;
    private readonly FilmInMemory _memory = new();
    private nint _stream;
    private nint _bytes;
    private nint _writer;
    private int _track;
    private bool _started;

    /// <summary>Both sizes are even. Throws when this Windows has no H.264, as the N editions don't.</summary>
    public Film(int width, int height)
    {
        (_width, _height) = (width, height);
        try
        {
            Begin();
            _started = true;
            _stream = Marshal.GetComInterfaceForObject<FilmInMemory, IStream>(_memory);
            Check(MFCreateMFByteStreamOnStream(_stream, out _bytes));
            Check(MFCreateAttributes(out var how, 1));
            using (var settings = new Held(how))
            {
                Set(how, Container, Mpeg4);
                Check(MFCreateSinkWriterFromURL(null, _bytes, how, out _writer));
            }

            using (var film = TypeOf(H264, _width, _height, PicturesASecond))
            {
                const uint main = 77;
                Set(film.It, AverageBits, BitsASecond);
                Set(film.It, Profile, main);
                fixed (int* track = &_track)
                {
                    Check(((delegate* unmanaged[Stdcall]<nint, nint, int*, int>)Table(_writer)[3])(_writer, film.It, track));
                }
            }

            using (var picture = TypeOf(Nv12, _width, _height, PicturesASecond))
            {
                Check(((delegate* unmanaged[Stdcall]<nint, int, nint, nint, int>)Table(_writer)[4])(_writer, _track, picture.It, 0));
            }

            Check(((delegate* unmanaged[Stdcall]<nint, int>)Table(_writer)[5])(_writer));
        }
        catch
        {
            Dispose();
            throw;
        }
    }

    /// <summary>At is how long after the beginning this picture was taken. Later ones come later.</summary>
    public void Add(SKBitmap picture, TimeSpan at)
    {
        using var sample = SampleOf(picture, at, TimeSpan.FromSeconds(1.0 / PicturesASecond));
        Check(((delegate* unmanaged[Stdcall]<nint, int, nint, int>)Table(_writer)[6])(_writer, _track, sample.It));
    }

    /// <summary>The whole clip, with its index at the front.</summary>
    public byte[] Finish()
    {
        Check(((delegate* unmanaged[Stdcall]<nint, int>)Table(_writer)[11])(_writer));
        return Mp4.IndexFirst(_memory.TakeAll());
    }

    public void Dispose()
    {
        foreach (var held in (nint[])[_writer, _bytes, _stream])
        {
            if (held != 0)
            {
                Marshal.Release(held);
            }
        }

        (_writer, _bytes, _stream) = (0, 0, 0);
        if (_started)
        {
            _started = false;
            End();
        }
    }

    [LibraryImport("mfplat.dll")]
    private static partial int MFCreateAttributes(out nint attributes, int count);

    [LibraryImport("mfplat.dll")]
    private static partial int MFCreateMFByteStreamOnStream(nint stream, out nint bytes);

    [LibraryImport("mfreadwrite.dll", StringMarshalling = StringMarshalling.Utf16)]
    private static partial int MFCreateSinkWriterFromURL(string? address, nint bytes, nint attributes, out nint writer);
}

/// <summary>
/// The memory that Windows writes the film into. Windows' own stream in memory doesn't say that it can be
/// written to, and then no film begins.
/// </summary>
internal sealed class FilmInMemory : IStream
{
    private readonly Lock _gate = new();
    private MemoryStream _all = new();

    /// <summary>Lets go of its own copy: on a small PC a clip shouldn't be there more often than needed.</summary>
    public byte[] TakeAll()
    {
        lock (_gate)
        {
            var film = _all.ToArray();
            _all = new MemoryStream();
            return film;
        }
    }

    public void Read(byte[] pv, int cb, nint pcbRead)
    {
        lock (_gate)
        {
            Say(pcbRead, _all.Read(pv, 0, cb));
        }
    }

    public void Write(byte[] pv, int cb, nint pcbWritten)
    {
        lock (_gate)
        {
            _all.Write(pv, 0, cb);
            Say(pcbWritten, cb);
        }
    }

    public void Seek(long dlibMove, int dwOrigin, nint plibNewPosition)
    {
        lock (_gate)
        {
            var place = _all.Seek(dlibMove, (SeekOrigin)dwOrigin);
            if (plibNewPosition != 0)
            {
                Marshal.WriteInt64(plibNewPosition, place);
            }
        }
    }

    public void SetSize(long libNewSize)
    {
        lock (_gate)
        {
            _all.SetLength(libNewSize);
        }
    }

    public void Stat(out STATSTG pstatstg, int grfStatFlag)
    {
        const int stream = 2;
        const int readAndWrite = 2;
        lock (_gate)
        {
            pstatstg = new STATSTG { type = stream, cbSize = _all.Length, grfMode = readAndWrite };
        }
    }

    public void Commit(int grfCommitFlags)
    {
    }

    public void Revert() => throw new NotSupportedException();

    public void Clone(out IStream ppstm) => throw new NotSupportedException();

    public void CopyTo(IStream pstm, long cb, nint pcbRead, nint pcbWritten) => throw new NotSupportedException();

    public void LockRegion(long libOffset, long cb, int dwLockType) => throw new NotSupportedException();

    public void UnlockRegion(long libOffset, long cb, int dwLockType) => throw new NotSupportedException();

    private static void Say(nint place, int count)
    {
        if (place != 0)
        {
            Marshal.WriteInt32(place, count);
        }
    }
}
