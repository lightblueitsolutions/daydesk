using DayDesk.Agent.Core;
using Xunit;

namespace DayDesk.Agent.Core.Tests;

public sealed class ProgramNameTests
{
    [Theory]
    [InlineData("Microsoft Excel", null, "Microsoft Office", "EXCEL.EXE", "Microsoft Excel")]
    [InlineData(" Notepad ", null, "Microsoft® Windows® Operating System", "notepad.exe", "Notepad")]

    // The apps of Windows 11 give their file's name as what they are.
    [InlineData("Notepad.exe", "Notepad", "Notepad", "Notepad.exe", "Notepad")]
    [InlineData("mspaint.exe", null, "Paint", "mspaint.exe", "Paint")]

    // Or nothing at all. The Store knows them.
    [InlineData(null, " Calculator ", "Calculator app", "CalculatorApp.exe", "Calculator")]
    [InlineData("A chat", "Chat", "Chat", "chat.exe", "A chat")]
    [InlineData("tool.exe", "tool.exe", "Tool", "tool.exe", "Tool")]

    // The product can be Windows itself, or say no more than the file.
    [InlineData("tool.exe", null, "Microsoft® Windows® Operating System", "tool.exe", "tool")]
    [InlineData("tool.exe", null, "TOOL.EXE", "tool.exe", "tool")]
    [InlineData("tool.exe", null, " ", "tool.exe", "tool")]
    [InlineData("tool.exe", null, null, "tool.exe", "tool")]
    [InlineData(null, null, "Suite", "tool.exe", "tool")]
    [InlineData("", null, null, "tool.exe", "tool")]
    public void A_program_has_the_name_that_people_know(string? description, string? inStore, string? product, string file, string name) =>
        Assert.Equal(name, ProgramName.Of(description, inStore, product, file));
}
