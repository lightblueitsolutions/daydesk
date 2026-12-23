using Concentus;
using Concentus.Enums;

namespace DayDesk.Agent.Video;

/// <summary>Makes the sound of the speakers small enough to send (Opus), 20 milliseconds at a time.</summary>
public sealed class SoundWriter
{
    public const int SamplesASecond = 48_000;
    public const int Channels = 2;

    /// <summary>For each channel.</summary>
    public const int SamplesInPiece = SamplesASecond / 50;

    private const int BitsASecond = 64_000;
    private const int LongestPiece = 1_275;
    private readonly IOpusEncoder _encoder = OpusCodecFactory.CreateEncoder(SamplesASecond, Channels, OpusApplication.OPUS_APPLICATION_AUDIO);
    private readonly byte[] _room = new byte[LongestPiece];

    public SoundWriter() => _encoder.Bitrate = BitsASecond;

    /// <param name="samples">Left and right in turn.</param>
    public byte[] Write(ReadOnlySpan<short> samples) => _room[.._encoder.Encode(samples, SamplesInPiece, _room, _room.Length)];
}
