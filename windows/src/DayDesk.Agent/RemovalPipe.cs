using System.IO.Pipes;
using System.Runtime.InteropServices;
using System.Security.AccessControl;
using System.Security.Principal;
using DayDesk.Agent.Core;
using Microsoft.Win32.SafeHandles;

namespace DayDesk.Agent;

/// <summary>
/// Where an uninstall window reaches the service. Anyone who uses this PC may open one, so everyone who is
/// signed in here may call. Nobody can from another PC. What comes in is only a User ID or a code, and the
/// site decides about both.
/// </summary>
internal static partial class RemovalPipe
{
    private const string Name = "DayDesk-Removal";
    private const int WindowsAtOnce = 4;

    /// <summary>A window asks each second or two, also when nobody types.</summary>
    private static readonly TimeSpan LongestSilence = TimeSpan.FromMinutes(1);

    public static async Task ServeAsync(Func<RemovalTalk> open, CancellationToken stop) =>
        await Task.WhenAll(Enumerable.Range(0, WindowsAtOnce).Select(_ => ServeOneAfterAnotherAsync(open, stop))).ConfigureAwait(false);

    /// <summary>The window's end. Null when the service doesn't answer.</summary>
    /// <param name="toService">
    /// Any program may give a pipe this name while the service doesn't run, and would hear the code. Only a
    /// service is in Windows' session 0, where no person's programs are. A test has no service.
    /// </param>
    public static async Task<NamedPipeClientStream?> ConnectAsync(TimeSpan patience, bool toService = true)
    {
        // The service must not be able to act as whoever opened the window.
        var pipe = new NamedPipeClientStream(".", Name, PipeDirection.InOut, PipeOptions.Asynchronous, TokenImpersonationLevel.Identification);
        try
        {
            await pipe.ConnectAsync(patience, CancellationToken.None).ConfigureAwait(false);
            if (!toService || (GetNamedPipeServerSessionId(pipe.SafePipeHandle, out var session) && session == 0))
            {
                return pipe;
            }
        }
        catch (Exception problem) when (problem is TimeoutException or IOException or UnauthorizedAccessException)
        {
            // Not there.
        }

        await pipe.DisposeAsync().ConfigureAwait(false);
        return null;
    }

    /// <summary>One question of a window. Null when the service has gone.</summary>
    public static async Task<RemovalNews?> AskAsync(Frames frames, RemovalAsk ask)
    {
        try
        {
            await frames.WriteAsync(ask, CancellationToken.None).ConfigureAwait(false);
            return await frames.ReadAsync<RemovalNews>(CancellationToken.None).ConfigureAwait(false);
        }
        catch (Exception problem) when (problem is IOException or ObjectDisposedException or InvalidDataException)
        {
            return null;
        }
    }

    private static async Task ServeOneAfterAnotherAsync(Func<RemovalTalk> open, CancellationToken stop)
    {
        var isTold = false;
        while (!stop.IsCancellationRequested)
        {
            try
            {
                using var pipe = Make();
                isTold = false;
                await pipe.WaitForConnectionAsync(stop).ConfigureAwait(false);
                await TalkAsync(new Frames(pipe), open(), stop).ConfigureAwait(false);
            }
            catch (OperationCanceledException)
            {
                // The program is stopping, or the window said nothing for too long.
            }
            catch (Exception problem)
            {
                if (!isTold)
                {
                    Log.Write($"The uninstall window's pipe failed: {problem.GetType().Name}");
                    isTold = true;
                }

                await Task.Delay(TimeSpan.FromSeconds(5), stop).ConfigureAwait(ConfigureAwaitOptions.SuppressThrowing);
            }
        }
    }

    private static async Task TalkAsync(Frames frames, RemovalTalk talk, CancellationToken stop)
    {
        while (true)
        {
            RemovalAsk? ask;
            using (var patience = CancellationTokenSource.CreateLinkedTokenSource(stop))
            {
                patience.CancelAfter(LongestSilence);
                ask = await frames.ReadAsync<RemovalAsk>(patience.Token).ConfigureAwait(false);
            }

            if (ask is null)
            {
                return;
            }

            // The site may take a minute to answer, and that isn't the window's silence.
            var news = await talk.AnswerAsync(ask, stop).ConfigureAwait(false);
            using var hurry = CancellationTokenSource.CreateLinkedTokenSource(stop);
            hurry.CancelAfter(LongestSilence);
            await frames.WriteAsync(news, hurry.Token).ConfigureAwait(false);
        }
    }

    private static NamedPipeServerStream Make()
    {
        var rules = new PipeSecurity();
        rules.AddAccessRule(new PipeAccessRule(new SecurityIdentifier(WellKnownSidType.NetworkSid, null), PipeAccessRights.FullControl, AccessControlType.Deny));
        rules.AddAccessRule(new PipeAccessRule(new SecurityIdentifier(WellKnownSidType.LocalSystemSid, null), PipeAccessRights.FullControl, AccessControlType.Allow));
        rules.AddAccessRule(new PipeAccessRule(new SecurityIdentifier(WellKnownSidType.InteractiveSid, null), PipeAccessRights.ReadWrite, AccessControlType.Allow));
        return NamedPipeServerStreamAcl.Create(
            Name, PipeDirection.InOut, WindowsAtOnce, PipeTransmissionMode.Byte, PipeOptions.Asynchronous, inBufferSize: 0, outBufferSize: 0, rules);
    }

    [LibraryImport("kernel32.dll", SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static partial bool GetNamedPipeServerSessionId(SafePipeHandle pipe, out uint session);
}
