using System.Text;

namespace DayDesk.Agent.Core;

/// <summary>Words that came from Windows or from another program, as the site can store them.</summary>
public static class Words
{
    /// <summary>What the site keeps of the text on one picture.</summary>
    public const int LongestText = 20_000;

    /// <summary>One line without anything that can't be seen. Null when nothing is left.</summary>
    public static string? Clean(string? text, int longest)
    {
        if (text is null)
        {
            return null;
        }

        var clean = Cut(string.Concat(text.Where(IsShown)).Trim(), longest);
        return clean.Length > 0 ? clean : null;
    }

    /// <summary>The lines that were read on a picture, each of them once. An empty text says that there was nothing to read.</summary>
    public static string OfLines(IEnumerable<string> lines)
    {
        var text = new StringBuilder();
        foreach (var line in lines.Select(l => Clean(l, LongestText)).OfType<string>().Distinct())
        {
            if (text.Length + line.Length + 1 > LongestText)
            {
                break;
            }

            text.Append(text.Length > 0 ? "\n" : "").Append(line);
        }

        return text.ToString();
    }

    /// <summary>Whether these words were read, in any capitals. Where a line ends, or how wide a gap is, says nothing.</summary>
    public static bool AreIn(IEnumerable<string> lines, string words) =>
        OnOneLine(words) is { Length: > 0 } wanted && OnOneLine(string.Join(' ', lines)).Contains(wanted, StringComparison.OrdinalIgnoreCase);

    private static string OnOneLine(string text) => string.Join(' ', text.Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries));

    /// <summary>What was copied, with its lines. Null when there is nothing to read in it.</summary>
    public static string? OfCopy(string? text, int longest)
    {
        if (string.IsNullOrWhiteSpace(text))
        {
            return null;
        }

        // Someone can copy a whole book. Only its beginning is kept.
        var start = Cut(text, longest * 2).Replace("\r\n", "\n", StringComparison.Ordinal).Replace('\r', '\n');
        var clean = Cut(string.Concat(start.Where(c => IsShown(c) || c is '\n' or '\t')).Trim(), longest);
        return clean.Length > 0 ? clean : null;
    }

    /// <summary>Never through the middle of a character that takes two places.</summary>
    public static string Cut(string text, int longest) =>
        text.Length <= longest ? text : text[..(char.IsHighSurrogate(text[longest - 1]) ? longest - 1 : longest)];

    private static bool IsShown(char c) => !char.IsControl(c) && c is not ('\u200B' or '\uFEFF');
}
