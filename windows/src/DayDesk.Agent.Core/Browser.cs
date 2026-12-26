using System.Globalization;
using System.Text.RegularExpressions;

namespace DayDesk.Agent.Core;

/// <summary>From which of the two families a browser is built. That says where its address stands.</summary>
public enum BrowserKind
{
    Chromium,
    Firefox,
}

/// <summary>Tells browsers from other programs.</summary>
public static class BrowserFamily
{
    private static readonly HashSet<string> Chromium = new(
        [
            "chrome", "msedge", "brave", "vivaldi", "opera", "chromium", "arc", "comet", "dia", "thorium", "whale", "yandex",
            "browser", "iron", "epic", "slimjet", "centbrowser", "360chrome", "360se", "coccoc", "maxthon", "sidekick", "wavebox", "ulaa",
        ],
        StringComparer.OrdinalIgnoreCase);

    /// <param name="file">The program's file, without its ending.</param>
    /// <param name="windowClass">Every browser that is built from Firefox has the same one. Those from Chromium share theirs with many apps.</param>
    /// <param name="isListed">Whether Windows has it in its own list of browsers.</param>
    public static BrowserKind? KindOf(string file, string windowClass, Func<string, bool> isListed) =>
        Chromium.Contains(file) ? BrowserKind.Chromium
        : windowClass == "MozillaWindowClass" && !file.Equals("thunderbird", StringComparison.OrdinalIgnoreCase) ? BrowserKind.Firefox
        : windowClass.StartsWith("Chrome_WidgetWin_", StringComparison.Ordinal) && isListed(file) ? BrowserKind.Chromium
        : null;
}

/// <summary>Tells a browser's private window from a normal one.</summary>
public static partial class PrivateWindow
{
    /// <summary>
    /// What Chrome writes for a private window and for a guest's, in each of its languages (taken from the browser itself).
    /// </summary>
    private static readonly HashSet<string> Words = new(
    [
        "anonimni način", "anonimno", "anonym", "anonymní režim", "gizli mod", "hali fiche", "in incognito", "incognito", "incògnit", "incógnito",
        "inkognito", "inkognito režīms", "inkognitó mód", "modo anônimo", "navegação anónima", "navigation privée", "samaran", "ανώνυμη περιήγηση",
        "анонімний перегляд", "без архивирања", "инкогнито", "גלישה בסתר", "التصفح المتخفي", "ناشناس", "پوشیدگی", "गुप्त", "ছদ্মবেশী", "છૂપી",
        "மறைநிலை", "అజ్ఞాతంగా", "ಅದೃಶ್ಯ", "ആള്മാറാട്ടം", "โหมดไม่ระบุตัวตน", "ማንነትን የማያሳውቅ", "ẩn danh", "シークレット モード", "无痕", "無痕模式", "시크릿 모드",
        "bisita", "convidado", "convidat", "gas", "gast", "gjest", "gost", "gość", "guest", "gäst", "gæst", "host", "hosť", "invitado", "invitat",
        "invité", "khách", "külaline", "mgeni", "misafir", "ospite", "svečias", "tamu", "tetamu", "vendég", "vieras", "viesa režīms", "visitante",
        "επισκέπτης", "гост", "гость", "гість", "אורח", "مهمان", "مہمان", "وضع الضيف", "अतिथी", "मेहमान", "অতিথি", "અતિથિ", "கெஸ்ட்", "గెస్ట్",
        "ಅತಿಥಿ", "അതിഥി", "ผู้มาเยือน", "እንግዳ", "ゲスト", "訪客", "访客", "게스트",
        "private", "inprivate", "tor",
    ], StringComparer.OrdinalIgnoreCase);

    /// <summary>
    /// The name that a window of the Chrome family has for screen readers is its title, and then a word in
    /// brackets when it is private: "Bill - Google Chrome (Incognito)". For a normal window nothing follows,
    /// or the name of the browser's profile. Null when that doesn't say it for sure.
    /// </summary>
    public static bool? Says(string? name, string? title)
    {
        const int enoughToFindTheEnd = 8;
        var (whole, known) = (Plain(name), Plain(title));
        if (known.Contains("[InPrivate]", StringComparison.Ordinal))
        {
            return true;
        }

        // Looked up from its end: the name may say in the middle that the page plays sound.
        var end = known[^Math.Min(enoughToFindTheEnd, known.Length)..];
        var at = end.Length == 0 ? -1 : whole.LastIndexOf(end, StringComparison.Ordinal);
        if (at < 0)
        {
            return null;
        }

        var rest = whole[(at + end.Length)..];
        return OnlyBrackets().Match(rest) is { Success: true } word
            ? Words.Contains(word.Groups[1].Value) ? true : null
            : false;
    }

    /// <summary>Without the marks that nobody sees, such as those for the direction of writing.</summary>
    private static string Plain(string? text) =>
        string.Concat((text ?? string.Empty).Where(c => char.GetUnicodeCategory(c) != UnicodeCategory.Format)).Trim();

    [GeneratedRegex(@"^[“”""»\s]*[(（]([^()（）]*)[)）]$")]
    private static partial Regex OnlyBrackets();
}

/// <summary>
/// The address box of one browser window. What someone is typing there is nobody's business, also when
/// they click away and leave it half-typed. Only the address of a page that is open counts.
/// </summary>
public sealed class AddressBox
{
    private const int MostLeftBehind = 20;
    private const string Blank = "about:blank";

    private readonly Queue<(string Text, string? Title)> _leftBehind = [];
    private string? _good;
    private string? _goodTitle;
    private bool _isTyping;
    private string? _typingTitle;

    /// <summary>
    /// Whether the open page is a blank one. Chrome and Firefox leave the keyboard in the box then, as if someone typed,
    /// so the window's title has to say it.
    /// </summary>
    /// <param name="address">What Read answered.</param>
    public static bool IsBlank(string? address, string? text, bool hasFocus, string? title)
    {
        if (address is not null || text is null)
        {
            return false;
        }

        var name = title ?? string.Empty;
        return text.Length == 0
            ? !hasFocus || !(name.Contains(" - ", StringComparison.Ordinal) || name.Contains(" — ", StringComparison.Ordinal))
            : text == Blank && name.StartsWith(Blank, StringComparison.Ordinal);
    }

    /// <summary>The address of the open page, or null while it isn't known.</summary>
    public string? Read(string? text, bool hasFocus, string? title)
    {
        var known = title == _goodTitle ? _good : null;
        if (hasFocus)
        {
            _typingTitle = _isTyping ? _typingTitle : title;
            _isTyping = true;
            return known;
        }

        text = string.IsNullOrWhiteSpace(text) ? null : text;
        if (_isTyping && text is not null && title == _typingTitle && text != known)
        {
            // The same page is still open, so this is what was typed. It may stand there for hours.
            if (_leftBehind.Count >= MostLeftBehind)
            {
                _leftBehind.Dequeue();
            }

            _leftBehind.Enqueue((text, title));
        }

        _isTyping = false;
        if (text is not null && _leftBehind.Contains((text, title)))
        {
            return known;
        }

        (_good, _goodTitle) = (text, title);
        return text;
    }
}
