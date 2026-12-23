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

    private readonly Lock _gate = new();
    private System.Threading.Timer? _timer;
    private BlockGuard? _guard;
    private volatile RuleOrders? _rules;
    private volatile bool _tells;
    private int _isLooking;

    /// <param name="tells">False in Private time. What is blocked stays closed, and nobody hears of it.</param>
    public void Follow(RuleOrders? rules, bool tells)
    {
        lock (_gate)
        {
            _tells = tells;
            _rules = rules is { Blocks: not null, Site: not null } ? rules : null;
            if (_rules is null)
            {
                // A locked screen comes to an end, and then the guard still has to know what it asked for.
                _timer?.Dispose();
                _timer = null;
            }
            else
            {
                _guard ??= new BlockGuard(TimeProvider.System, _rules.Site!, Environment.ProcessId, IsOpen, IsRunning, tell);
                _timer ??= new System.Threading.Timer(_ => Look(), null, 0, LookEveryMs);
            }
        }
    }

    public void Dispose() => Follow(null, tells: false);

    private void Look()
    {
        if (Interlocked.Exchange(ref _isLooking, 1) == 1)
        {
            return;
        }

        try
        {
            if (_rules is not { Blocks: { } blocks } rules || _guard?.Look(front.Compare(), blocks, _tells) is not { } act)
            {
                return;
            }

            if (act.Step == BlockStep.SendAway)
            {
                front.SendAway((nint)act.Window, BlockedPage.For(act.Order, act.What, rules.IsOnline ? rules.Site : null));
                return;
            }

            const uint close = 0x10;
            PostMessage((nint)act.Window, close, 0, 0);
            if (act.Order.IsShown)
            {
                show(act.What);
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

    private static bool IsOpen(long window) => IsWindow((nint)window) && IsWindowVisible((nint)window);

    private static bool IsRunning(string file)
    {
        var all = Process.GetProcessesByName(file);
        foreach (var one in all)
        {
            one.Dispose();
        }

        return all.Length > 0;
    }

    [LibraryImport("user32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static partial bool IsWindow(nint window);

    [LibraryImport("user32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static partial bool IsWindowVisible(nint window);

    [LibraryImport("user32.dll", EntryPoint = "PostMessageW")]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static partial bool PostMessage(nint window, uint message, nint first, nint second);
}
