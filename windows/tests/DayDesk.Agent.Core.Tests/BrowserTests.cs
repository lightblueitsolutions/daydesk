using DayDesk.Agent.Core;
using Xunit;

namespace DayDesk.Agent.Tests;

/// <summary>M3: which browser windows are private, and what in an address box is an address.</summary>
public sealed class BrowserTests
{
    [Theory]
    [InlineData("chrome", "Chrome_WidgetWin_1", false, BrowserKind.Chromium)]
    [InlineData("MSEDGE", "Chrome_WidgetWin_1", false, BrowserKind.Chromium)]
    [InlineData("ulaa", "Chrome_WidgetWin_1", false, BrowserKind.Chromium)]
    [InlineData("zen", "MozillaWindowClass", false, BrowserKind.Firefox)]
    [InlineData("zen", "MozillaWindowClass", true, BrowserKind.Firefox)]
    [InlineData("thunderbird", "MozillaWindowClass", false, null)]
    [InlineData("notepad", "Notepad", false, null)]

    // Many apps are built from Chromium. It is a browser when Windows has it in its list of them, also one that nobody here heard of.
    [InlineData("Teams", "Chrome_WidgetWin_1", false, null)]
    [InlineData("newcomer", "Chrome_WidgetWin_1", true, BrowserKind.Chromium)]

    // In that list too, but built in another way.
    [InlineData("iexplore", "IEFrame", true, null)]
    public void Browsers_are_known_from_other_programs(string file, string windowClass, bool isListed, BrowserKind? kind) =>
        Assert.Equal(kind, BrowserFamily.KindOf(file, windowClass, _ => isListed));

    [Theory]
    [InlineData("", false, "Mozilla Firefox", true)]
    [InlineData("", false, "Shoe shop - Google Chrome", true)]

    // Chrome and Firefox leave the keyboard in the box when a blank page opens.
    [InlineData("about:blank", true, "about:blank - Google Chrome", true)]
    [InlineData("about:blank", true, "about:blank - Profile 1 - Microsoft Edge", true)]
    [InlineData("", true, "Mozilla Firefox", true)]

    // Someone types, and the page is still there.
    [InlineData("", true, "Shoe shop - Google Chrome", false)]
    [InlineData("", true, "Shoe shop — Mozilla Firefox", false)]
    [InlineData("about:blank", true, "Shoe shop - Google Chrome", false)]
    [InlineData("shoes", true, "Mozilla Firefox", false)]
    [InlineData(null, false, "Mozilla Firefox", false)]
    public void A_blank_page_is_known_by_its_box_and_its_title(string? text, bool hasFocus, string title, bool isBlank) =>
        Assert.Equal(isBlank, AddressBox.IsBlank(null, text, hasFocus, title));

    [Fact]
    public void A_page_whose_address_is_known_is_not_blank_whatever_it_calls_itself() =>
        Assert.False(AddressBox.IsBlank("shop.example", "about:blank", hasFocus: true, "about:blank - Google Chrome"));

    private const string Bill = "Bill 7 - Google Chrome";

    // The endings are the ones that Chrome itself has for each language.
    [Theory]
    [InlineData("Bill 7 - Google Chrome (Incognito)", Bill, true)]
    [InlineData("Bill 7 - Google Chrome (गुप्त)", Bill, true)]
    [InlineData("Bill 7 - Google Chrome(ছদ্মবেশী)", Bill, true)]
    [InlineData("Bill 7 - Google Chrome（シークレット モード）", Bill, true)]
    [InlineData("Bill 7 - Google Chrome（无痕）", Bill, true)]
    [InlineData("„Bill 7 – „Google Chrome““ (Inkognito)", "Bill 7 – „Google Chrome“", true)]
    [InlineData("Bill 7 – Google Chrome (инкогнито)", "Bill 7 – Google Chrome", true)]
    [InlineData("Bill 7 - Google Chrome (Guest)", Bill, true)]
    [InlineData("Bill 7 - Audio playing - Google Chrome (Incognito)", Bill, true)]
    [InlineData("Bill (copy) - Google Chrome (Incognito)", "Bill (copy) - Google Chrome", true)]
    [InlineData("Bill 7 - [InPrivate] - Microsoft Edge", "Bill 7 - [InPrivate] - Microsoft\u200B Edge", true)]
    [InlineData("Bill 7 - Google Chrome", Bill, false)]
    [InlineData("Bill (copy) - Google Chrome", "Bill (copy) - Google Chrome", false)]
    [InlineData("Bill 7 - Google Chrome - Asha", Bill, false)]
    [InlineData("Bill 7 - Google Chrome - Asha Rao (Work)", Bill, false)]
    [InlineData("Bill 7: Google Chrome: Asha", "Bill 7: Google Chrome", false)]
    [InlineData("Bill 7 – Google Chrome (Asha)", "Bill 7 – Google Chrome", null)]
    [InlineData("Another page - Opera", Bill, null)]
    [InlineData("", Bill, null)]
    [InlineData(null, Bill, null)]
    [InlineData("Bill 7 - Google Chrome (Incognito)", null, null)]
    public void A_private_window_is_known_in_every_language_and_a_profile_isnt_taken_for_one(string? name, string? title, bool? isPrivate) =>
        Assert.Equal(isPrivate, PrivateWindow.Says(name, title));

    [Fact]
    public void The_address_of_the_open_page_is_read()
    {
        var box = new AddressBox();
        Assert.Equal("a.example/1", box.Read("a.example/1", hasFocus: false, "One"));
        Assert.Equal("a.example/2", box.Read("a.example/2", hasFocus: false, "Two"));
        Assert.Null(box.Read("", hasFocus: false, "New tab"));
    }

    [Fact]
    public void Half_typed_words_are_never_read_also_not_after_a_click_elsewhere()
    {
        var box = new AddressBox();
        box.Read("a.example/1", hasFocus: false, "One");
        Assert.Equal("a.example/1", box.Read("secret.ex", hasFocus: true, "One"));
        Assert.Equal("a.example/1", box.Read("secret.example", hasFocus: true, "One"));

        // Left behind, for as long as it stands there, also when another tab was looked at in between.
        Assert.Equal("a.example/1", box.Read("secret.example/x", hasFocus: false, "One"));
        Assert.Equal("a.example/1", box.Read("secret.example/x", hasFocus: false, "One"));
        Assert.Equal("b.example", box.Read("b.example", hasFocus: false, "Two"));
        Assert.Null(box.Read("secret.example/x", hasFocus: false, "One"));
    }

    [Fact]
    public void An_address_that_was_typed_counts_once_its_page_is_open()
    {
        var box = new AddressBox();
        box.Read("a.example/1", hasFocus: false, "One");
        box.Read("b.example", hasFocus: true, "One");
        Assert.Equal("a.example/1", box.Read("b.example", hasFocus: false, "One"));
        Assert.Equal("b.example", box.Read("b.example", hasFocus: false, "Two"));
    }

    [Fact]
    public void Typing_that_was_taken_back_changes_nothing()
    {
        var box = new AddressBox();
        box.Read("a.example/1", hasFocus: false, "One");
        box.Read("x", hasFocus: true, "One");
        Assert.Equal("a.example/1", box.Read("a.example/1", hasFocus: false, "One"));
        Assert.Equal("a.example/1", box.Read("a.example/1", hasFocus: false, "One"));
    }
}
