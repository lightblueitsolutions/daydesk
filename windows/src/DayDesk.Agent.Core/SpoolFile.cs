using System.Buffers.Binary;

namespace DayDesk.Agent.Core;

public enum SpoolKind
{
    /// <summary>The printer's own language. Nobody but the printer can make a picture of it.</summary>
    Raw,

    /// <summary>A Windows picture (EMF) for each page.</summary>
    Pictures,

    /// <summary>An XPS document.</summary>
    Xps,
}

/// <summary>
/// What Windows keeps of a print job until the printer has it. Its pages are found here and drawn elsewhere. The
/// layout is Microsoft's own description of EMF spool files, [MS-EMFSPOOL].
/// </summary>
public sealed class SpoolFile
{
    private const uint Version = 0x0001_0000;
    private const int RecordHead = 8;
    private const int PictureHead = 88;

    private SpoolFile(SpoolKind kind, IReadOnlyList<Range> pages, bool isWhole = false) => (Kind, Pages, IsWhole) = (kind, pages, isWhole);

    public SpoolKind Kind { get; }

    /// <summary>Where each page's picture is. Empty for the other kinds.</summary>
    public IReadOnlyList<Range> Pages { get; }

    /// <summary>Whether its parts end exactly where the file does. False for the printer's own language.</summary>
    public bool IsWhole { get; }

    public static SpoolFile Of(ReadOnlySpan<byte> file)
    {
        if (file.StartsWith("PK\u0003\u0004"u8))
        {
            return new SpoolFile(SpoolKind.Xps, [], IsWholePackage(file));
        }

        var pages = new List<Range>();
        var end = 0L;
        if (file.Length >= RecordHead && BinaryPrimitives.ReadUInt32LittleEndian(file) == Version)
        {
            for (long at = BinaryPrimitives.ReadUInt32LittleEndian(file[4..]); at >= RecordHead && at + RecordHead <= file.Length;)
            {
                var head = file[(int)at..];
                var (kind, size) = (BinaryPrimitives.ReadUInt32LittleEndian(head), BinaryPrimitives.ReadUInt32LittleEndian(head[4..]));
                var start = at + RecordHead;
                if (kind == 0 || start + size > file.Length)
                {
                    break;
                }

                if (IsPage(kind) && IsPicture(file.Slice((int)start, (int)size)))
                {
                    pages.Add((int)start..(int)(start + size));
                }

                at = end = start + size;
            }
        }

        return new SpoolFile(pages.Count > 0 ? SpoolKind.Pictures : SpoolKind.Raw, pages, pages.Count > 0 && end == file.Length);
    }

    /// <summary>
    /// An XPS document is a ZIP file. The last thing in it says where the list of its parts is, and is written when all the
    /// rest is there.
    /// </summary>
    private static bool IsWholePackage(ReadOnlySpan<byte> file)
    {
        const int endLength = 22;
        const uint inTheLongForm = uint.MaxValue;
        if (file.Length < endLength || file[^endLength..] is var end && (!end.StartsWith("PK\u0005\u0006"u8) || end[20..].ContainsAnyExcept((byte)0)))
        {
            return false;
        }

        var (size, at) = (BinaryPrimitives.ReadUInt32LittleEndian(end[12..]), BinaryPrimitives.ReadUInt32LittleEndian(end[16..]));
        return at == inTheLongForm || size == inTheLongForm
            || ((long)at + size <= file.Length - endLength && file[(int)at..].StartsWith("PK\u0001\u0002"u8));
    }

    /// <summary>A whole page, a page on a form, each also in black and white, and the newer form of a page.</summary>
    private static bool IsPage(uint kind) => kind is 0x1 or 0x9 or 0xA or 0xB or 0xC;

    private static bool IsPicture(ReadOnlySpan<byte> page) =>
        page.Length >= PictureHead && BinaryPrimitives.ReadUInt32LittleEndian(page) == 1 && page[40..44].SequenceEqual(" EMF"u8);
}
