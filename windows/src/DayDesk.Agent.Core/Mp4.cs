using System.Buffers.Binary;
using System.Text;

namespace DayDesk.Agent.Core;

/// <summary>
/// Windows writes the index of an MP4 at its end. A browser wants it at the front, or it has to fetch the
/// whole clip before it can show the first picture.
/// </summary>
public static class Mp4
{
    private static readonly HashSet<string> Holders = ["moov", "trak", "mdia", "minf", "stbl"];

    /// <summary>The same clip with its index first.</summary>
    public static byte[] IndexFirst(byte[] clip)
    {
        var parts = Parts(clip, 0, clip.Length);
        var index = parts.FindIndex(p => p.Kind == "moov");
        var pictures = parts.FindIndex(p => p.Kind == "mdat");
        if (index < 0 || pictures < 0)
        {
            throw new InvalidDataException("This isn't a whole MP4 clip.");
        }

        if (index < pictures)
        {
            return clip;
        }

        var moov = clip.AsSpan(parts[index].At, parts[index].Length).ToArray();
        MovePlaces(moov, 0, moov.Length, moov.Length);
        var front = parts[0].Kind == "ftyp" ? parts[0].Length : 0;
        var whole = new byte[clip.Length];
        clip.AsSpan(0, front).CopyTo(whole);
        moov.CopyTo(whole, front);
        clip.AsSpan(front, parts[index].At - front).CopyTo(whole.AsSpan(front + moov.Length));
        var after = parts[index].At + moov.Length;
        clip.AsSpan(after).CopyTo(whole.AsSpan(after));
        return whole;
    }

    /// <summary>The kinds of the parts, in their order, for tests.</summary>
    public static IReadOnlyList<string> Kinds(byte[] clip) => [.. Parts(clip, 0, clip.Length).Select(p => p.Kind)];

    /// <summary>The index says where in the file each picture stands. They all move back by the size of the index.</summary>
    private static void MovePlaces(byte[] moov, int from, int to, int by)
    {
        foreach (var (kind, at, length, head) in Parts(moov, from, to))
        {
            if (Holders.Contains(kind))
            {
                MovePlaces(moov, at + head, at + length, by);
            }
            else if (kind is "stco" or "co64")
            {
                var size = kind == "stco" ? 4 : 8;
                var body = moov.AsSpan(at + head, length - head);
                var count = BinaryPrimitives.ReadUInt32BigEndian(body[4..]);
                if (count > (body.Length - 8) / size)
                {
                    throw new InvalidDataException("The clip's index is broken.");
                }

                for (var i = 0; i < count; i++)
                {
                    var place = body[(8 + (i * size))..];
                    if (size == 4)
                    {
                        BinaryPrimitives.WriteUInt32BigEndian(place, checked(BinaryPrimitives.ReadUInt32BigEndian(place) + (uint)by));
                    }
                    else
                    {
                        BinaryPrimitives.WriteUInt64BigEndian(place, BinaryPrimitives.ReadUInt64BigEndian(place) + (ulong)by);
                    }
                }
            }
        }
    }

    private static List<(string Kind, int At, int Length, int Head)> Parts(byte[] clip, int from, int to)
    {
        var parts = new List<(string, int, int, int)>();
        for (var at = from; at < to;)
        {
            if (to - at < 8)
            {
                throw new InvalidDataException("The clip is cut off.");
            }

            long length = BinaryPrimitives.ReadUInt32BigEndian(clip.AsSpan(at));
            var head = 8;
            if (length == 1 && to - at >= 16)
            {
                length = BinaryPrimitives.ReadInt64BigEndian(clip.AsSpan(at + 8));
                head = 16;
            }

            length = length == 0 ? to - at : length;
            if (length < head || length > to - at)
            {
                throw new InvalidDataException("The clip is cut off.");
            }

            parts.Add((Encoding.ASCII.GetString(clip, at + 4, 4), at, (int)length, head));
            at += (int)length;
        }

        return parts;
    }
}
