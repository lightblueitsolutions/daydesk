using DayDesk.Agent.Core;
using Xunit;

namespace DayDesk.Agent.Core.Tests;

public sealed class WindowTitleTests
{
    private const string New = @"C:\Program Files\WindowsApps\Microsoft.WindowsNotepad_11.2_x64__8wekyb3d8bbwe\Notepad\Notepad.exe";

    [Theory]
    [InlineData("*dear buyer, the price is - Notepad", "*Untitled - Notepad")]
    [InlineData("a first line - with a line in it - Notepad", "Untitled - Notepad")]
    [InlineData("*see www.example.com - Notepad", "*Untitled - Notepad")]
    [InlineData("*Untitled - Notepad", "*Untitled - Notepad")]
    [InlineData("Orders 2026.txt - Notepad", "Orders 2026.txt - Notepad")]
    [InlineData("*rates.CSV - Notepad", "*rates.CSV - Notepad")]
    [InlineData("Notepad", "Notepad")]
    [InlineData("", "")]
    [InlineData(null, null)]
    public void The_first_words_of_a_note_are_not_kept(string? title, string? kept) => Assert.Equal(kept, WindowTitle.Of(New, title));

    [Theory]
    [InlineData(@"C:\Windows\System32\notepad.exe")]
    [InlineData(@"C:\Program Files\WindowsApps\Someone.Writer_1.0_x64__abc\Writer.exe")]
    public void Other_programs_keep_their_titles(string program) => Assert.Equal("*Letter to a buyer - Notepad", WindowTitle.Of(program, "*Letter to a buyer - Notepad"));
}
