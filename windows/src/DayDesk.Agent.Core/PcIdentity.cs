using System.Security.Cryptography;
using System.Text;

namespace DayDesk.Agent.Core;

/// <summary>
/// By which the site knows a PC again when DayDesk or Windows was installed anew. Each part is a code made from a
/// number that the maker gave to this one PC. Of the numbers themselves only the UUID leaves it, see Readable. Nothing of this is kept here.
/// </summary>
public sealed record PcIdentity(string? System = null, string? Board = null, string? Serial = null, string? Network = null)
{
    private const int Shortest = 5;

    /// <summary>What makers leave in the place of a number.</summary>
    private static readonly string[] Fillers =
    [
        "TO BE FILLED", "O.E.M", "OEM", "DEFAULT STRING", "SYSTEM SERIAL", "SERIAL NUMBER", "BASE BOARD", "BASEBOARD", "NOT SPECIFIED", "NOT APPLICABLE",
        "NOT AVAILABLE", "UNKNOWN", "INVALID", "123456789", "0123456789", "03000200-0400-0500-0006-000700080009", "CHASSIS",
    ];

    /// <summary>Null when this PC has no number of its own.</summary>
    public static PcIdentity? Of(string? system, string? boardMaker, string? board, string? maker, string? serial, IEnumerable<NetworkCard>? cards = null)
    {
        var all = new PcIdentity(
            Code("system", null, Guid.TryParse(system, out _) ? system : null), Code("board", boardMaker ?? string.Empty, board), Code("serial", maker ?? string.Empty, serial),
            Code("network", null, BuiltIn(cards ?? [])));
        return all is { System: null, Board: null, Serial: null, Network: null } ? null : all;
    }

    /// <summary>The PC's own number as people read it, UUID. Null when its maker left it out.</summary>
    public static string? Readable(string? system) => Guid.TryParse(system, out var number) && IsOwn(Plain(system)) ? number.ToString("D").ToUpperInvariant() : null;

    /// <summary>
    /// The address that the maker gave to the network card inside the PC: a wired one first. Never one that is
    /// plugged in, made by a program, or changed by someone.
    /// </summary>
    private static string? BuiltIn(IEnumerable<NetworkCard> cards) =>
        cards.Where(c => c.IsReal && c.Device?.StartsWith(@"PCI\", StringComparison.OrdinalIgnoreCase) == true && c.Kind is NetworkCard.Wired or NetworkCard.Wireless)
            .Select(c => (c.Kind, Address: Address(c.Address))).Where(c => c.Address is not null)
            .OrderBy(c => c.Kind == NetworkCard.Wired ? 0 : 1).ThenBy(c => c.Address, StringComparer.Ordinal)
            .Select(c => c.Address).FirstOrDefault();

    private static string? Address(string? text)
    {
        const int length = 12;
        const int madeUpOrForMany = 0x3;
        var plain = string.Concat(Plain(text).Where(char.IsAsciiHexDigit));
        return plain.Length == length && (Convert.ToInt32(plain[..2], 16) & madeUpOrForMany) == 0 && plain.Distinct().Count() > 1 ? plain : null;
    }

    private static bool IsOwn(string value) =>
        value.Length >= Shortest && value.Where(char.IsLetterOrDigit).Distinct().Count() >= 2 && !Array.Exists(Fillers, value.Contains);

    private static string? Code(string kind, string? maker, string? number)
    {
        var value = Plain(number);
        return !IsOwn(value) ? null
            : Convert.ToHexStringLower(SHA256.HashData(Encoding.UTF8.GetBytes(string.Join('|', new[] { "daydesk-pc", kind, maker is null ? null : Plain(maker), value }.OfType<string>()))));
    }

    private static string Plain(string? text) => (text ?? string.Empty).Trim().ToUpperInvariant();
}

/// <summary>One of the PC's network cards as Windows lists it. Address is the maker's, not the one in use.</summary>
public sealed record NetworkCard(string? Address, string? Device, int Kind, bool IsReal)
{
    public const int Wired = 6;
    public const int Wireless = 71;
}

/// <summary>What people call the kind of a PC.</summary>
public static class PcForm
{
    private static readonly string[] MadeOfSoftware =
        ["VIRTUAL MACHINE", "VMWARE", "VIRTUALBOX", "KVM", "QEMU", "XEN", "HVM DOMU", "PARALLELS", "GOOGLE COMPUTE", "AMAZON EC2", "BOCHS"];

    /// <summary>By the kind of its case as makers number it. Null when Windows doesn't say.</summary>
    public static string? Of(IEnumerable<int> cases, string? maker, string? model)
    {
        var name = $"{maker} {model}".ToUpperInvariant();
        return Array.Exists(MadeOfSoftware, name.Contains) ? "virtual" : cases.Select(Of).FirstOrDefault(form => form is not null);
    }

    private static string? Of(int one) => one switch
    {
        3 or 4 or 5 or 6 or 7 or 15 or 16 or 24 => "desktop",
        8 or 9 or 10 or 14 or 31 or 32 => "laptop",
        13 => "all_in_one",
        17 or 23 or 28 => "server",
        30 => "tablet",
        35 or 36 => "mini",
        _ => null,
    };
}
