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

    [Fact]
    public void The_network_card_inside_the_PC_is_a_way_too_and_a_wired_one_comes_first()
    {
        NetworkCard wired = new("001A2B3C4D5E", @"PCI\VEN_10EC", NetworkCard.Wired, IsReal: true);
        NetworkCard wireless = new("00-0a-2b-3c-4d-5e", @"PCI\VEN_8086", NetworkCard.Wireless, IsReal: true);
        Assert.Equal(new PcIdentity(Network: Code("daydesk-pc|network|001A2B3C4D5E")), With(wireless, wired));
        Assert.Equal(new PcIdentity(Network: Code("daydesk-pc|network|000A2B3C4D5E")), With(wireless));

        // Of two of a kind always the same one, whatever Windows lists first.
        var second = wired with { Address = "001A2B3C4D5F" };
        Assert.Equal(With(wired, second), With(second, wired));
    }

    [Theory]
    [InlineData("001A2B3C4D5E", @"USB\VID_0BDA", NetworkCard.Wired, true)]
    [InlineData("001A2B3C4D5E", @"ROOT\VPN", NetworkCard.Wired, true)]
    [InlineData("001A2B3C4D5E", @"PCI\VEN_10EC", NetworkCard.Wired, false)]
    [InlineData("001A2B3C4D5E", @"PCI\VEN_10EC", 53, true)]
    [InlineData("001A2B3C4D5E", null, NetworkCard.Wired, true)]
    [InlineData("021A2B3C4D5E", @"PCI\VEN_10EC", NetworkCard.Wired, true)]
    [InlineData("DA1A2B3C4D5E", @"PCI\VEN_10EC", NetworkCard.Wireless, true)]
    [InlineData("000000000000", @"PCI\VEN_10EC", NetworkCard.Wired, true)]
    [InlineData("FFFFFFFFFFFF", @"PCI\VEN_10EC", NetworkCard.Wired, true)]
    [InlineData("001A2B", @"PCI\VEN_10EC", NetworkCard.Wired, true)]
    [InlineData(null, @"PCI\VEN_10EC", NetworkCard.Wired, true)]
    public void A_card_that_is_plugged_in_made_by_a_program_or_changed_doesnt_count(string? address, string? device, int kind, bool isReal) =>
        Assert.Null(With(new NetworkCard(address, device, kind, isReal)));

    [Fact]
    public void The_PCs_own_number_can_be_read_by_people()
    {
        Assert.Equal(Uuid.ToUpperInvariant(), PcIdentity.Readable($" {Uuid} "));
        Assert.All(["00000000-0000-0000-0000-000000000000", "ffffffff-ffff-ffff-ffff-ffffffffffff", "03000200-0400-0500-0006-000700080009", "none", null], n => Assert.Null(PcIdentity.Readable(n)));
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
        Assert.Equal(new HardwareFacts("Windows 10 Pro"), new HardwareFacts("Windows 10 Pro", Form: "laptop", Identity: new PcIdentity("a"), Uuid: "b").WindowsOnly());

    private static PcIdentity? With(params NetworkCard[] cards) => PcIdentity.Of(null, null, null, null, null, cards);

    private static string Code(string text) => Convert.ToHexStringLower(SHA256.HashData(Encoding.UTF8.GetBytes(text)));
}
