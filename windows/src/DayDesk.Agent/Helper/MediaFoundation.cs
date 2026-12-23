using System.Runtime.CompilerServices;
using System.Runtime.InteropServices;
using SkiaSharp;

namespace DayDesk.Agent.Helper;

/// <summary>What clips and live video share of the part of Windows that writes H.264 (Media Foundation).</summary>
internal static unsafe partial class MediaFoundation
{
    public static readonly Guid MajorType = new("48eba18e-f8c9-4687-bf11-0a74c9f96a8f");
    public static readonly Guid SubType = new("f7e34c9a-42e8-4714-b74b-cb29d72c35e5");
    public static readonly Guid AverageBits = new("20332624-fb0d-4d9e-bd0d-cbf6786c102e");
    public static readonly Guid Interlace = new("e2724bb8-e676-4806-b4b2-a8d6efb44ccd");
    public static readonly Guid FrameSize = new("1652c33d-d6b2-4012-b834-72030849a37d");
    public static readonly Guid FrameRate = new("c459a2e8-3d2c-4e44-b132-fee5156c7bb0");
    public static readonly Guid PointShape = new("c6376a1e-8d0a-4027-be45-6d9a0ad39bb6");
    public static readonly Guid Profile = new("ad76a80b-2d5c-4e0b-b375-64e520137036");
    public static readonly Guid Colours = new("3e23d450-2c75-4d25-a00e-b91670d12327");
    public static readonly Guid Video = new("73646976-0000-0010-8000-00aa00389b71");
    public static readonly Guid H264 = new("34363248-0000-0010-8000-00aa00389b71");
    public static readonly Guid Nv12 = new("3231564e-0000-0010-8000-00aa00389b71");

    /// <summary>Throws when this Windows has no such part, as the N editions don't. Each Begin has its End.</summary>
    public static void Begin()
    {
        const int version = 0x00020070;
        const int withoutNetwork = 1;
        Check(MFStartup(version, withoutNetwork));
    }

    public static void End() => _ = MFShutdown();

    /// <summary>One picture for an encoder. At is how long after the beginning it was taken.</summary>
    public static Held SampleOf(SKBitmap picture, TimeSpan at, TimeSpan shownFor)
    {
        var size = picture.Width * picture.Height * 3 / 2;
        using var buffer = BufferOf(size);
        byte* place;
        Check(((delegate* unmanaged[Stdcall]<nint, byte**, int*, int*, int>)Table(buffer.It)[3])(buffer.It, &place, null, null));
        ToNv12(picture, new Span<byte>(place, size));
        Check(((delegate* unmanaged[Stdcall]<nint, int>)Table(buffer.It)[4])(buffer.It));
        Check(((delegate* unmanaged[Stdcall]<nint, int, int>)Table(buffer.It)[6])(buffer.It, size));

        var sample = SampleWith(buffer);
        Check(((delegate* unmanaged[Stdcall]<nint, long, int>)Table(sample.It)[36])(sample.It, at.Ticks));
        Check(((delegate* unmanaged[Stdcall]<nint, long, int>)Table(sample.It)[38])(sample.It, shownFor.Ticks));
        return sample;
    }

    public static Held SampleWith(Held buffer)
    {
        Check(MFCreateSample(out var sample));
        Check(((delegate* unmanaged[Stdcall]<nint, nint, int>)Table(sample)[42])(sample, buffer.It));
        return new Held(sample);
    }

    public static Held BufferOf(int size)
    {
        Check(MFCreateMemoryBuffer(size, out var buffer));
        return new Held(buffer);
    }

    /// <summary>The colours as films keep them (BT.709): the light of each point, and one colour for each four.</summary>
    public static void ToNv12(SKBitmap picture, Span<byte> to)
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

    public static Held TypeOf(Guid kind, int width, int height, int picturesASecond)
    {
        const uint wholePictures = 2;
        const uint bt709 = 1;
        Check(MFCreateMediaType(out var type));
        Set(type, MajorType, Video);
        Set(type, SubType, kind);
        Set(type, Interlace, wholePictures);
        Set(type, Colours, bt709);
        Set(type, FrameSize, width, height);
        Set(type, FrameRate, picturesASecond, 1);
        Set(type, PointShape, 1, 1);
        return new Held(type);
    }

    public static void Set(nint on, Guid what, Guid value) =>
        Check(((delegate* unmanaged[Stdcall]<nint, Guid*, Guid*, int>)Table(on)[24])(on, &what, &value));

    public static void Set(nint on, Guid what, uint value) =>
        Check(((delegate* unmanaged[Stdcall]<nint, Guid*, uint, int>)Table(on)[21])(on, &what, value));

    public static void Set(nint on, Guid what, int one, int other) =>
        Check(((delegate* unmanaged[Stdcall]<nint, Guid*, ulong, int>)Table(on)[22])(on, &what, ((ulong)(uint)one << 32) | (uint)other));

    public static void** Table(nint thing) => *(void***)thing;

    /// <summary>The line is all that tells one step from another in the log of a PC that nobody can look at.</summary>
    public static void Check(int result, [CallerLineNumber] int line = 0, [CallerFilePath] string file = "")
    {
        if (result < 0)
        {
            throw new COMException($"in line {line} of {Path.GetFileName(file)}: 0x{result:X8}", result);
        }
    }

    [LibraryImport("mfplat.dll")]
    private static partial int MFStartup(int version, int flags);

    [LibraryImport("mfplat.dll")]
    private static partial int MFShutdown();

    [LibraryImport("mfplat.dll")]
    private static partial int MFCreateMediaType(out nint type);

    [LibraryImport("mfplat.dll")]
    private static partial int MFCreateSample(out nint sample);

    [LibraryImport("mfplat.dll")]
    private static partial int MFCreateMemoryBuffer(int size, out nint buffer);

    public readonly struct Held(nint it) : IDisposable
    {
        public nint It => it;

        public void Dispose() => Marshal.Release(it);
    }
}
