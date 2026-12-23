using System.Runtime.CompilerServices;
using System.Runtime.InteropServices;
using System.Runtime.InteropServices.ComTypes;
using DayDesk.Agent.Core;
using SkiaSharp;

namespace DayDesk.Agent.Helper;

/// <summary>
/// Makes an MP4 with H.264 out of pictures, with what Windows brings for it (Media Foundation). It has no
/// sound track. It stays in memory, so nothing of it lies on the disk before it is encrypted.
/// </summary>
internal sealed unsafe partial class Film : IDisposable
{
    public const int PicturesASecond = 5;
    private const int BitsASecond = 800_000;
    private const int Version = 0x00020070;

    private static readonly Guid MajorType = new("48eba18e-f8c9-4687-bf11-0a74c9f96a8f");
    private static readonly Guid SubType = new("f7e34c9a-42e8-4714-b74b-cb29d72c35e5");
    private static readonly Guid AverageBits = new("20332624-fb0d-4d9e-bd0d-cbf6786c102e");
    private static readonly Guid Interlace = new("e2724bb8-e676-4806-b4b2-a8d6efb44ccd");
    private static readonly Guid FrameSize = new("1652c33d-d6b2-4012-b834-72030849a37d");
    private static readonly Guid FrameRate = new("c459a2e8-3d2c-4e44-b132-fee5156c7bb0");
    private static readonly Guid PointShape = new("c6376a1e-8d0a-4027-be45-6d9a0ad39bb6");
    private static readonly Guid Profile = new("ad76a80b-2d5c-4e0b-b375-64e520137036");
    private static readonly Guid Colours = new("3e23d450-2c75-4d25-a00e-b91670d12327");
    private static readonly Guid Container = new("150ff23f-4abc-478b-ac4f-e1916fba1cca");
    private static readonly Guid Mpeg4 = new("dc6cd05d-b9d0-40ef-bd35-fa622c1ab28a");
    private static readonly Guid Video = new("73646976-0000-0010-8000-00aa00389b71");
    private static readonly Guid H264 = new("34363248-0000-0010-8000-00aa00389b71");
    private static readonly Guid Nv12 = new("3231564e-0000-0010-8000-00aa00389b71");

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
            Check(MFStartup(Version, 1));
            _started = true;
            _stream = Marshal.GetComInterfaceForObject<FilmInMemory, IStream>(_memory);
            Check(MFCreateMFByteStreamOnStream(_stream, out _bytes));
            Check(MFCreateAttributes(out var how, 1));
            using (var settings = new Held(how))
            {
                Set(how, Container, Mpeg4);
                Check(MFCreateSinkWriterFromURL(null, _bytes, how, out _writer));
            }

            using (var film = TypeOf(H264))
            {
                const uint main = 77;
                Set(film.It, AverageBits, BitsASecond);
                Set(film.It, Profile, main);
                fixed (int* track = &_track)
                {
                    Check(((delegate* unmanaged[Stdcall]<nint, nint, int*, int>)Table(_writer)[3])(_writer, film.It, track));
                }
            }

            using (var picture = TypeOf(Nv12))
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
        var size = _width * _height * 3 / 2;
        Check(MFCreateMemoryBuffer(size, out var buffer));
        using var held = new Held(buffer);
        byte* place;
        Check(((delegate* unmanaged[Stdcall]<nint, byte**, int*, int*, int>)Table(buffer)[3])(buffer, &place, null, null));
        ToNv12(picture, new Span<byte>(place, size));
        Check(((delegate* unmanaged[Stdcall]<nint, int>)Table(buffer)[4])(buffer));
        Check(((delegate* unmanaged[Stdcall]<nint, int, int>)Table(buffer)[6])(buffer, size));

        Check(MFCreateSample(out var sample));
        using var alsoHeld = new Held(sample);
        Check(((delegate* unmanaged[Stdcall]<nint, nint, int>)Table(sample)[42])(sample, buffer));
        Check(((delegate* unmanaged[Stdcall]<nint, long, int>)Table(sample)[36])(sample, at.Ticks));
        Check(((delegate* unmanaged[Stdcall]<nint, long, int>)Table(sample)[38])(sample, TimeSpan.TicksPerSecond / PicturesASecond));
        Check(((delegate* unmanaged[Stdcall]<nint, int, nint, int>)Table(_writer)[6])(_writer, _track, sample));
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
            _ = MFShutdown();
        }
    }

    /// <summary>The colours as films keep them (BT.709): the light of each point, and one colour for each four.</summary>
    internal static void ToNv12(SKBitmap picture, Span<byte> to)
    {
        var (width, height, line) = (picture.Width, picture.Height, picture.RowBytes);
        var from = (byte*)picture.GetPixels();
        var light = to[..(width * height)];
        var colour = to[(width * height)..];
        for (var y = 0; y < height; y++)
        {
            var point = from + ((long)y * line);
            var row = light.Slice(y * width, width);
            for (var x = 0; x < width; x++, point += 4)
            {
                row[x] = (byte)(((point[2] * 47) + (point[1] * 157) + (point[0] * 16) + 4224) >> 8);
            }
        }

        for (var y = 0; y + 1 < height; y += 2)
        {
            var point = from + ((long)y * line);
            var row = colour.Slice(y / 2 * width, width);
            for (var x = 0; x + 1 < width; x += 2, point += 8)
            {
                var below = point + line;
                var blue = (point[0] + point[4] + below[0] + below[4] + 2) >> 2;
                var green = (point[1] + point[5] + below[1] + below[5] + 2) >> 2;
                var red = (point[2] + point[6] + below[2] + below[6] + 2) >> 2;
                row[x] = (byte)(((red * -26) - (green * 86) + (blue * 112) + 32896) >> 8);
                row[x + 1] = (byte)(((red * 112) - (green * 102) - (blue * 10) + 32896) >> 8);
            }
        }
    }

    private Held TypeOf(Guid kind)
    {
        const uint wholePictures = 2;
        const uint bt709 = 1;
        Check(MFCreateMediaType(out var type));
        Set(type, MajorType, Video);
        Set(type, SubType, kind);
        Set(type, Interlace, wholePictures);
        Set(type, Colours, bt709);
        Set(type, FrameSize, _width, _height);
        Set(type, FrameRate, PicturesASecond, 1);
        Set(type, PointShape, 1, 1);
        return new Held(type);
    }

    private static void Set(nint on, Guid what, Guid value) =>
        Check(((delegate* unmanaged[Stdcall]<nint, Guid*, Guid*, int>)Table(on)[24])(on, &what, &value));

    private static void Set(nint on, Guid what, uint value) =>
        Check(((delegate* unmanaged[Stdcall]<nint, Guid*, uint, int>)Table(on)[21])(on, &what, value));

    private static void Set(nint on, Guid what, int one, int other) =>
        Check(((delegate* unmanaged[Stdcall]<nint, Guid*, ulong, int>)Table(on)[22])(on, &what, ((ulong)(uint)one << 32) | (uint)other));

    private static void** Table(nint thing) => *(void***)thing;

    /// <summary>The line is all that tells one step from another in the log of a PC that nobody can look at.</summary>
    private static void Check(int result, [CallerLineNumber] int line = 0)
    {
        if (result < 0)
        {
            throw new COMException($"in line {line} of Film", result);
        }
    }

    [LibraryImport("mfplat.dll")]
    private static partial int MFStartup(int version, int flags);

    [LibraryImport("mfplat.dll")]
    private static partial int MFShutdown();

    [LibraryImport("mfplat.dll")]
    private static partial int MFCreateMediaType(out nint type);

    [LibraryImport("mfplat.dll")]
    private static partial int MFCreateAttributes(out nint attributes, int count);

    [LibraryImport("mfplat.dll")]
    private static partial int MFCreateSample(out nint sample);

    [LibraryImport("mfplat.dll")]
    private static partial int MFCreateMemoryBuffer(int size, out nint buffer);

    [LibraryImport("mfplat.dll")]
    private static partial int MFCreateMFByteStreamOnStream(nint stream, out nint bytes);

    [LibraryImport("mfreadwrite.dll", StringMarshalling = StringMarshalling.Utf16)]
    private static partial int MFCreateSinkWriterFromURL(string? address, nint bytes, nint attributes, out nint writer);

    private readonly struct Held(nint it) : IDisposable
    {
        public nint It => it;

        public void Dispose() => Marshal.Release(it);
    }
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
