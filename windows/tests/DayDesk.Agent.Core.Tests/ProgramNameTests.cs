using DayDesk.Agent.Core;
using Xunit;

namespace DayDesk.Agent.Core.Tests;

public sealed class ProgramNameTests
{
    [Theory]
    [InlineData("Microsoft Excel", "Microsoft Office", "EXCEL.EXE", "Microsoft Excel")]
    [InlineData(" Notepad ", "Microsoft® Windows® Operating System", "notepad.exe", "Notepad")]

    // The apps of Windows 11 give their file's name as what they are.
    [InlineData("Notepad.exe", "Notepad", "Notepad.exe", "Notepad")]
    [InlineData("mspaint.exe", "Paint", "mspaint.exe", "Paint")]

    // The product can be Windows itself, or say no more than the file.
    [InlineData("tool.exe", "Microsoft® Windows® Operating System", "tool.exe", "tool")]
    [InlineData("tool.exe", "TOOL.EXE", "tool.exe", "tool")]
    [InlineData("tool.exe", " ", "tool.exe", "tool")]
    [InlineData("tool.exe", null, "tool.exe", "tool")]
    [InlineData(null, "Suite", "tool.exe", "tool")]
    [InlineData("", null, "tool.exe", "tool")]
    public void A_program_has_the_name_that_people_know(string? description, string? product, string file, string name) =>
        Assert.Equal(name, ProgramName.Of(description, product, file));
}
