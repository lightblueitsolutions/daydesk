using System.Buffers.Binary;
using System.Text.Json;

namespace DayDesk.Agent.Core;

/// <summary>
/// Carries messages between the service and its helpers: a length, then JSON. The service never
/// trusts what comes in, because the helper runs as the person who is signed in.
/// </summary>
public sealed class Frames(Stream stream)
{
    private const int Longest = 1_000_000;
    private readonly SemaphoreSlim _writing = new(1, 1);

    public async Task WriteAsync<T>(T message, CancellationToken cancel)
    {
        var body = JsonSerializer.SerializeToUtf8Bytes(message, Wire.Json);
        var frame = new byte[4 + body.Length];
        BinaryPrimitives.WriteInt32LittleEndian(frame, body.Length);
        body.CopyTo(frame, 4);
        await _writing.WaitAsync(cancel).ConfigureAwait(false);
        try
        {
            await stream.WriteAsync(frame, cancel).ConfigureAwait(false);
            await stream.FlushAsync(cancel).ConfigureAwait(false);
        }
        finally
        {
            _writing.Release();
        }
    }

    /// <summary>The next message, or null when the other side has gone.</summary>
    public async Task<T?> ReadAsync<T>(CancellationToken cancel)
        where T : class
    {
        try
        {
            var head = new byte[4];
            await stream.ReadExactlyAsync(head, cancel).ConfigureAwait(false);
            var length = BinaryPrimitives.ReadInt32LittleEndian(head);
            if (length is < 2 or > Longest)
            {
                throw new InvalidDataException("A message of an impossible length.");
            }

            var body = new byte[length];
            await stream.ReadExactlyAsync(body, cancel).ConfigureAwait(false);
            return JsonSerializer.Deserialize<T>(body, Wire.Json) ?? throw new InvalidDataException("An empty message.");
        }
        catch (EndOfStreamException)
        {
            return null;
        }
        catch (JsonException problem)
        {
            throw new InvalidDataException("A message that can't be read.", problem);
        }
    }
}
