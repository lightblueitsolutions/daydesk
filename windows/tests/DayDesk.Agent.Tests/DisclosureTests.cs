using DayDesk.Agent.Core;
using Xunit;

namespace DayDesk.Agent.Tests;

/// <summary>M1 test 2 and DC-1: the program is always listed under its real name.</summary>
public sealed class DisclosureTests
{
    private static readonly IReadOnlyDictionary<string, object> Entry =
        InstalledProgramEntry.Build(version: "0.1.0", installFolder: @"C:\Program Files\DayDesk");

    [Fact]
    public void The_installed_programs_entry_uses_the_real_name()
    {
        Assert.Equal("DayDesk Device Manager", Entry["DisplayName"]);
        Assert.Equal("DayDesk", Entry["Publisher"]);
        Assert.Equal("0.1.0", Entry["DisplayVersion"]);
    }

    [Theory]
    [InlineData("SystemComponent")]
    [InlineData("ParentKeyName")]
    [InlineData("ReleaseType")]
    public void Nothing_that_hides_the_entry_from_the_list_is_ever_written(string hidingValue)
    {
        Assert.DoesNotContain(hidingValue, Entry.Keys);
    }

    [Fact]
    public void The_entry_can_be_uninstalled_from_the_list()
    {
        Assert.False(string.IsNullOrWhiteSpace((string)Entry["UninstallString"]));
        Assert.DoesNotContain("NoRemove", Entry.Keys);
    }

    [Fact]
    public void The_windows_service_uses_the_same_real_name_and_says_what_it_does()
    {
        Assert.Equal("DayDesk Device Manager", ServiceIdentity.DisplayName);
        Assert.Contains("monitor", ServiceIdentity.Description, StringComparison.OrdinalIgnoreCase);
    }
}
