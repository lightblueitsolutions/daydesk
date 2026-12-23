using System.Buffers.Binary;
using System.Security.Cryptography;
using System.Text;

namespace DayDesk.Agent.Core;

/// <summary>
/// Writes a file that only this program can read, piece by piece, so a clip never has to fit in memory.
/// Each piece knows its place and whether it is the last, so none can be left out or swapped.
/// </summary>
public sealed class SealedWriter : IDisposable
{
    internal const int PieceSize = 1 << 20;
    internal const int NonceSize = 12;
    internal const int TagSize = 16;

    private readonly FileStream _file;
    private readonly AesGcm _cipher;
    private readonly string _name;
    private readonly byte[] _piece = new byte[PieceSize];
    private int _held;
    private int _number;

    public SealedWriter(string path, byte[] key, string name)
    {
        _file = new FileStream(path, FileMode.Create, FileAccess.Write, FileShare.None);
        _cipher = new AesGcm(key, TagSize);
        _name = name;
    }

    public void Append(ReadOnlySpan<byte> bytes)
    {
        while (bytes.Length > 0)
        {
            if (_held == PieceSize)
            {
                Seal(isLast: false);
            }

            var taken = Math.Min(PieceSize - _held, bytes.Length);
            bytes[..taken].CopyTo(_piece.AsSpan(_held));
            _held += taken;
            bytes = bytes[taken..];
        }
    }

    /// <summary>Without it the file can't be read: it would have no end.</summary>
    public void Finish()
    {
        Seal(isLast: true);
        _file.Flush(flushToDisk: true);
    }

    public void Dispose()
    {
        _file.Dispose();
        _cipher.Dispose();
    }

    internal static byte[] Place(string name, int number, bool isLast) => Encoding.UTF8.GetBytes($"{name}|{number}|{(isLast ? "end" : "more")}");

    private void Seal(bool isLast)
    {
        var nonce = RandomNumberGenerator.GetBytes(NonceSize);
        var (hidden, tag, length) = (new byte[_held], new byte[TagSize], new byte[4]);
        _cipher.Encrypt(nonce, _piece.AsSpan(0, _held), hidden, tag, Place(_name, _number++, isLast));
        BinaryPrimitives.WriteInt32LittleEndian(length, isLast ? -_held - 1 : _held);
        _file.Write(length);
        _file.Write(nonce);
        _file.Write(tag);
        _file.Write(hidden);
        _held = 0;
    }
}

/// <summary>Reads such a file from the beginning to the end. Throws InvalidDataException when it was damaged or changed.</summary>
public sealed class SealedReader : Stream
{
    private readonly FileStream _file;
    private readonly AesGcm _cipher;
    private readonly string _name;
    private byte[] _piece = [];
    private int _at;
    private int _number;
    private bool _isOver;
    private long _position;

    public SealedReader(string path, byte[] key, string name, long length)
    {
        _file = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.Read);
        _cipher = new AesGcm(key, SealedWriter.TagSize);
        _name = name;
        Length = length;
    }

    public override bool CanRead => true;

    public override bool CanSeek => false;

    public override bool CanWrite => false;

    public override long Length { get; }

    public override long Position { get => _position; set => throw new NotSupportedException(); }

    public override int Read(byte[] buffer, int offset, int count) => Read(buffer.AsSpan(offset, count));

    public override int Read(Span<byte> buffer)
    {
        while (_at == _piece.Length)
        {
            if (_isOver)
            {
                return 0;
            }

            Unseal();
        }

        var taken = Math.Min(buffer.Length, _piece.Length - _at);
        _piece.AsSpan(_at, taken).CopyTo(buffer);
        _at += taken;
        _position += taken;
        return taken;
    }

    public override void Flush()
    {
    }

    public override long Seek(long offset, SeekOrigin origin) => throw new NotSupportedException();

    public override void SetLength(long value) => throw new NotSupportedException();

    public override void Write(byte[] buffer, int offset, int count) => throw new NotSupportedException();

    protected override void Dispose(bool disposing)
    {
        if (disposing)
        {
            _file.Dispose();
            _cipher.Dispose();
        }

        base.Dispose(disposing);
    }

    private void Unseal()
    {
        try
        {
            var head = new byte[4 + SealedWriter.NonceSize + SealedWriter.TagSize];
            _file.ReadExactly(head);
            var length = BinaryPrimitives.ReadInt32LittleEndian(head);
            var isLast = length < 0;
            length = isLast ? -length - 1 : length;
            if (length > SealedWriter.PieceSize)
            {
                throw new InvalidDataException("A piece of an impossible length.");
            }

            var hidden = new byte[length];
            _file.ReadExactly(hidden);
            var piece = new byte[length];
            _cipher.Decrypt(
                head.AsSpan(4, SealedWriter.NonceSize), hidden, head.AsSpan(4 + SealedWriter.NonceSize), piece, SealedWriter.Place(_name, _number++, isLast));
            (_piece, _at, _isOver) = (piece, 0, isLast);
        }
        catch (Exception problem) when (problem is CryptographicException or EndOfStreamException)
        {
            throw new InvalidDataException("The file was damaged or changed.", problem);
        }
    }
}
