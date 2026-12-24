using System.Security.Cryptography;
using System.Text;
using Xunit;

namespace DayDesk.Agent.Core.Tests;

public sealed class PcIdentityTests
{
    private const string Uuid = "4c4c4544-0042-3510-8053-b4c04f4d3533";

    [Fact]
    public void The_numbers_of_a_PC_become_codes_that_stay_the_same()
    {
        var one = PcIdentity.Of($" {Uuid} ", "Dell Inc.", "/7XK2P13/CN129635AB01C4/", "Dell Inc.", "7xk2p13");
        Assert.Equal(new PcIdentity(Code($"daydesk-pc|system|{Uuid.ToUpperInvariant()}"), Code("daydesk-pc|board|DELL INC.|/7XK2P13/CN129635AB01C4/"), Code("daydesk-pc|serial|DELL INC.|7XK2P13")), one);
        Assert.Equal(one, PcIdentity.Of(Uuid.ToUpperInvariant(), "DELL INC. ", "/7xk2p13/CN129635AB01C4/", "Dell Inc.", "7XK2P13"));
    }

    [Theory]
    [InlineData("00000000-0000-0000-0000-000000000000")]
    [InlineData("FFFFFFFF-FFFF-FFFF-FFFF-FFFFFFFFFFFF")]
    [InlineData("03000200-0400-0500-0006-000700080009")]
    [InlineData("not a number")]
    [InlineData(null)]
    public void A_number_that_many_PCs_have_is_left_out(string? uuid)
    {
        Assert.Null(PcIdentity.Of(uuid, "ASUS", "To be filled by O.E.M.", "ASUS", "System Serial Number"));
        Assert.Null(PcIdentity.Of(uuid, "ASUS", "Default string", "ASUS", "123456789"));
        Assert.Null(PcIdentity.Of(uuid, null, "None", null, "Not Specified"));
        Assert.Null(PcIdentity.Of(uuid, null, " ", null, "0000000000"));
        Assert.Null(PcIdentity.Of(uuid, "ASUS", null, "ASUS", "X1"));
        Assert.Equal((null, null, 64), PcIdentity.Of(uuid, "ASUS", "xxxxxxx", "ASUS", "M7N0CV05") is { } found ? (found.System, found.Board, found.Serial!.Length) : default);
    }

    [Theory]
    [InlineData(3, "Dell Inc.", "OptiPlex 3050", "desktop")]
    [InlineData(10, "LENOVO", "20KH", "laptop")]
    [InlineData(31, "HP", "x360", "laptop")]
    [InlineData(13, "HP", "ProOne", "all_in_one")]
    [InlineData(35, "Dell Inc.", "OptiPlex 3080 Micro", "mini")]
    [InlineData(30, "Samsung", "Tab", "tablet")]
    [InlineData(23, "HPE", "ProLiant", "server")]
    [InlineData(3, "Microsoft Corporation", "Virtual Machine", "virtual")]
    [InlineData(1, "innotek GmbH", "VirtualBox", "virtual")]
    [InlineData(1, "ASUS", "PRIME", null)]
    [InlineData(2, "ASUS", "PRIME", null)]
    public void The_kind_of_PC_is_named_as_people_do(int number, string maker, string model, string? form) => Assert.Equal(form, PcForm.Of([number], maker, model));

    [Fact]
    public void Nothing_of_it_leaves_an_employees_own_PC() =>
        Assert.Equal(new HardwareFacts("Windows 10 Pro"), new HardwareFacts("Windows 10 Pro", Form: "laptop", Identity: new PcIdentity("a")).WindowsOnly());

    private static string Code(string text) => Convert.ToHexStringLower(SHA256.HashData(Encoding.UTF8.GetBytes(text)));
}
