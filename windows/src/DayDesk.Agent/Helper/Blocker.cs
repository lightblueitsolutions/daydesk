using System.Diagnostics;
using System.Runtime.InteropServices;
using DayDesk.Agent.Core;

namespace DayDesk.Agent.Helper;

/// <summary>
/// Keeps a site or an app closed in this Windows account, by acting on the window in front as the person could
/// themselves. It changes no setting of Windows or of a browser, so nothing of it stays when it ends.
/// </summary>
/// <param name="show">Tells the person that this app is blocked. Never called in Background mode.</param>
internal sealed partial class Blocker(Front front, Action<BlockNews> tell, Action<string> show) : IDisposable
{
    private const int LookEveryMs = 500;

    /// <summary>The window comes back to the front as soon as the one with "Close it" went away.</summary>
    private const int CloseWithinMs = 10_000;

    private readonly Lock _gate = new();
    private System.Threading.Timer? _timer;
    private BlockGuard? _guard;
    private volatile RuleOrders? _rules;
    private volatile Own? _own;
    private string? _site;
    private volatile bool _tells;
    private int _isLooking;

    /// <param name="tells">False in Private time. What is blocked stays closed, and nobody hears of it.</param>
    public void Follow(RuleOrders? rules, bool tells)
    {
        lock (_gate)
        {
            _tells = tells;
            _rules = rules is { Blocks: not null, Site: not null } ? rules : null;
            _site = rules?.Site ?? _site;
            Run();
        }
    }

    /// <summary>"Close it": as with what is blocked, but only this time, and nobody is told.</summary>
    public void CloseOnce(ProfileName what)
    {
        lock (_gate)
        {
            _own = new Own(
                new BlockOrder(Guid.NewGuid(), new RuleTarget(Names: [what]), null, IsShown: false, TellsUnseen: false, IsOnce: true), Environment.TickCount64 + CloseWithinMs);
            Run();
        }
    }

    public void Dispose()
    {
        _own = null;
        Follow(null, tells: false);
    }

    private void Run()
    {
        if (_site is null || (_rules is null && _own is null))
        {
            // A locked screen comes to an end, and then the guard still has to know what it asked for.
            _timer?.Dispose();
            _timer = null;
            return;
        }

        _guard ??= new BlockGuard(TimeProvider.System, _site, Environment.ProcessId, Front.IsOpen, IsRunning, tell);
        _timer ??= new System.Threading.Timer(_ => Look(), null, 0, LookEveryMs);
    }

    /// <summary>What is blocked, and what the person closes themselves just now.</summary>
    private IReadOnlyList<BlockOrder> Blocks()
    {
        var blocks = _rules?.Blocks ?? [];
        if (_own is not { } own)
        {
            return blocks;
        }

        if (Environment.TickCount64 < own.Until)
        {
            return [own.Order, .. blocks];
        }

        lock (_gate)
        {
            _own = _own == own ? null : _own;
            Run();
        }

        return blocks;
    }

    private void Look()
    {
        if (Interlocked.Exchange(ref _isLooking, 1) == 1)
        {
            return;
        }

        try
        {
            if (_guard?.Look(front.Compare(), Blocks(), _tells) is not { } act)
            {
                return;
            }

            if (act.Step == BlockStep.SendAway)
            {
                front.SendAway((nint)act.Window, BlockedPage.For(act.Order, act.What.Name, _rules is { IsOnline: true } rules ? rules.Site : null));
                return;
            }

            const uint close = 0x10;
            PostMessage((nint)act.Window, close, 0, 0);
            if (act.Order is { IsShown: true, HasOwnWindow: false })
            {
                show(act.What.Name);
            }
        }
        catch (Exception)
        {
            // The window went away meanwhile, or belongs to an administrator. The next look sees what became of it.
        }
        finally
        {
            Volatile.Write(ref _isLooking, 0);
        }
    }

    private static bool IsRunning(string file)
    {
        var all = Process.GetProcessesByName(file);
        foreach (var one in all)
        {
            one.Dispose();
        }

        return all.Length > 0;
    }

    private sealed record Own(BlockOrder Order, long Until);

    [LibraryImport("user32.dll", EntryPoint = "PostMessageW")]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static partial bool PostMessage(nint window, uint message, nint first, nint second);
}
