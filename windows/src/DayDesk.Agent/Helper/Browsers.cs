using System.Runtime.InteropServices;

namespace DayDesk.Agent.Helper;

internal enum BrowserKind
{
    Chromium,
    Firefox,
}

/// <summary>What a browser's window shows. Address is null while someone is typing a new one, or when Windows doesn't tell.</summary>
internal sealed record Page(string? Address, bool IsPrivate);

/// <summary>
/// Reads the address and whether a window is private through Windows' own way for screen readers
/// (UI Automation). It looks for parts by the names that the browsers' makers gave them, which are the
/// same in every language, and never looks inside a page.
/// </summary>
internal sealed class Browsers
{
    private static readonly HashSet<string> Chromium =
        new(["chrome", "msedge", "brave", "vivaldi", "opera", "chromium"], StringComparer.OrdinalIgnoreCase);

    private static readonly HashSet<string> Firefox = new(["firefox", "librewolf", "waterfox"], StringComparer.OrdinalIgnoreCase);

    private readonly Lock _gate = new();
    private readonly Dictionary<nint, Known> _known = [];
    private bool _isAsking;

    public static BrowserKind? KindOf(string file) =>
        Chromium.Contains(file) ? BrowserKind.Chromium : Firefox.Contains(file) ? BrowserKind.Firefox : null;

    /// <summary>
    /// Answers at once with what was read last, and reads again meanwhile: a browser that hangs must not
    /// hold up the rest. Null until the window was read for the first time.
    /// </summary>
    public Page? Ask(nint window, BrowserKind kind, string? title)
    {
        lock (_gate)
        {
            if (!_known.TryGetValue(window, out var known))
            {
                if (_known.Count >= 50)
                {
                    _known.Clear();
                }

                _known[window] = known = new Known();
            }

            if (!_isAsking)
            {
                _isAsking = true;
                _ = Task.Run(() => Read(window, kind, title, known));
            }

            return known.Page;
        }
    }

    private void Read(nint window, BrowserKind kind, string? title, Known known)
    {
        Page? page = null;
        try
        {
            page = ReadNow(window, kind, title, known);
        }
        catch (Exception problem) when (problem is COMException or InvalidCastException or ArgumentException or TimeoutException)
        {
            // The window closed or was built anew. The next second looks again.
            known.Address = null;
        }

        lock (_gate)
        {
            known.Page = page ?? known.Page;
            _isAsking = false;
        }
    }

    private static Page? ReadNow(nint window, BrowserKind kind, string? title, Known known)
    {
        if (known.Address is null)
        {
            // A window without an address box, such as a pop-up, isn't searched each second.
            if (Environment.TickCount64 - known.SearchedAt < 5000 && known.SearchedAt != 0)
            {
                return known.Page;
            }

            known.SearchedAt = Environment.TickCount64;
            known.IsPrivate = Search(window, kind, title, known);
        }

        if (known.Address is null)
        {
            return new Page(null, known.IsPrivate);
        }

        // Half-typed words are nobody's business.
        if (known.Address.Get(Property.HasKeyboardFocus) is true)
        {
            return new Page(known.Title == title ? known.Page?.Address : null, known.IsPrivate);
        }

        known.Title = title;
        return new Page(known.Address.Get(Property.Value) as string is { Length: > 0 } address ? address : null, known.IsPrivate);
    }

    /// <summary>Walks through the browser's own buttons and bars. Answers whether the window is private.</summary>
    private static bool Search(nint window, BrowserKind kind, string? title, Known known)
    {
        const int mostParts = 1500;
        var windows = (IUIAutomation)new CUIAutomation();
        var everything = windows.CreateTrueCondition();
        var isPrivate = title?.Contains("[InPrivate]", StringComparison.Ordinal) == true;
        var toSee = new Queue<IUIAutomationElement>([windows.ElementFromHandle(window)]);
        for (var seen = 0; seen < mostParts && toSee.TryDequeue(out var part); seen++)
        {
            const int thePageItself = 50030;
            if (part.Get(Property.ControlType) is thePageItself)
            {
                continue;
            }

            var name = part.Get(Property.ClassName) as string ?? string.Empty;
            if (kind == BrowserKind.Chromium)
            {
                isPrivate |= name == "BrowserRootView" && SaysPrivate(part.Get(Property.Name) as string, title);
                known.Address ??= name == "OmniboxViewViews" ? part : null;
            }
            else
            {
                isPrivate |= name.StartsWith("private-browsing-indicator", StringComparison.Ordinal);
                known.Address ??= part.Get(Property.AutomationId) is "urlbar-input" ? part : null;
            }

            const int children = 2;
            var inside = part.FindAll(children, everything);
            for (var i = 0; i < inside.Length; i++)
            {
                toSee.Enqueue(inside.GetElement(i));
            }
        }

        return isPrivate;
    }

    /// <summary>For a private window the name for screen readers has a word in brackets that its title doesn't have.</summary>
    internal static bool SaysPrivate(string? name, string? title) =>
        name is not null && name.EndsWith(')') && title?.EndsWith(')') != true && name.LastIndexOf(" (", StringComparison.Ordinal) > 0;

    private sealed class Known
    {
        public Page? Page { get; set; }

        public IUIAutomationElement? Address { get; set; }

        public long SearchedAt { get; set; }

        public bool IsPrivate { get; set; }

        public string? Title { get; set; }
    }
}

internal enum Property
{
    ControlType = 30003,
    Name = 30005,
    HasKeyboardFocus = 30008,
    AutomationId = 30011,
    ClassName = 30012,
    Value = 30045,
}

internal static class AutomationParts
{
    public static object? Get(this IUIAutomationElement element, Property property) => element.GetCurrentPropertyValue((int)property);
}

// Windows' UI Automation. Only the parts up to the last one used are written out, in Windows' own order.
[ComImport, Guid("ff48dba4-60ef-4201-aa87-54103eef594e")]
internal class CUIAutomation;

[ComImport, Guid("30cbe57d-d9d0-452a-ab13-7ac5ac4825ee"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
internal interface IUIAutomation
{
    void CompareElements();

    void CompareRuntimeIds();

    void GetRootElement();

    IUIAutomationElement ElementFromHandle(nint window);

    void ElementFromPoint();

    void GetFocusedElement();

    void GetRootElementBuildCache();

    void ElementFromHandleBuildCache();

    void ElementFromPointBuildCache();

    void GetFocusedElementBuildCache();

    void CreateTreeWalker();

    void ControlViewWalker();

    void ContentViewWalker();

    void RawViewWalker();

    void RawViewCondition();

    void ControlViewCondition();

    void ContentViewCondition();

    void CreateCacheRequest();

    IUIAutomationCondition CreateTrueCondition();
}

[ComImport, Guid("352ffba8-0973-437c-a61f-f64cafd81df9"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
internal interface IUIAutomationCondition;

[ComImport, Guid("d22108aa-8ac5-49a5-837b-37bbb3d7591e"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
internal interface IUIAutomationElement
{
    void SetFocus();

    void GetRuntimeId();

    void FindFirst();

    IUIAutomationElementArray FindAll(int scope, IUIAutomationCondition condition);

    void FindFirstBuildCache();

    void FindAllBuildCache();

    void BuildUpdatedCache();

    [return: MarshalAs(UnmanagedType.Struct)]
    object? GetCurrentPropertyValue(int property);
}

[ComImport, Guid("14314595-b4bc-4055-95f2-58f2e42c9855"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
internal interface IUIAutomationElementArray
{
    int Length { get; }

    IUIAutomationElement GetElement(int index);
}
