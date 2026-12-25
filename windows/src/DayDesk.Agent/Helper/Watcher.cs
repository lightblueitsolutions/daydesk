using DayDesk.Agent.Core;

namespace DayDesk.Agent.Helper;

/// <summary>Looks once a second while the service allows it, and tells what it saw. It keeps nothing itself.</summary>
internal sealed class Watcher : IDisposable
{
    private readonly Action<HelperReport> _tell;
    private readonly SteadyWatch _steady;
    private readonly InputCounter _input;
    private readonly Front _front;
    private readonly AnsweredNames _answered;
    private readonly System.Threading.Timer _eachSecond;
    private int _isLooking;
    private volatile bool _isOn;

    /// <summary>Make it on the thread of the windows: Windows tells that thread about the keyboard and the mouse.</summary>
    public Watcher(Front front, AnsweredNames answered, Action<HelperReport> tell)
    {
        (_front, _answered, _tell) = (front, answered, tell);
        _steady = new SteadyWatch(news => tell(new HelperReport(Steady: news)), front.Running);
        _input = new InputCounter(_steady);
        _eachSecond = new System.Threading.Timer(_ => Look());
    }

    public bool IsOn
    {
        set
        {
            if (_isOn != value)
            {
                _isOn = value;
                KeepListening();
                if (!value)
                {
                    _steady.End(InputCounter.Now());
                }

                _eachSecond.Change(value ? 1000 : Timeout.Infinite, value ? 1000 : Timeout.Infinite);
            }
        }
    }

    public string? AppInFront() => _front.AppNow();

    /// <summary>What is kept of the name of something that was printed.</summary>
    public string? PrintedAs(string? document) => _front.PrintedAs(document);

    /// <summary>Call it now and then on the thread of the windows: Windows may have refused the first time.</summary>
    public void KeepListening() => _input.IsOn = _isOn;

    public void Dispose()
    {
        IsOn = false;
        _eachSecond.Dispose();
        _input.Dispose();
    }

    private void Look()
    {
        // A look that takes long is not followed by a crowd of others.
        if (Interlocked.Exchange(ref _isLooking, 1) == 1)
        {
            return;
        }

        try
        {
            var (window, named, main) = _front.Look();
            var isNew = _answered.See(named, main);
            var input = _input.Take();
            if (_isOn)
            {
                _steady.Look(InputCounter.Now(), window?.App);
                _tell(new HelperReport(Seen: new Sample(input.Keys, input.Clicks, input.Mouse, window, named, isNew)));
            }
        }
        catch (Exception)
        {
            // One look that fails must not end the helper. The next second looks again.
        }
        finally
        {
            Volatile.Write(ref _isLooking, 0);
        }
    }
}
