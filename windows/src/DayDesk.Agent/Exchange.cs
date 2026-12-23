using System.Runtime.InteropServices;

namespace DayDesk.Agent;

/// <summary>
/// Puts a new file in the place of one of the program's own, and keeps the one before until it is sure that the new one
/// works. As long as that one is kept, the next start of Windows puts it back. So neither a power cut nor a restart in the
/// middle can leave the PC without a program, or with one that doesn't work.
/// </summary>
/// <param name="place">Where the program has the file. On the same disk as the kept one.</param>
/// <param name="kept">Where the one before waits, in a folder that only administrators can open.</param>
internal sealed partial class Exchange(string place, string kept)
{
    private readonly string _fresh = Aside(place);

    /// <summary>The long part, while the program still runs.</summary>
    public void Prepare(Stream from)
    {
        Installer.WithRetries(() =>
        {
            from.Position = 0;
            using var copy = File.Create(_fresh);
            from.CopyTo(copy);
            copy.Flush(flushToDisk: true);
        });
        AtNextStart(kept, place);
    }

    public void Do()
    {
        Installer.WithRetries(() => File.Move(place, kept));
        try
        {
            Installer.WithRetries(() => File.Move(_fresh, place));
        }
        catch
        {
            File.Move(kept, place, overwrite: true);
            throw;
        }
    }

    /// <summary>The one before comes back. Does nothing when it never left.</summary>
    public void Undo()
    {
        if (File.Exists(kept))
        {
            if (File.Exists(place))
            {
                Installer.WithRetries(() => File.Move(place, Aside(place)));
            }

            Installer.WithRetries(() => File.Move(kept, place));
        }

        File.Delete(_fresh);
    }

    /// <summary>The new one stays. The one before must not wait under its name any longer, or Windows would put it back.</summary>
    public void Settle()
    {
        if (File.Exists(kept))
        {
            var done = Aside(kept);
            Installer.WithRetries(() => File.Move(kept, done));
            try
            {
                File.Delete(done);
            }
            catch (Exception problem) when (problem is IOException or UnauthorizedAccessException)
            {
                AtNextStart(done, null);
            }
        }
    }

    /// <summary>Moves a file when Windows starts again, before any program does, or deletes it. When it isn't there then, nothing happens.</summary>
    public static void AtNextStart(string from, string? to)
    {
        const int replace = 1;
        const int atNextStart = 4;
        MoveFileEx(from, to, to is null ? atNextStart : atNextStart | replace);
    }

    private static string Aside(string path) => $"{path}.{Guid.NewGuid():N}{Installer.AsideEnding}";

    [LibraryImport("kernel32.dll", EntryPoint = "MoveFileExW", StringMarshalling = StringMarshalling.Utf16, SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static partial bool MoveFileEx(string from, string? to, int flags);
}
