using System.Runtime.InteropServices;
using DayDesk.Agent.Core;

namespace DayDesk.Agent.Helper;

internal enum BrowserKind
{
    Chromium,
    Firefox,
}

/// <summary>
/// What a browser's window shows. Address is null while it isn't known. IsPrivate is null when the browser
/// doesn't say it for sure: then its title stays out.
/// </summary>
/// <param name="HasBox">Whether its address box was found.</param>
/// <param name="IsEmpty">It is a blank page.</param>
internal sealed record Page(string? Address, bool? IsPrivate, bool HasBox, bool IsEmpty = false);

/// <summary>
/// Reads the address and whether a window is private through Windows' own way for screen readers
/// (UI Automation). It looks for parts by the names that the browsers' makers gave them, which are the
/// same in every language, and never looks inside a page.
/// </summary>
internal sealed class Browsers
{
    private const int MostWindows = 50;
    private const int MostReadersAtOnce = 4;

    private static readonly TimeSpan IsLost = TimeSpan.FromSeconds(20);
    private static readonly TimeSpan IsFresh = TimeSpan.FromSeconds(2.5);

    /// <summary>
    /// A browser that has just begun builds its bars bit by bit, and Firefox tells of them only some seconds after it was
    /// asked for the first time. So the searches come quickly for a while.
    /// </summary>
    private static readonly TimeSpan IsNew = TimeSpan.FromSeconds(40);
    private static readonly TimeSpan SearchSoon = TimeSpan.FromSeconds(0.5);
    private static readonly TimeSpan SearchAgain = TimeSpan.FromSeconds(5);

    private static readonly HashSet<string> Chromium = new(
        [
            "chrome", "msedge", "brave", "vivaldi", "opera", "chromium", "arc", "comet", "dia", "thorium", "whale", "yandex",
            "browser", "iron", "epic", "slimjet", "centbrowser", "360chrome", "360se", "coccoc", "maxthon", "sidekick", "wavebox",
        ],
        StringComparer.OrdinalIgnoreCase);

    private readonly Lock _gate = new();
    private readonly Dictionary<nint, Known> _known = [];
    private int _readers;

    /// <param name="file">The program's file, without its ending.</param>
    /// <param name="windowClass">Every browser that is built from Firefox has the same one.</param>
    public static BrowserKind? KindOf(string file, string windowClass) =>
        Chromium.Contains(file) ? BrowserKind.Chromium
        : windowClass == "MozillaWindowClass" && !file.Equals("thunderbird", StringComparison.OrdinalIgnoreCase) ? BrowserKind.Firefox
        : null;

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
                if (_known.Count >= MostWindows)
                {
                    _known.Clear();
                }

                _known[window] = known = new Known();
            }

            if (known.AskedAt is { } asked && Since(asked) > IsLost)
            {
                // Windows never answered. What was known may be wrong by now.
                _known[window] = known = new Known();
            }

            if (known.AskedAt is null && _readers < MostReadersAtOnce)
            {
                _readers++;
                known.AskedAt = Environment.TickCount64;
                _ = Task.Run(() => Read(window, kind, known));
            }

            // The address of one page never stands beside the title of another for longer than a moment.
            return known.Page is { } page && known.PageTitle != title && Since(known.ReadAt) > IsFresh ? page with { Address = null, IsEmpty = false } : known.Page;
        }
    }

    private void Read(nint window, BrowserKind kind, Known known)
    {
        try
        {
            var title = Front.TitleOf(window);
            var page = ReadNow(window, kind, title, known);
            if (Front.TitleOf(window) == title)
            {
                lock (_gate)
                {
                    (known.Page, known.PageTitle, known.ReadAt) = (page, title, Environment.TickCount64);
                }
            }
        }
        catch (Exception)
        {
            // The window closed, was built anew, or belongs to an administrator. It is searched again.
            (known.Root, known.Address) = (null, null);
        }
        finally
        {
            lock (_gate)
            {
                known.AskedAt = null;
                _readers--;
            }
        }
    }

    private static Page ReadNow(nint window, BrowserKind kind, string title, Known known)
    {
        // A window without an address box, such as a pop-up, isn't searched each second.
        if ((known.Address is null || known.IsPrivate is null) && (known.SearchedAt is not { } last || Since(last) > (Since(known.FirstSearchAt) < IsNew ? SearchSoon : SearchAgain)))
        {
            known.SearchedAt = Environment.TickCount64;
            known.FirstSearchAt = known.FirstSearchAt == 0 ? known.SearchedAt.Value : known.FirstSearchAt;
            Search(window, kind, known);
        }

        // Asked each time. A name that says nothing for sure, because the title changes just now, changes nothing.
        known.IsPrivate = (known.Root is null ? null : PrivateWindow.Says(known.Root.Get(Property.Name) as string, title)) ?? known.IsPrivate;
        if (known.Address is not { } box)
        {
            return new Page(null, known.IsPrivate, HasBox: false);
        }

        var (text, hasFocus) = (box.Get(Property.Value) as string, box.Get(Property.HasKeyboardFocus) is true);
        var address = known.Box.Read(text, hasFocus, title);
        return new Page(address, known.IsPrivate, HasBox: true, IsEmpty: AddressBox.IsBlank(address, text, hasFocus, title));
    }

    /// <summary>
    /// Opens another page in the tab in front, as a person would: the address goes into the address box, and then
    /// Enter. Enter is pressed only when that box has the keyboard.
    /// </summary>
    public void Open(nint window, string address)
    {
        const int value = 10002;
        IUIAutomationElement? box;
        lock (_gate)
        {
            box = _known.GetValueOrDefault(window)?.Address;
        }

        if (box is null)
        {
            return;
        }

        box.SetFocus();
        ((IUIAutomationValuePattern)box.GetCurrentPattern(value)).SetValue(address);
        for (var tries = 0; tries < 10; tries++)
        {
            if (Front.GetForegroundWindow() == window && !Keyboard.IsHeld() && box.Get(Property.HasKeyboardFocus) is true && box.Get(Property.Value) as string == address)
            {
                Keyboard.PressEnter();
                return;
            }

            Thread.Sleep(50);
        }
    }

    /// <summary>Walks through the browser's own buttons and bars.</summary>
    private static void Search(nint window, BrowserKind kind, Known known)
    {
        const int mostParts = 1500;
        var windows = (IUIAutomation)new CUIAutomation();
        var everything = windows.CreateTrueCondition();
        var toSee = new Queue<IUIAutomationElement>([windows.ElementFromHandle(window)]);
        var saysPrivate = false;
        var seen = 0;
        for (; seen < mostParts && toSee.TryDequeue(out var part); seen++)
        {
            const int thePageItself = 50030;
            if (part.Get(Property.ControlType) is thePageItself)
            {
                continue;
            }

            var name = part.Get(Property.ClassName) as string ?? string.Empty;
            if (kind == BrowserKind.Chromium)
            {
                known.Root ??= name == "BrowserRootView" ? part : null;
                known.Address ??= name == "OmniboxViewViews" ? part : null;
            }
            else
            {
                saysPrivate |= name.StartsWith("private-browsing-indicator", StringComparison.Ordinal);
                known.Address ??= part.Get(Property.AutomationId) is "urlbar-input" ? part : null;
            }

            const int children = 2;
            var inside = part.FindAll(children, everything);
            for (var i = 0; i < inside.Length; i++)
            {
                toSee.Enqueue(inside.GetElement(i));
            }
        }

        // Firefox shows a sign in a private window only. That there is none counts when all its bars were seen.
        if (kind == BrowserKind.Firefox && (saysPrivate || (known.Address is not null && seen < mostParts)))
        {
            known.IsPrivate = saysPrivate;
        }
    }

    private static TimeSpan Since(long tick) => TimeSpan.FromMilliseconds(Environment.TickCount64 - tick);

    /// <summary>One window. Its parts are touched by one reader at a time.</summary>
    private sealed class Known
    {
        public AddressBox Box { get; } = new();

        public IUIAutomationElement? Root { get; set; }

        public IUIAutomationElement? Address { get; set; }

        public bool? IsPrivate { get; set; }

        public long? SearchedAt { get; set; }

        public long FirstSearchAt { get; set; }

        public long? AskedAt { get; set; }

        public Page? Page { get; set; }

        public string? PageTitle { get; set; }

        public long ReadAt { get; set; }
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

    void GetCurrentPropertyValueEx();

    void GetCachedPropertyValue();

    void GetCachedPropertyValueEx();

    void GetCurrentPatternAs();

    void GetCachedPatternAs();

    [return: MarshalAs(UnmanagedType.IUnknown)]
    object GetCurrentPattern(int pattern);
}

[ComImport, Guid("a94cd8b1-0844-4cd6-9d2d-640537ab39e9"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
internal interface IUIAutomationValuePattern
{
    void SetValue([MarshalAs(UnmanagedType.BStr)] string value);
}

[ComImport, Guid("14314595-b4bc-4055-95f2-58f2e42c9855"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
internal interface IUIAutomationElementArray
{
    int Length { get; }

    IUIAutomationElement GetElement(int index);
}
