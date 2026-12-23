using System.IO.Pipes;
using DayDesk.Agent.Core;

namespace DayDesk.Agent.Helper;

/// <summary>Runs in one Windows account, does what the service says, and ends when the service does.</summary>
internal sealed class HelperApp : ApplicationContext
{
    private readonly NamedPipeClientStream _pipe;
    private readonly Frames _frames;
    private readonly Control _onScreenThread = new();
    private NoticeWindow? _notice;

    private HelperApp(string pipeName)
    {
        _ = _onScreenThread.Handle;
        _pipe = new NamedPipeClientStream(".", pipeName, PipeDirection.InOut, PipeOptions.Asynchronous);
        _frames = new Frames(_pipe);
        _ = Task.Run(ListenAsync);
        Microsoft.Win32.SystemEvents.DisplaySettingsChanged += (_, _) => TellDisplays();
    }

    public static void Run(string pipeName)
    {
        Application.SetHighDpiMode(HighDpiMode.PerMonitorV2);
        Application.EnableVisualStyles();
        Application.Run(new HelperApp(pipeName));
    }

    private async Task ListenAsync()
    {
        try
        {
            await _pipe.ConnectAsync(TimeSpan.FromSeconds(30), CancellationToken.None).ConfigureAwait(false);
            TellDisplays();
            while (await _frames.ReadAsync<HelperOrders>(CancellationToken.None).ConfigureAwait(false) is { } orders)
            {
                _onScreenThread.BeginInvoke(() => Follow(orders));
            }
        }
        catch (Exception problem) when (problem is IOException or TimeoutException or InvalidDataException or ObjectDisposedException)
        {
            // Without the service there is nothing to do here. A new one starts a new helper.
        }

        _onScreenThread.BeginInvoke(() =>
        {
            _notice?.TakeAway();
            ExitThread();
        });
    }

    private void Follow(HelperOrders orders)
    {
        if (_notice is not null && _notice.Notice != orders.Notice)
        {
            _notice.TakeAway();
            _notice = null;
        }

        if (orders.Notice is { } notice && _notice is null)
        {
            _notice = new NoticeWindow(notice, () =>
            {
                _notice = null;
                Tell(new HelperReport(NoticeConfirmed: notice.Version));
            });
            _notice.Show();
            _notice.Activate();
        }
    }

    private void TellDisplays() => Tell(new HelperReport(Displays: Screens.Now()));

    private async void Tell(HelperReport report)
    {
        try
        {
            await _frames.WriteAsync(report, CancellationToken.None).ConfigureAwait(false);
        }
        catch (Exception problem) when (problem is IOException or InvalidOperationException or ObjectDisposedException)
        {
            // The service has gone. Listening finds that out too, and ends the helper.
        }
    }
}
