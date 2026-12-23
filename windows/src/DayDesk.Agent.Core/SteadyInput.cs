using System.Text.Json;
using System.Text.Json.Serialization;

namespace DayDesk.Agent.Core;

public enum SteadyKind
{
    Moves,
    Clicks,
}

/// <summary>
/// Input that kept the same pace, as the helper tells it. Before is how long ago the last of it was, and Took how long it
/// went on until then. The same id comes again while it goes on.
/// </summary>
public sealed record SteadyNews(Guid Id, TimeSpan Before, TimeSpan Took, double Gap, SteadyKind Input, string? App, string? Tool);

/// <summary>The same for the site. Gap is in seconds.</summary>
public sealed record SteadyInput(
    Guid Id, string Account, DateTimeOffset From, DateTimeOffset To, double Gap, SteadyKind Input, string? App = null, string? Tool = null) : IPcLog
{
    [JsonIgnore]
    public DateTimeOffset Begins => To;

    [JsonIgnore]
    public DateTimeOffset Ends => To;
}

/// <summary>Programs that are known to move or click by themselves. No other running program is ever named.</summary>
public static class InputTools
{
    public static readonly IReadOnlyList<string> Names = Read();

    public static string? Find(IEnumerable<string> running) =>
        running.FirstOrDefault(name => Names.Any(part => name.Contains(part, StringComparison.OrdinalIgnoreCase)));

    private static IReadOnlyList<string> Read()
    {
        using var list = typeof(InputTools).Assembly.GetManifestResourceStream("input-tools.json")!;
        return JsonDocument.Parse(list).RootElement.GetProperty("names").Deserialize<string[]>()!;
    }
}

/// <summary>
/// Notices moves or clicks that come with the same gap for 30 minutes while no key is pressed. It knows when something
/// was moved or clicked, never where, and that a key was pressed, never which. Times are those of a stopwatch.
/// </summary>
/// <param name="running">The names of the programs that run in this account. Asked only when there is something to tell.</param>
/// <param name="least">30 minutes when left out. Shorter only in a test by the real Windows.</param>
public sealed class SteadyWatch(Action<SteadyNews> tell, Func<IEnumerable<string>> running, TimeSpan? least = null)
{
    private const int MostApps = 100;
    private readonly TimeSpan _least = least ?? TimeSpan.FromMinutes(30);
    private static readonly TimeSpan ToldEvery = TimeSpan.FromMinutes(5);
    private static readonly TimeSpan Longest = TimeSpan.FromHours(23);
    private static readonly TimeSpan Differs = TimeSpan.FromSeconds(0.2);
    private static readonly TimeSpan LongestGap = TimeSpan.FromMinutes(10);

    /// <summary>Moves closer together than this are one, as a hand makes them.</summary>
    private static readonly TimeSpan OneMove = TimeSpan.FromSeconds(1);

    /// <summary>Windows can be late with telling, when the PC is busy. The end is always the last input.</summary>
    private static readonly TimeSpan Late = TimeSpan.FromSeconds(5);

    private readonly Lock _gate = new();
    private Run? _moves;
    private Run? _clicks;
    private TimeSpan? _lastMove;

    /// <summary>The one that was told of. A PC has one mouse, so the other kind isn't looked at meanwhile.</summary>
    private SteadyKind? _toldOf;

    public void Moved(TimeSpan at)
    {
        lock (_gate)
        {
            var isSame = _lastMove is { } last && at - last < OneMove;
            _lastMove = at;
            if (!isSame && _toldOf != SteadyKind.Clicks)
            {
                _moves = Next(_moves, SteadyKind.Moves, at);
            }
        }
    }

    public void Clicked(TimeSpan at)
    {
        lock (_gate)
        {
            if (_toldOf != SteadyKind.Moves)
            {
                _clicks = Next(_clicks, SteadyKind.Clicks, at);
            }
        }
    }

    /// <summary>A key, whichever it was.</summary>
    public void Pressed(TimeSpan at) => End(at);

    /// <summary>The screen locked, Private time began, or a key was pressed.</summary>
    public void End(TimeSpan now)
    {
        lock (_gate)
        {
            Finish(_clicks, SteadyKind.Clicks, now);
            Finish(_moves, SteadyKind.Moves, now);
            (_moves, _clicks, _lastMove) = (null, null, null);
        }
    }

    /// <summary>Call it each second.</summary>
    /// <param name="app">The program in front, or null.</param>
    public void Look(TimeSpan now, string? app)
    {
        lock (_gate)
        {
            _clicks = Look(_clicks, SteadyKind.Clicks, now, app);
            _moves = Look(_moves, SteadyKind.Moves, now, app);
        }
    }

    private Run? Look(Run? run, SteadyKind kind, TimeSpan now, string? app)
    {
        if (run is null)
        {
            return null;
        }

        if (now - run.Last > (run.Many > 0 ? run.Gap + Differs : LongestGap) + Late)
        {
            Finish(run, kind, now);
            return null;
        }

        if (app is not null && (run.Apps.Count < MostApps || run.Apps.ContainsKey(app)))
        {
            run.Apps[app] = run.Apps.GetValueOrDefault(app) + 1;
        }

        if (run.Took >= _least && (run.Told is not { } told || run.Took - told >= ToldEvery) && (_toldOf ?? kind) == kind)
        {
            Tell(run, kind, now);
            if (_toldOf is null)
            {
                _toldOf = kind;
                _moves = kind == SteadyKind.Moves ? run : null;
                _clicks = kind == SteadyKind.Clicks ? run : null;
            }
        }

        return run;
    }

    private Run? Next(Run? run, SteadyKind kind, TimeSpan at)
    {
        if (run is null)
        {
            return new Run(at);
        }

        var gap = at - run.Last;
        if (gap > LongestGap || run.Took + gap > Longest)
        {
            Finish(run, kind, at);
            return new Run(at);
        }

        if (run.Many > 0 && (gap - run.Gap).Duration() > Differs)
        {
            Finish(run, kind, at);
            if (run.Told is not null)
            {
                // The site takes no two that touch.
                return new Run(at);
            }

            run = new Run(run.Last);
        }

        (run.Last, run.Many) = (at, run.Many + 1);
        return run;
    }

    /// <summary>It is over. Whoever was told of it hears how long it was in the end.</summary>
    private void Finish(Run? run, SteadyKind kind, TimeSpan now)
    {
        if (run?.Told is { } told)
        {
            if (run.Took > told)
            {
                Tell(run, kind, now);
            }

            _toldOf = null;
        }
        else if (run?.Took >= _least && _toldOf is null)
        {
            Tell(run, kind, now);
        }
    }

    private void Tell(Run run, SteadyKind kind, TimeSpan now)
    {
        const double fastest = 0.1;
        run.Told = run.Took;
        run.Tool ??= InputTools.Find(running());
        tell(new SteadyNews(
            run.Id, now > run.Last ? now - run.Last : TimeSpan.Zero, run.Took, Math.Max(fastest, Math.Round(run.Gap.TotalSeconds, 1)), kind,
            run.Apps.Count > 0 ? run.Apps.MaxBy(a => a.Value).Key : null, run.Tool));
    }

    /// <summary>Moves or clicks that have come at one pace so far.</summary>
    private sealed class Run(TimeSpan first)
    {
        public Guid Id { get; } = Guid.NewGuid();

        public TimeSpan First { get; } = first;

        public TimeSpan Last { get; set; } = first;

        /// <summary>How many gaps there were.</summary>
        public int Many { get; set; }

        public TimeSpan Took => Last - First;

        public TimeSpan Gap => Took / Math.Max(1, Many);

        /// <summary>How long it was when it was told the last time.</summary>
        public TimeSpan? Told { get; set; }

        public string? Tool { get; set; }

        /// <summary>For how many seconds each program was in front.</summary>
        public Dictionary<string, int> Apps { get; } = [];
    }
}
