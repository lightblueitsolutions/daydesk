namespace DayDesk.Agent.Core;

/// <summary>What is kept of a window's title.</summary>
public static class WindowTitle
{
    private const string Between = " - ";
    private const string NoName = "Untitled";

    /// <summary>What Notepad is used for. A first line can end like "example.com", so not every ending is a file's.</summary>
    private static readonly HashSet<string> Files = new(StringComparer.OrdinalIgnoreCase)
    {
        ".txt", ".text", ".log", ".csv", ".tsv", ".md", ".ini", ".cfg", ".conf", ".json", ".xml", ".yml", ".yaml", ".htm", ".html", ".css", ".js", ".sql", ".bat", ".cmd", ".ps1", ".reg", ".srt",
    };

    /// <summary>
    /// Notepad of Windows 11 calls a note that isn't saved by its first words. What someone types is never kept, so such a
    /// note is "Untitled", as in Windows 10.
    /// </summary>
    /// <param name="program">The program's whole path.</param>
    public static string? Of(string program, string? title)
    {
        var isThatNotepad = program.Contains(@"\WindowsApps\", StringComparison.OrdinalIgnoreCase) && program.EndsWith(@"\Notepad.exe", StringComparison.OrdinalIgnoreCase);
        if (!isThatNotepad || title is null || title.LastIndexOf(Between, StringComparison.Ordinal) is var end && end < 0)
        {
            return title;
        }

        var name = title[..end];
        return Files.Contains(Path.GetExtension(name.TrimEnd())) ? title : (name.StartsWith('*') ? "*" : string.Empty) + NoName + title[end..];
    }
}
