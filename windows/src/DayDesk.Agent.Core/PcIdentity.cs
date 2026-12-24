using System.Security.Cryptography;
using System.Text;

namespace DayDesk.Agent.Core;

/// <summary>
/// By which the site knows a PC again when DayDesk or Windows was installed anew. Each part is a code made from a
/// number that the maker gave to this one PC. The numbers themselves never leave it, and nothing of this is kept here.
/// </summary>
public sealed record PcIdentity(string? System = null, string? Board = null, string? Serial = null)
{
    private const int Shortest = 5;

    /// <summary>What makers leave in the place of a number.</summary>
    private static readonly string[] Fillers =
    [
        "TO BE FILLED", "O.E.M", "OEM", "DEFAULT STRING", "SYSTEM SERIAL", "SERIAL NUMBER", "BASE BOARD", "BASEBOARD", "NOT SPECIFIED", "NOT APPLICABLE",
        "NOT AVAILABLE", "UNKNOWN", "INVALID", "123456789", "0123456789", "03000200-0400-0500-0006-000700080009", "CHASSIS",
    ];

    /// <summary>Null when this PC has no number of its own.</summary>
    public static PcIdentity? Of(string? system, string? boardMaker, string? board, string? maker, string? serial)
    {
        var all = new PcIdentity(
            Code("system", null, Guid.TryParse(system, out _) ? system : null), Code("board", boardMaker ?? string.Empty, board), Code("serial", maker ?? string.Empty, serial));
        return all is { System: null, Board: null, Serial: null } ? null : all;
    }

    private static string? Code(string kind, string? maker, string? number)
    {
        var value = Plain(number);
        var letters = value.Where(char.IsLetterOrDigit).Distinct().Count();
        return value.Length < Shortest || letters < 2 || Array.Exists(Fillers, value.Contains) ? null
            : Convert.ToHexStringLower(SHA256.HashData(Encoding.UTF8.GetBytes(string.Join('|', new[] { "daydesk-pc", kind, maker is null ? null : Plain(maker), value }.OfType<string>()))));
    }

    private static string Plain(string? text) => (text ?? string.Empty).Trim().ToUpperInvariant();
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
