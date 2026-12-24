using System.Globalization;
using System.Runtime.InteropServices;
using System.Text;
using DayDesk.Agent.Core;
using Microsoft.Win32.SafeHandles;

namespace DayDesk.Agent.Watching;

/// <summary>
/// Which storage is plugged into this PC by USB: sticks, disks and cards in a reader. It asks each disk only what it
/// is, and never what is on it.
/// </summary>
/// <param name="bus">Windows' number for USB. The tests take another, whose disks they can plug in.</param>
internal sealed unsafe partial class UsbStorage(int bus = UsbStorage.Usb)
{
    private const int MostDisks = 64;
    internal const int Usb = 7;

    /// <summary>A size is asked once: asking could wake a disk that rests.</summary>
    private readonly Dictionary<string, string> _names = [];

    /// <summary>By a key that stays the same while the thing is plugged in, also over a restart of the PC.</summary>
    public IReadOnlyDictionary<string, string> Now()
    {
        var found = new Dictionary<string, string>();
        for (var number = 0; number < MostDisks; number++)
        {
            using var disk = Open(number);
            if (disk.IsInvalid || WhatIs(disk) is not { } what || what.Bus != bus || (what.CanBeEmpty && !HasSomethingIn(disk)))
            {
                continue;
            }

            var key = what.Key;
            for (var again = 2; found.ContainsKey(key); again++)
            {
                key = $"{what.Key}#{again}";
            }

            if (!_names.TryGetValue(key, out var name))
            {
                name = NameOf(what.Maker, what.Model, SizeOf(disk));
                _names[key] = name;
            }

            found[key] = name;
        }

        foreach (var gone in _names.Keys.Where(k => !found.ContainsKey(k)).ToList())
        {
            _names.Remove(gone);
        }

        return found;
    }

    /// <summary>Such as "SanDisk Ultra 64 GB".</summary>
    internal static string NameOf(string? maker, string? model, long? bytes)
    {
        var name = Words.Clean(string.Join(' ', new[] { maker, model }.Where(p => !string.IsNullOrWhiteSpace(p)).Select(p => p!.Trim())), 100);
        return $"{name ?? "USB storage"}{(bytes is > 0 and var size ? " " + SizeText(size) : string.Empty)}";
    }

    /// <summary>As it is printed on the thing: a stick of 64 GB has a little less.</summary>
    private static string SizeText(long bytes)
    {
        var gb = bytes / 1e9;
        if (gb < 1)
        {
            return $"{Math.Max(1, Math.Round(bytes / 1e6)).ToString(CultureInfo.InvariantCulture)} MB";
        }

        double[] usual = [1, 2, 4, 8, 16, 32, 64, 128, 256, 512];
        var printed = usual.FirstOrDefault(u => gb <= u * 1.01 && gb >= u * 0.9);
        return printed > 0 ? $"{printed.ToString(CultureInfo.InvariantCulture)} GB"
            : gb < 950 ? $"{Math.Round(gb).ToString(CultureInfo.InvariantCulture)} GB"
            : $"{Math.Round(gb / 1000, 1).ToString(CultureInfo.InvariantCulture)} TB";
    }

    /// <summary>Every disk that Windows knows, for the tests: a PC without USB storage can't show that asking works.</summary>
    internal static List<(bool IsUsb, long? Bytes)> Disks()
    {
        var found = new List<(bool, long?)>();
        for (var number = 0; number < MostDisks; number++)
        {
            using var disk = Open(number);
            if (!disk.IsInvalid && WhatIs(disk) is { } what)
            {
                found.Add((what.Bus == Usb, SizeOf(disk)));
            }
        }

        return found;
    }

    private static SafeFileHandle Open(int number) => CreateFile($@"\\.\PhysicalDrive{number}", 0, FileShare.ReadWrite, 0, FileMode.Open, 0, 0);

    private static What? WhatIs(SafeFileHandle disk)
    {
        const uint askWhat = 0x2D1400;
        var question = stackalloc int[3];
        question[0] = question[1] = question[2] = 0;
        var answer = new byte[1024];
        fixed (byte* place = answer)
        {
            if (!DeviceIoControl(disk, askWhat, question, 12, place, answer.Length, out var length, 0) || length < 36)
            {
                return null;
            }
        }

        var (maker, model, serial) = (Text(answer, 12), Text(answer, 16), Text(answer, 24));
        return new What(BitConverter.ToInt32(answer, 28), answer[10] != 0, maker, model, $"{maker}|{model}|{serial}");
    }

    private static string? Text(byte[] answer, int at)
    {
        var from = BitConverter.ToInt32(answer, at);
        if (from <= 0 || from >= answer.Length)
        {
            return null;
        }

        var text = answer.AsSpan(from);
        var end = text.IndexOf((byte)0);
        return Encoding.ASCII.GetString(end < 0 ? text : text[..end]).Trim() is { Length: > 0 } found ? found : null;
    }

    /// <summary>A card reader without a card is no storage.</summary>
    private static bool HasSomethingIn(SafeFileHandle disk)
    {
        const uint isItReady = 0x2D0800;
        return DeviceIoControl(disk, isItReady, null, 0, null, 0, out _, 0);
    }

    private static long? SizeOf(SafeFileHandle disk)
    {
        const uint askShape = 0x700A0;
        const int sizeAt = 24;
        var answer = stackalloc byte[256];
        return DeviceIoControl(disk, askShape, null, 0, answer, 256, out var length, 0) && length >= sizeAt + 8 ? *(long*)(answer + sizeAt) : null;
    }

    private sealed record What(int Bus, bool CanBeEmpty, string? Maker, string? Model, string Key);

    [LibraryImport("kernel32.dll", EntryPoint = "CreateFileW", StringMarshalling = StringMarshalling.Utf16, SetLastError = true)]
    private static partial SafeFileHandle CreateFile(string name, uint access, FileShare share, nint security, FileMode mode, uint flags, nint template);

    [LibraryImport("kernel32.dll", SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static partial bool DeviceIoControl(SafeFileHandle device, uint what, void* question, int questionSize, void* answer, int answerSize, out int length, nint later);
}
