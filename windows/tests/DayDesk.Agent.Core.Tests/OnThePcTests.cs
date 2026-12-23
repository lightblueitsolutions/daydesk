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
        var failure = new SignInFailure(type, name, status, sub, @"C:\Windows\System32\svchost.exe");
        Assert.Equal((counts, known), (failure.IsByPerson(@"C:\Windows\system32"), failure.KnownName));
    }

    /// <summary>A browser such as Chrome tries the Windows account with an empty password by itself, in the way of someone at the screen.</summary>
    [Theory]
    [InlineData(@"C:\Windows\System32\winlogon.exe", true)]
    [InlineData(@"c:\windows\system32\consent.exe", true)]
    [InlineData("-", true)]
    [InlineData("", true)]
    [InlineData(null, true)]
    [InlineData(@"C:\Program Files\Google\Chrome\Application\chrome.exe", false)]
    [InlineData(@"C:\Program Files\Mozilla Firefox\firefox.exe", false)]
    [InlineData(@"C:\Windows\System32more\other.exe", false)]
    [InlineData(@"D:\Windows\System32\winlogon.exe", false)]
    public void A_try_by_a_program_that_is_not_part_of_Windows_is_no_person_at_the_sign_in(string? program, bool counts) =>
        Assert.Equal(counts, new SignInFailure(2, "asha", 0xC000006D, 0xC000006A, program).IsByPerson(@"C:\Windows\system32"));
}
