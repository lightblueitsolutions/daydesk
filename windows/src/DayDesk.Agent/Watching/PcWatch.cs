using DayDesk.Agent.Core;

namespace DayDesk.Agent.Watching;

/// <summary>
/// Looks every few seconds at what belongs to the whole PC: USB devices, networks and failed sign-ins. LogDesk decides
/// what of it is noted. On an employee's own PC, and before anybody has confirmed the notice, it doesn't look at all.
/// </summary>
internal sealed class PcWatch : IDisposable
{
    private static readonly TimeSpan LookEvery = TimeSpan.FromSeconds(5);

    private readonly AgentLoop _loop;
    private readonly LogDesk _logs;
    private readonly RuleDesk _rules;
    private readonly UsbStorage _storage = new();
    private readonly UsbDevices _devices = new();
    private readonly SignInWatch _signIns;
    private (SignInFailure What, long At)? _last;
    private string? _problem;

    public PcWatch(AgentLoop loop, LogDesk logs, RuleDesk rules)
    {
        (_loop, _logs, _rules) = (loop, logs, rules);
        _signIns = new SignInWatch(SignInFailed);
    }

    public string? Problem => _problem ?? _signIns.Problem;

    public async Task RunAsync(CancellationToken stop)
    {
        while (!stop.IsCancellationRequested)
        {
            Look();
            await Task.Delay(LookEvery, stop).ConfigureAwait(ConfigureAwaitOptions.SuppressThrowing);
        }
    }

    public void Dispose() => _signIns.Dispose();

    private void Look()
    {
        try
        {
            var mayLook = _loop.MayNoteSignIns;
            _signIns.Follow(mayLook);
            if (!mayLook)
            {
                return;
            }

            string?[] problems =
            [
                Try("storage", () => _logs.Usb(_storage.Now())),
                Try("USB devices", () => _logs.UsbDevices(_devices.Now())),
                Try("networks", () =>
                {
                    var (networks, hasInternet) = Connections.Now();
                    _logs.Networks(networks, hasInternet);
                }),
            ];
            _problem = problems.FirstOrDefault(p => p is not null);
        }
        catch (Exception problem)
        {
            _problem = $"{problem.GetType().Name} {problem.HResult:X8}";
        }
    }

    /// <summary>Whatever Windows doesn't answer now must not end the looking, nor hide the rest.</summary>
    private static string? Try(string what, Action look)
    {
        try
        {
            look();
            return null;
        }
        catch (Exception problem)
        {
            return $"{what}: {problem.GetType().Name} {problem.HResult:X8}";
        }
    }

    /// <summary>For an account of Microsoft Windows writes the same try down twice.</summary>
    private void SignInFailed(SignInFailure what)
    {
        const int sameTry = 1000;
        var now = Environment.TickCount64;
        lock (_signIns)
        {
            if (_last is { } last && last.What.KnownName == what.KnownName && now - last.At < sameTry)
            {
                return;
            }

            _last = (what, now);
        }

        if (_logs.SignInFailed(what.KnownName, _loop.AccountInUse is not null, _loop.MayNoteSignIns))
        {
            _rules.SignInFailed();
        }
    }
}
