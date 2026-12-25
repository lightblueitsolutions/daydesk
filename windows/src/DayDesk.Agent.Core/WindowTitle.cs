namespace DayDesk.Agent.Core;

/// <summary>What is kept of a window's title.</summary>
public static class WindowTitle
{
    private const string Notepad = "Notepad";
    private const string NoName = "Untitled - " + Notepad;

    /// <summary>What Notepad is used for. A first line can end like "example.com", so not every ending is a file's.</summary>
    private static readonly HashSet<string> Files = new(StringComparer.OrdinalIgnoreCase)
    {
        ".txt", ".text", ".log", ".csv", ".tsv", ".md", ".ini", ".cfg", ".conf", ".json", ".xml", ".yml", ".yaml", ".htm", ".html", ".css", ".js", ".sql", ".bat", ".cmd", ".ps1", ".reg", ".srt",
    };

    /// <summary>What stands between a file and the app's name. Not every language uses the same line.</summary>
    private static readonly string[] Between = [" - ", " – ", " — "];
    private static readonly char[] InNoFile = ['\\', '/', ':', '*', '?', '"', '<', '>', '|'];

    /// <summary>
    /// Notepad of Windows 11 calls a note that isn't saved by its first words. What someone types is never kept, so of its
    /// titles only one that is a file's is, and any other is "Untitled", as in Windows 10.
    /// </summary>
    /// <param name="program">The program's whole path.</param>
    public static string? Of(string program, string? title)
    {
        var isThatNotepad = program.Contains(@"\WindowsApps\", StringComparison.OrdinalIgnoreCase) && program.EndsWith(@"\Notepad.exe", StringComparison.OrdinalIgnoreCase);
        if (!isThatNotepad || string.IsNullOrEmpty(title) || title == Notepad)
        {
            return title;
        }

        // A change that isn't saved yet.
        var mark = title.StartsWith('*') ? "*" : string.Empty;
        var end = Between.Max(line => title.LastIndexOf(line, StringComparison.Ordinal));
        var file = end < 0 ? string.Empty : title[mark.Length..Math.Max(end, mark.Length)].Trim();
        return mark + (Files.Contains(Path.GetExtension(file)) && file.IndexOfAny(InNoFile) < 0 ? $"{file} - {Notepad}" : NoName);
    }
}
