using DayDesk.Agent.Core;
using Xunit;

namespace DayDesk.Agent.Tests;

/// <summary>M14: the menu in the taskbar, and who failed to sign in to Windows.</summary>
public sealed class OnThePcTests
{
    [Theory]
    [InlineData("https://monitor.daydesk.in", "https://work.daydesk.in/work-my", "https://monitor.daydesk.in/me-day")]
    [InlineData("http://localhost:5080", "http://localhost:5080/work-my", "http://localhost:5080/me-day")]
    public void The_menu_opens_My_Work_and_My_Day(string server, string work, string day) =>
        Assert.Equal(new SiteLinks(work, day), SiteLinks.Of(server));

    [Theory]
    [InlineData(2, "asha", 0xC000006DU, 0xC000006AU, true, "asha")]
    [InlineData(7, "asha", 0xC000006DU, 0xC000006AU, true, "asha")]
    [InlineData(2, "MyPassword1", 0xC000006DU, 0xC0000064U, true, null)]
    [InlineData(2, "asha", 0xC0000234U, 0U, true, "asha")]
    [InlineData(2, "whatever", 0xC000006DU, 0U, true, null)]
    [InlineData(2, " ", 0xC000006DU, 0xC000006AU, true, null)]
    [InlineData(2, "-", 0xC000006DU, 0xC000006AU, true, null)]
    [InlineData(3, "asha", 0xC000006DU, 0xC000006AU, false, "asha")]
    [InlineData(5, "asha", 0xC000006DU, 0xC000006AU, false, "asha")]
    public void Only_a_person_at_this_PC_counts_and_only_a_known_name_is_told(int type, string name, uint status, uint sub, bool counts, string? known)
    {
        var failure = new SignInFailure(type, name, status, sub);
        Assert.Equal((counts, known), (failure.IsByPerson, failure.KnownName));
    }
}
