using System.Net;

namespace DayDesk.Agent.Core;

/// <summary>What a program says about the site that it shows.</summary>
public enum BrowserSight
{
    /// <summary>It isn't a browser.</summary>
    None,

    /// <summary>It tells the site, or it isn't known yet whether it does.</summary>
    Reads,

    /// <summary>It is a browser that doesn't tell which site is open.</summary>
    Hides,
}

/// <summary>The window in front, for as long as it takes to compare it with what is blocked.</summary>
/// <param name="Window">The program's main window, also when a small one of the same program stands before it.</param>
/// <param name="File">The program's file, without its ending.</param>
/// <param name="IsEmpty">It shows a blank page.</param>
/// <param name="CanClose">False while a question of its own stands before it, as its X can't be clicked then.</param>
public sealed record InFront(long Window, int Process, string File, string App, string? Address, BrowserSight Sight, bool IsEmpty = false, bool CanClose = true);

public enum BlockStep
{
    /// <summary>The tab goes to another page.</summary>
    SendAway,

    /// <summary>The window is asked to close, as by its X.</summary>
    Close,
}

/// <summary>Whatever a rule says, a PC has to stay usable. DayDesk itself is among them.</summary>
public static class WindowsParts
{
    private static readonly HashSet<string> Files = new(
        [
            "explorer", "SystemSettings", "Taskmgr", "LogonUI", "LockApp", "ApplicationFrameHost", "ShellExperienceHost", "ShellHost",
            "StartMenuExperienceHost", "SearchHost", "SearchApp", "SearchUI", "TextInputHost", "consent", "CredentialUIBroker", "winlogon", "dwm",
            "sihost", "ctfmon", "SecHealthUI", "SecurityHealthSystray", "SecurityHealthHost", "control", "mmc", "msiexec", "TiWorker",
            "SystemPropertiesAdvanced", "SystemPropertiesComputerName", "SystemPropertiesDataExecutionPrevention", "SystemPropertiesHardware",
            "SystemPropertiesPerformance", "SystemPropertiesProtection", "SystemPropertiesRemote", "PickerHost", "OpenWith", "WerFault",
            "smartscreen", "Microsoft.AAD.BrokerPlugin", "UserAccountControlSettings", "Utilman", "osk", "Magnify", "Narrator", "DayDesk", "DayDeskDeviceManager",
        ],
        StringComparer.OrdinalIgnoreCase);

    public static bool IsOne(string file) => Files.Contains(file);
}

public sealed record BlockAct(BlockStep Step, long Window, BlockOrder Order, ProfileName What);

/// <summary>
/// Compares the window in front with what is blocked, says what to do about it, and tells how it went
/// (docs/device-messages.md, "Blocking a site or an app"). It keeps nothing beyond what is open now.
/// </summary>
/// <param name="server">The site's address: DayDesk itself is never blocked.</param>
/// <param name="isOpen">Whether a window is still there to be seen.</param>
/// <param name="isRunning">Whether a program with that file is running.</param>
public sealed class BlockGuard(TimeProvider time, string server, int ownProcess, Func<long, bool> isOpen, Func<string, bool> isRunning, Action<BlockNews> tell)
{
    private const int QuickTries = 3;
    private static readonly TimeSpan OneTry = TimeSpan.FromSeconds(4);
    private static readonly TimeSpan LaterTry = TimeSpan.FromSeconds(30);
    private static readonly TimeSpan AppHas = TimeSpan.FromSeconds(60);
    private static readonly TimeSpan LookForEnded = TimeSpan.FromSeconds(5);

    private readonly string _host = new Uri(server).Host;
    private readonly Dictionary<int, AppAsk> _apps = [];
    private readonly HashSet<string> _unseen = new(StringComparer.OrdinalIgnoreCase);
    private SiteTry? _site;
    private long _lookedForEnded = time.GetTimestamp();

    /// <summary>Call it about twice a second. Answers with what to do now, or null.</summary>
    /// <param name="tells">False in Private time: then nobody hears of it, also not later.</param>
    public BlockAct? Look(InFront? front, IReadOnlyList<BlockOrder> blocks, bool tells)
    {
        FollowApps(front, blocks, tells);
        TellUnseen(front, blocks, tells);
        var act = FollowSite(front, blocks, tells);
        if (act is not null || front is null || _site is { } site && site.Window == front.Window)
        {
            return act;
        }

        foreach (var block in blocks.Where(b => !b.IsOpenYet && Holds(b, front)))
        {
            if (WhatIs(block, front) is not { } what)
            {
                continue;
            }

            if (!what.IsSite)
            {
                if (!_apps.TryGetValue(front.Process, out var ask) || (ask.WasAway && time.GetElapsedTime(ask.At) >= AppHas))
                {
                    _apps[front.Process] = ask = new AppAsk(front.Window, block, what, time.GetTimestamp()) { IsTold = !tells };
                }

                if (ask.WasAsked || !front.CanClose)
                {
                    continue;
                }

                ask.WasAsked = true;
                return new BlockAct(BlockStep.Close, front.Window, block, what);
            }

            _site = new SiteTry(front.Window, block, what) { TriedAt = time.GetTimestamp(), Tries = 1, IsTold = !tells || block.IsOnce };
            return new BlockAct(BlockStep.SendAway, front.Window, block, what);
        }

        return null;
    }

    private void FollowApps(InFront? front, IReadOnlyList<BlockOrder> blocks, bool tells)
    {
        foreach (var (process, ask) in _apps.ToList())
        {
            ask.WasAway |= front?.Process != process;
            ask.IsTold |= !tells;
            var isGone = !isOpen(ask.Window);
            if (!isGone && time.GetElapsedTime(ask.At) < AppHas)
            {
                continue;
            }

            // Someone allowed it meanwhile, so it may be open.
            ask.IsTold |= !isGone && !IsStillBlocked(blocks, ask.Order, ask.What);
            if (!ask.IsTold)
            {
                ask.IsTold = true;
                tell(new BlockNews(ask.Order.Rule, ask.What.Name, isGone ? BlockResult.Done : BlockResult.Failed));
            }

            if (isGone)
            {
                _apps.Remove(process);
            }
        }
    }

    private BlockAct? FollowSite(InFront? front, IReadOnlyList<BlockOrder> blocks, bool tells)
    {
        if (_site is not { } site)
        {
            return null;
        }

        site.IsTold |= !tells;
        if (!IsStillBlocked(blocks, site.Order, site.What))
        {
            _site = null;
            return null;
        }

        var isInFront = front?.Window == site.Window;
        if (!isOpen(site.Window) || (isInFront && (front!.IsEmpty || (front.Address is not null && WhatIs(site.Order, front) is null))))
        {
            Say(site, BlockResult.Done);
            _site = null;
            return null;
        }

        if (!isInFront || front!.Address is null || time.GetElapsedTime(site.TriedAt) < (site.Tries < QuickTries ? OneTry : LaterTry))
        {
            if (site.Tries >= QuickTries && time.GetElapsedTime(site.TriedAt) >= OneTry)
            {
                Say(site, BlockResult.Failed);
            }

            // Another window can have a blocked site too, and must not wait for this one.
            _site = !isInFront && front is not null && blocks.Any(b => !b.IsOpenYet && Holds(b, front) && WhatIs(b, front) is not null) ? null : site;
            return null;
        }

        site.TriedAt = time.GetTimestamp();
        site.Tries++;
        return new BlockAct(BlockStep.SendAway, site.Window, site.Order, site.What);
    }

    private void Say(SiteTry site, BlockResult result)
    {
        if (!site.IsTold)
        {
            site.IsTold = true;
            tell(new BlockNews(site.Order.Rule, site.What.Name, result, IsSite: true));
        }
    }

    private void TellUnseen(InFront? front, IReadOnlyList<BlockOrder> blocks, bool tells)
    {
        if (_unseen.Count > 0 && time.GetElapsedTime(_lookedForEnded) >= LookForEnded)
        {
            _lookedForEnded = time.GetTimestamp();
            _unseen.RemoveWhere(file => !isRunning(file));
        }

        if (tells && front is not null && (front.Sight == BrowserSight.Hides || HomeVpn.IsOne(front.File, front.App))
            && blocks.FirstOrDefault(b => b.TellsUnseen) is { } first && _unseen.Add(front.File))
        {
            tell(new BlockNews(first.Rule, front.App, BlockResult.Unseen));
        }
    }

    private static bool IsStillBlocked(IReadOnlyList<BlockOrder> blocks, BlockOrder order, ProfileName what) =>
        blocks.Any(b => !b.IsOpenYet && b.Rule == order.Rule && (b.Target == order.Target || b.Target.Names?.Contains(what) == true));

    private static bool Holds(BlockOrder block, InFront front) => block.WhenApp is null || block.WhenApp.Find(front.App, front.Address) is not null;

    private ProfileName? WhatIs(BlockOrder block, InFront front) => block.Target.What(front.App, front.Address) is not { } what ? null
        : what.IsSite ? new RuleTarget([_host, "daydesk.in"]).Find(null, front.Address) is null ? what : null
        : front.Process == ownProcess || WindowsParts.IsOne(front.File) ? null : what;

    private sealed class SiteTry(long window, BlockOrder order, ProfileName what)
    {
        public long Window => window;

        public BlockOrder Order => order;

        public ProfileName What => what;

        public long TriedAt { get; set; }

        public int Tries { get; set; }

        public bool IsTold { get; set; }
    }

    private sealed class AppAsk(long window, BlockOrder order, ProfileName what, long at)
    {
        public long Window => window;

        public BlockOrder Order => order;

        public ProfileName What => what;

        public long At => at;

        public bool WasAsked { get; set; }

        public bool WasAway { get; set; }

        public bool IsTold { get; set; }
    }
}

/// <summary>
/// Well-known VPNs for use at home, which make a browser show what the company's own network wouldn't. Never one that
/// companies use for work, nor that of Windows. They aren't closed: the company only hears that one is there.
/// </summary>
public static class HomeVpn
{
    private static readonly string[] Names =
    [
        "nordvpn", "expressvpn", "surfshark", "protonvpn", "cyberghost", "private internet access", "pia-client", "windscribe", "tunnelbear",
        "hotspot shield", "hsscp", "urban vpn", "urbanvpn", "vyprvpn", "ipvanish", "mullvad", "hide.me", "psiphon", "betternet", "hola vpn", "purevpn",
        "turbo vpn", "turbovpn", "planet vpn", "planetvpn", "atlas vpn", "atlasvpn", "zenmate", "privadovpn", "strongvpn", "privatevpn",
    ];

    public static bool IsOne(string file, string app) =>
        Array.Exists(Names, n => file.Contains(n, StringComparison.OrdinalIgnoreCase) || app.Contains(n, StringComparison.OrdinalIgnoreCase));
}

/// <summary>Where the tab with a blocked site goes.</summary>
public static class BlockedPage
{
    /// <param name="server">The site, or null while it can't be reached. Then the program has a page of its own.</param>
    public static string For(BlockOrder order, string site, string? server) =>
        !order.IsShown ? "about:blank"
        : server is not null ? new Uri(new Uri(server), "/blocked?site=" + Uri.EscapeDataString(site)).AbsoluteUri
        : "data:text/html;charset=utf-8," + Uri.EscapeDataString(OwnPage(WebUtility.HtmlEncode(site)));

    /// <summary>With the words of the site's page, and its colours from prototype/src/tokens.css.</summary>
    private static string OwnPage(string site) =>
        "<!doctype html><title>Site blocked</title><meta name=viewport content=\"width=device-width\"><style>"
        + ":root{color-scheme:light dark}body{margin:15vh auto;padding:0 24px;max-width:420px;font:14px 'Source Sans 3','Segoe UI',sans-serif;"
        + "background:light-dark(#f4f5f6,#0e1113);color:light-dark(#121519,#e7ebee)}h1{font-size:18px}p{overflow-wrap:anywhere}</style>"
        + $"<h1>{RuleWords.SiteBlocked}</h1><p>{RuleWords.DidNotOpen}<b>{site}</b>.</p><p>{RuleWords.AskManager}</p>";
}

/// <summary>The words about rules on the PC (03-screens.md section 12, DC-6).</summary>
public static class RuleWords
{
    public const string Title = "DayDesk · Heads up";
    public const string ForWork = "This is for work";
    public const string Closing = "OK, closing it";

    public const string ReasonTitle = "Why is this for work?";
    public const string Reason = "Reason";
    public const string ReasonGoesTo = "Your manager sees this beside the alert.";
    public const string ReasonMissing = "Write a short reason.";
    public const string Send = "Send";
    public const string Cancel = "Cancel";

    public const string SiteBlocked = "This site is blocked by your company.";
    public const string AppBlocked = "This app is blocked by your company.";
    public const string DidNotOpen = "DayDesk runs on this computer for your company, and didn't open ";
    public const string AskManager = "If you need it for your work, ask your manager.";
    public const string Ok = "OK";

    public const string ProfileTitle = "Not on your profile";
    public const string ProfileTitleHere = "Not on the profile";
    public const string WhyNeeded = "Why do you need it? (optional)";
    public const string ClosedByProfile = "It was closed, because your company allows only what is on the profile.";
    public const string AskForIt = "Ask for it";
    public const string CloseIt = "Close it";

    public const string UnderTheRules = " at this time under your company's rules.";

    public static string NotAllowedHere(string? what) => $"{what ?? "This"} isn't allowed here";

    public static string NotAllowed(string? what) => NotAllowedHere(what) + UnderTheRules;

    /// <summary>What follows after the name of the app or the site.</summary>
    /// <param name="isShared">Nobody in particular is at this computer.</param>
    public static string NotOnProfile(string? company, bool isShared) =>
        $" isn't on {(isShared ? "the productivity profile of this computer" : "your productivity profile")}{(company is null ? "" : $" at {company}")}.";

    public static string AskedToClose(string app) => $"DayDesk runs on this computer for your company, and asked {app} to close.";
}
