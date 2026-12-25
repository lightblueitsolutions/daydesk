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

    /// <summary>Whether it is the Notepad that comes with Windows 11, from the Store.</summary>
    /// <param name="program">The program's whole path.</param>
    public static bool IsNewNotepad(string program) =>
        program.Contains(@"\WindowsApps\", StringComparison.OrdinalIgnoreCase) && program.EndsWith(@"\Notepad.exe", StringComparison.OrdinalIgnoreCase);

    /// <summary>
    /// What is kept of the name of something that was printed. Notepad gives its window's title to it. Which window was
    /// in front at that moment doesn't matter, so the name alone decides.
    /// </summary>
    /// <param name="notepad">What Windows 11's Notepad is called on this PC. Null when it was never in front.</param>
    public static string? OfPrinted(string? notepad, string? document) =>
        notepad is null || document is null || !Between.Any(line => document.EndsWith(line + notepad, StringComparison.Ordinal)) ? document : Kept(document);

    /// <summary>
    /// Notepad of Windows 11 calls a note that isn't saved by its first words. What someone types is never kept, so of its
    /// titles only one that is a file's is, and any other is "Untitled", as in Windows 10.
    /// </summary>
    /// <param name="program">The program's whole path.</param>
    public static string? Of(string program, string? title)
    {
        if (!IsNewNotepad(program) || string.IsNullOrEmpty(title) || title == Notepad)
        {
            return title;
        }

        return Kept(title);
    }

    private static string Kept(string title)
    {
        // A change that isn't saved yet.
        var mark = title.StartsWith('*') ? "*" : string.Empty;
        var end = Between.Max(line => title.LastIndexOf(line, StringComparison.Ordinal));
        var file = end < 0 ? string.Empty : title[mark.Length..Math.Max(end, mark.Length)].Trim();
        return mark + (Files.Contains(Path.GetExtension(file)) && file.IndexOfAny(InNoFile) < 0 ? $"{file} - {Notepad}" : NoName);
    }
}
