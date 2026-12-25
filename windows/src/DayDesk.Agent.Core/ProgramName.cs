namespace DayDesk.Agent.Core;

/// <summary>What a program is called: "Microsoft Excel", not "EXCEL.EXE".</summary>
public static class ProgramName
{
    private const string Ending = ".exe";

    /// <param name="description">What the program says that it is.</param>
    /// <param name="inStore">What the Store and the Start menu call it, for an app from there.</param>
    /// <param name="product">What it says that it belongs to.</param>
    /// <param name="file">Its file, without the folder.</param>
    public static string Of(string? description, string? inStore, string? product, string file)
    {
        if (IsKnown(description))
        {
            return description!.Trim();
        }

        // Windows 11's own apps say only their file's name there, as Notepad and Paint do, or nothing, as Calculator does.
        if (IsKnown(inStore))
        {
            return inStore!.Trim();
        }

        return !string.IsNullOrWhiteSpace(description) && IsKnown(product) && !product!.Contains("Windows", StringComparison.OrdinalIgnoreCase)
            ? product.Trim() : Path.GetFileNameWithoutExtension(file);
    }

    /// <summary>Whether what a program says of itself is a name, and not its file or nothing.</summary>
    public static bool IsKnown(string? text) => !string.IsNullOrWhiteSpace(text) && !text.TrimEnd().EndsWith(Ending, StringComparison.OrdinalIgnoreCase);
}
