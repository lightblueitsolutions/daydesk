namespace DayDesk.Agent.Core;

public sealed record Disk(int Gb, string? Kind);

public sealed record Display(int? Inches, int Width, int Height);

/// <summary>What the PC is made of. On an employee's own PC only the Windows version leaves it.</summary>
public sealed record HardwareFacts(
    string Windows,
    string? Make = null,
    string? Model = null,
    string? Processor = null,
    int? MemoryMb = null,
    IReadOnlyList<Disk>? Disks = null,
    string? Graphics = null,
    IReadOnlyList<Display>? Displays = null,
    string? Form = null,
    PcIdentity? Identity = null,
    string? Uuid = null)
{
    public HardwareFacts WindowsOnly() => new(Windows);
}
