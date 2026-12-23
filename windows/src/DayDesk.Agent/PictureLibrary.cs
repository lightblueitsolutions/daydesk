using System.Reflection;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using SkiaSharp;

namespace DayDesk.Agent;

/// <summary>
/// The Windows file that makes WebP pictures. It is laid beside the program, where only an administrator can
/// change it, and loaded from there alone: never from a folder in which someone could put another one.
/// </summary>
internal static class PictureLibrary
{
    private const string FileName = "libSkiaSharp.dll";

    private static readonly Lock Gate = new();
    private static nint _loaded;

    public static string PathIn(string folder) => Path.Combine(folder, FileName);

    public static Stream Inside() => Assembly.GetExecutingAssembly().GetManifestResourceStream(FileName)!;

    /// <summary>At the install.</summary>
    public static void LayBeside(string folder)
    {
        var path = PathIn(folder);
        using var inside = Inside();
        if (File.Exists(path))
        {
            using var there = File.OpenRead(path);
            if (SHA256.HashData(there).AsSpan().SequenceEqual(SHA256.HashData(inside)))
            {
                return;
            }

            inside.Position = 0;
        }

        var fresh = Path.Combine(folder, $"{FileName}.{Guid.NewGuid():N}{Installer.AsideEnding}");
        using (var file = File.Create(fresh))
        {
            inside.CopyTo(file);
        }

        Installer.ReplaceProgram(fresh, path);
        File.Delete(fresh);
    }

    /// <summary>Call it before the first picture.</summary>
    public static void LoadFrom(string folder)
    {
        lock (Gate)
        {
            if (_loaded == 0)
            {
                _loaded = NativeLibrary.Load(PathIn(folder));
                NativeLibrary.SetDllImportResolver(typeof(SKBitmap).Assembly, (name, _, _) => name.Contains("SkiaSharp", StringComparison.Ordinal) ? _loaded : 0);
            }
        }
    }
}
