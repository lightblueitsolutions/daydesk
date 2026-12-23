using System.Diagnostics;
using System.Runtime.InteropServices;
using DayDesk.Agent.Video;

namespace DayDesk.Agent.Helper;

/// <summary>
/// The sound that this PC plays, for a live view that was asked for with sound. Windows gives it out as a copy of
/// what goes to the speakers (WASAPI loopback). The microphone is another device, and nothing here can open it.
/// </summary>
internal static unsafe partial class Speakers
{
    private static readonly Guid Devices = new("bcde0395-e52f-467c-8e3d-c4579291692e");
    private static readonly Guid DevicesKind = new("a95664d2-9614-4f35-a746-de8db63617e6");
    private static readonly Guid Client = new("1cb9ad4c-dbfa-4c32-b178-c2f568a703b2");
    private static readonly Guid Capture = new("c8adbd64-e71e-48a0-a4de-185c395cd317");

    /// <summary>Gives 20 milliseconds at a time until it is stopped. Comes back when there are no speakers, or when others were chosen.</summary>
    public static void Listen(Action<short[]> heard, CancellationToken stop)
    {
        var held = new List<nint>();
        try
        {
            fixed (Guid* devices = &Devices, devicesKind = &DevicesKind, client = &Client, capture = &Capture)
            {
                const uint inThisProcess = 1;
                Check(CoCreateInstance(devices, 0, inThisProcess, devicesKind, out var all));
                held.Add(all);

                var speakers = Chosen(all);
                held.Add(speakers);
                nint sound;
                Check(((delegate* unmanaged[Stdcall]<nint, Guid*, uint, nint, nint*, int>)Table(speakers)[3])(speakers, client, inThisProcess, 0, &sound));
                held.Add(sound);

                const int shared = 0;
                const int copyOfWhatIsPlayed = 0x00020000;
                const int inOurFormat = unchecked((int)0x88000000);
                const long roomFor = 2_000_000;
                var format = new Format
                {
                    Kind = 1, Channels = SoundWriter.Channels, SamplesASecond = SoundWriter.SamplesASecond,
                    BytesASecond = SoundWriter.SamplesASecond * SoundWriter.Channels * 2, BytesASample = SoundWriter.Channels * 2, Bits = 16,
                };
                Check(((delegate* unmanaged[Stdcall]<nint, int, int, long, long, Format*, Guid*, int>)Table(sound)[3])(
                    sound, shared, copyOfWhatIsPlayed | inOurFormat, roomFor, 0, &format, null));
                nint from;
                Check(((delegate* unmanaged[Stdcall]<nint, Guid*, nint*, int>)Table(sound)[14])(sound, capture, &from));
                held.Add(from);
                Check(((delegate* unmanaged[Stdcall]<nint, int>)Table(sound)[10])(sound));
                var chosen = NameOf(speakers);
                Pump(from, heard, () => stop.IsCancellationRequested, () => NameOfChosen(all) == chosen);
                _ = ((delegate* unmanaged[Stdcall]<nint, int>)Table(sound)[11])(sound);
            }
        }
        catch (COMException)
        {
            // No speakers, or they were unplugged. The live view goes on without sound.
        }
        finally
        {
            held.Reverse();
            held.ForEach(h => Marshal.Release(h));
        }
    }

    /// <summary>While nothing plays Windows gives nothing. Then silence is sent, so that sound and picture stay together.</summary>
    private static void Pump(nint from, Action<short[]> heard, Func<bool> isOver, Func<bool> areStillChosen)
    {
        const int piece = SoundWriter.SamplesInPiece * SoundWriter.Channels;
        const int mostWaiting = piece * 10;
        const int lookEvery = 100;
        var waiting = new Queue<short>();
        var clock = Stopwatch.StartNew();
        for (var number = 0L; !isOver() && (number % lookEvery != 0 || areStillChosen()); number++)
        {
            var due = TimeSpan.FromMilliseconds(20 * number);
            Pace.Until(due, clock);
            if (clock.Elapsed - due > TimeSpan.FromSeconds(1))
            {
                // The PC slept.
                number = (long)(clock.Elapsed.TotalMilliseconds / 20);
            }

            while (true)
            {
                int samples;
                Check(((delegate* unmanaged[Stdcall]<nint, int*, int>)Table(from)[5])(from, &samples));
                if (samples == 0)
                {
                    break;
                }

                const int silent = 2;
                short* sound;
                int flags;
                Check(((delegate* unmanaged[Stdcall]<nint, short**, int*, int*, long*, long*, int>)Table(from)[3])(from, &sound, &samples, &flags, null, null));
                for (var i = 0; i < samples * SoundWriter.Channels; i++)
                {
                    waiting.Enqueue((flags & silent) != 0 ? (short)0 : sound[i]);
                }

                Check(((delegate* unmanaged[Stdcall]<nint, int, int>)Table(from)[4])(from, samples));
            }

            while (waiting.Count > mostWaiting)
            {
                waiting.Dequeue();
            }

            var next = new short[piece];
            for (var i = 0; i < piece && waiting.TryDequeue(out var one); i++)
            {
                next[i] = one;
            }

            heard(next);
        }
    }

    /// <summary>What Windows plays on, as opposed to what it records from. That is the only kind that is ever asked for.</summary>
    private static nint Chosen(nint all)
    {
        const int played = 0;
        const int forAnything = 0;
        nint speakers;
        Check(((delegate* unmanaged[Stdcall]<nint, int, int, nint*, int>)Table(all)[4])(all, played, forAnything, &speakers));
        return speakers;
    }

    private static string? NameOfChosen(nint all)
    {
        var speakers = Chosen(all);
        try
        {
            return NameOf(speakers);
        }
        finally
        {
            Marshal.Release(speakers);
        }
    }

    private static string? NameOf(nint speakers)
    {
        nint name;
        Check(((delegate* unmanaged[Stdcall]<nint, nint*, int>)Table(speakers)[5])(speakers, &name));
        var text = Marshal.PtrToStringUni(name);
        Marshal.FreeCoTaskMem(name);
        return text;
    }

    private static void** Table(nint thing) => *(void***)thing;

    private static void Check(int result)
    {
        if (result < 0)
        {
            throw new COMException("The speakers can't be heard.", result);
        }
    }

    [LibraryImport("ole32.dll")]
    private static partial int CoCreateInstance(Guid* what, nint outer, uint where, Guid* how, out nint made);

    /// <summary>A WAVEFORMATEX of plain samples.</summary>
    [StructLayout(LayoutKind.Sequential, Pack = 1)]
    private struct Format
    {
        public short Kind;
        public short Channels;
        public int SamplesASecond;
        public int BytesASecond;
        public short BytesASample;
        public short Bits;
        public short More;
    }
}
