using System.Security.Cryptography;
using System.Text;

namespace DayDesk.Agent.Core;

/// <summary>A Windows account as the site knows it. Its security number (SID) never leaves the PC.</summary>
public sealed record WindowsAccount(string Name, string Fingerprint)
{
    private const int LongestName = 120;

    public static WindowsAccount Of(string name, string securityNumber) => new(
        name.Length > LongestName ? name[..LongestName] : name,
        Convert.ToHexStringLower(SHA256.HashData(Encoding.UTF8.GetBytes(securityNumber))));

    /// <summary>"HOME\asha" is that account only. "asha" alone is the account of that name, wherever it belongs.</summary>
    public bool IsCalled(string typed)
    {
        var known = typed.Contains('\\') ? Name : Name[(Name.LastIndexOf('\\') + 1)..];
        return string.Equals(known.Trim(), typed.Trim(), StringComparison.OrdinalIgnoreCase);
    }
}
