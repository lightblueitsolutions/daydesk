using System.Runtime.InteropServices;
using DayDesk.Agent.Core;
using SkiaSharp;
using static DayDesk.Agent.Helper.MediaFoundation;

namespace DayDesk.Agent.Helper;

/// <summary>
/// Makes H.264 for a live view with Windows' own encoder: each picture comes out at once, and a whole one when
/// a viewer needs it. Nothing of it is kept.
/// </summary>
internal sealed unsafe partial class LiveEncoder : IDisposable
{
    public const int PicturesASecond = 10;
    private const int NeedsMore = unchecked((int)0xC00D6D72);

    private static readonly Guid Encoder = new("6ca50344-051a-4ded-9779-a43305165e35");
    private static readonly Guid Transform = new("bf94c121-5b05-4e6f-8000-ba598961414d");
    private static readonly Guid Settings = new("901db4c7-31ce-41a2-85dc-8fa0bf41b8da");
    private static readonly Guid AtOnce = new("9c27891a-ed7a-40e1-88e8-b22727a024ee");
    private static readonly Guid HowBits = new("1c0608e9-370c-4710-8a58-cb6181c42423");
    private static readonly Guid MeanBits = new("f7222374-2144-4815-b550-a37f8e12ee52");
    private static readonly Guid WholeEvery = new("95f31b26-95a4-41aa-9303-246a7fc6eef1");
    private static readonly Guid WholeNow = new("398c1b98-8353-475a-9ef2-8f265d260345");

    private nint _encoder;
    private nint _settings;
    private int _longest;
    private bool _started;
    private int _bitsASecond = LineQuality.Best;

    /// <summary>Both sizes are even. Throws when this Windows has no H.264.</summary>
    public LiveEncoder(int width, int height)
    {
        (Width, Height) = (width, height);
        try
        {
            Begin();
            _started = true;
            fixed (Guid* encoder = &Encoder, transform = &Transform, settings = &Settings)
            {
                const uint inThisProcess = 1;
                Check(CoCreateInstance(encoder, 0, inThisProcess, transform, out _encoder));
                Check(Marshal.QueryInterface(_encoder, in *settings, out _settings));
            }

            const uint asNeeded = 2;
            TrySet(HowBits, asNeeded);
            TrySet(MeanBits, LineQuality.Best);

            // A viewer who needs a whole picture asks for one. Between those only what changed is sent.
            TrySet(WholeEvery, PicturesASecond * 60);
            SetAtOnce();

            using (var video = TypeOf(H264, width, height, PicturesASecond))
            {
                const uint baseline = 66;
                Set(video.It, AverageBits, LineQuality.Best);
                Set(video.It, Profile, baseline);
                Check(((delegate* unmanaged[Stdcall]<nint, int, nint, int, int>)Table(_encoder)[16])(_encoder, 0, video.It, 0));
            }

            using (var picture = TypeOf(Nv12, width, height, PicturesASecond))
            {
                Check(((delegate* unmanaged[Stdcall]<nint, int, nint, int, int>)Table(_encoder)[15])(_encoder, 0, picture.It, 0));
            }

            OutputInfo info;
            Check(((delegate* unmanaged[Stdcall]<nint, int, OutputInfo*, int>)Table(_encoder)[7])(_encoder, 0, &info));
            _longest = Math.Max(info.Size, width * height * 3 / 2);
            const int beginStreaming = 0x10000000;
            const int startOfStream = 0x10000003;
            Tell(beginStreaming);
            Tell(startOfStream);
        }
        catch
        {
            Dispose();
            throw;
        }
    }

    public int Width { get; }

    public int Height { get; }

    /// <summary>May change while it runs. It begins with the best.</summary>
    public int BitsASecond
    {
        get => _bitsASecond;
        set
        {
            if (value != _bitsASecond)
            {
                _bitsASecond = value;
                TrySet(MeanBits, (uint)value);
            }
        }
    }

    /// <summary>Later pictures have a later time. The answer is empty when the encoder keeps this one back.</summary>
    public byte[] Write(SKBitmap picture, TimeSpan at, bool wholePicture)
    {
        if (wholePicture)
        {
            TrySet(WholeNow, 1);
        }

        using (var sample = SampleOf(picture, at, TimeSpan.FromSeconds(1.0 / PicturesASecond)))
        {
            Check(((delegate* unmanaged[Stdcall]<nint, int, nint, int, int>)Table(_encoder)[24])(_encoder, 0, sample.It, 0));
        }

        using var buffer = BufferOf(_longest);
        using var room = SampleWith(buffer);
        using var all = new MemoryStream();
        while (true)
        {
            Check(((delegate* unmanaged[Stdcall]<nint, int, int>)Table(buffer.It)[6])(buffer.It, 0));
            var output = new Output { Sample = room.It };
            int status;
            var result = ((delegate* unmanaged[Stdcall]<nint, int, int, Output*, int*, int>)Table(_encoder)[25])(_encoder, 0, 1, &output, &status);
            if (output.Events != 0)
            {
                Marshal.Release(output.Events);
            }

            if (result == NeedsMore)
            {
                return all.ToArray();
            }

            Check(result);
            byte* bytes;
            int length;
            Check(((delegate* unmanaged[Stdcall]<nint, byte**, int*, int*, int>)Table(buffer.It)[3])(buffer.It, &bytes, null, &length));
            all.Write(new ReadOnlySpan<byte>(bytes, length));
            Check(((delegate* unmanaged[Stdcall]<nint, int>)Table(buffer.It)[4])(buffer.It));
        }
    }

    public void Dispose()
    {
        foreach (var held in (nint[])[_settings, _encoder])
        {
            if (held != 0)
            {
                Marshal.Release(held);
            }
        }

        (_settings, _encoder) = (0, 0);
        if (_started)
        {
            _started = false;
            End();
        }
    }

    private void Tell(int message) =>
        Check(((delegate* unmanaged[Stdcall]<nint, int, nint, int>)Table(_encoder)[23])(_encoder, message, 0));

    /// <summary>An encoder that doesn't know a setting works without it.</summary>
    private void TrySet(Guid what, uint value)
    {
        const short number = 19;
        var how = new Value { Kind = number, Number = value };
        _ = ((delegate* unmanaged[Stdcall]<nint, Guid*, Value*, int>)Table(_settings)[9])(_settings, &what, &how);
    }

    private void SetAtOnce()
    {
        const short yesOrNo = 11;
        const uint yes = 0xFFFF;
        var what = AtOnce;
        var how = new Value { Kind = yesOrNo, Number = yes };
        _ = ((delegate* unmanaged[Stdcall]<nint, Guid*, Value*, int>)Table(_settings)[9])(_settings, &what, &how);
    }

    [LibraryImport("ole32.dll")]
    private static partial int CoCreateInstance(Guid* what, nint outer, uint where, Guid* how, out nint made);

    [StructLayout(LayoutKind.Sequential)]
    private struct OutputInfo
    {
        public int Flags;
        public int Size;
        public int Alignment;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct Output
    {
        public int Stream;
        public nint Sample;
        public int Status;
        public nint Events;
    }

    /// <summary>A VARIANT with a number in it.</summary>
    [StructLayout(LayoutKind.Explicit, Size = 24)]
    private struct Value
    {
        [FieldOffset(0)]
        public short Kind;

        [FieldOffset(8)]
        public uint Number;
    }
}
