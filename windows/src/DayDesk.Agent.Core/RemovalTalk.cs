namespace DayDesk.Agent.Core;

/// <summary>What the uninstall window asks. With nothing in it, it only asks how things stand.</summary>
public sealed record RemovalAsk(string? Approver = null, string? Code = null);

public enum RemovalStep
{
    /// <summary>The window asks for the approver's User ID.</summary>
    Approver,

    /// <summary>It asks for the code that the approver got by email.</summary>
    Code,
    TooMany,

    /// <summary>It was approved, and is on its way.</summary>
    Removing,

    /// <summary>The PC belongs to no company, so there is nobody to ask. An administrator of the PC may remove the program.</summary>
    Free,
}

public enum RemovalWord
{
    None,
    Refused,
    NotSent,
    TooMany,
}

/// <summary>What the uninstall window shows now.</summary>
public sealed record RemovalNews(RemovalStep Step, RemovalWord Word = RemovalWord.None, int? TriesLeft = null);

/// <summary>
/// The service's side of one open uninstall window (docs/device-messages.md, "Removing the program"). The
/// window runs with the rights of whoever opened it, so nothing is decided there. The site decides, and it
/// tells the company of each try.
/// </summary>
/// <param name="checkIn">Asks for a check-in now: the approver may also approve on the site.</param>
public sealed class RemovalTalk(IServerConnection server, AgentLoop loop, TimeProvider time, Action checkIn)
{
    private const int LongestId = 8;
    private const int LongestCode = 6;

    /// <summary>The code works for 10 minutes, and the approver can send another. After that nobody seems to be there.</summary>
    private static readonly TimeSpan WaitsFor = TimeSpan.FromMinutes(30);

    /// <summary>The same number for as long as the window is open: another User ID in it is the same removal.</summary>
    private readonly Guid _id = Guid.NewGuid();
    private RemovalNews _now = new(RemovalStep.Approver);
    private long _codeSince;

    public async Task<RemovalNews> AnswerAsync(RemovalAsk ask, CancellationToken cancel)
    {
        try
        {
            if (loop.Removal is null && loop.KeyInUse is { } key)
            {
                if (ask.Approver is { } approver)
                {
                    await RequestAsync(key, DigitsOf(approver, LongestId), cancel).ConfigureAwait(false);
                }
                else if (ask.Code is { } code && _now.Step == RemovalStep.Code)
                {
                    await EnterAsync(key, DigitsOf(code, LongestCode), cancel).ConfigureAwait(false);
                }
            }
        }
        catch (DeviceKeyRefusedException)
        {
            loop.KeyWasRefused();
        }
        catch (BatchRefusedException)
        {
            _now = _now with { Word = RemovalWord.Refused, TriesLeft = null };
        }

        if (loop.Removal is not null)
        {
            _now = new RemovalNews(RemovalStep.Removing);
        }
        else if (loop.KeyInUse is null)
        {
            _now = new RemovalNews(RemovalStep.Free);
        }
        else if (_now.Step == RemovalStep.Code && time.GetElapsedTime(_codeSince) < WaitsFor)
        {
            loop.AwaitApproval();
        }

        return _now;
    }

    private async Task RequestAsync(string key, string approver, CancellationToken cancel)
    {
        if (await AskTwiceAsync(key, new UninstallRequest(_id, approver), cancel).ConfigureAwait(false) is not { } reply)
        {
            var left = loop.NoteOfflineTry(approver);
            _now = left is null ? new RemovalNews(RemovalStep.TooMany, RemovalWord.TooMany) : new RemovalNews(RemovalStep.Approver, RemovalWord.Refused, left);
            return;
        }

        switch (reply.State)
        {
            case UninstallState.CodeSent or UninstallState.NotSent:
                _now = new RemovalNews(RemovalStep.Code, reply.State == UninstallState.NotSent ? RemovalWord.NotSent : RemovalWord.None);
                _codeSince = time.GetTimestamp();
                loop.AwaitApproval();
                checkIn();
                break;
            case UninstallState.TooMany:
                _now = new RemovalNews(RemovalStep.TooMany, RemovalWord.TooMany);
                break;
            case UninstallState.Approved:
                loop.Leave(reply.Id ?? _id);
                break;
            default:
                _now = new RemovalNews(RemovalStep.Approver, RemovalWord.Refused, reply.TriesLeft);
                break;
        }
    }

    /// <summary>The answer may have got lost. The same number again isn't another try. Null when the site can't be reached.</summary>
    private async Task<UninstallReply?> AskTwiceAsync(string key, UninstallRequest request, CancellationToken cancel)
    {
        for (var time = 1; time <= 2; time++)
        {
            try
            {
                return await server.UninstallRequestAsync(key, request, cancel).ConfigureAwait(false);
            }
            catch (ServerUnreachableException)
            {
                // Once more, then it counts as a try without internet.
            }
        }

        return null;
    }

    private async Task EnterAsync(string key, string code, CancellationToken cancel)
    {
        UninstallReply reply;
        try
        {
            reply = await server.UninstallCodeAsync(key, new UninstallCode(_id, code), cancel).ConfigureAwait(false);
        }
        catch (ServerUnreachableException)
        {
            _now = new RemovalNews(RemovalStep.Code, RemovalWord.Refused);
            return;
        }

        if (reply.State == UninstallState.Approved)
        {
            loop.Leave(_id);
            return;
        }

        _now = new RemovalNews(
            reply.CodeTriesLeft == 0 ? RemovalStep.Approver : RemovalStep.Code,
            reply.State == UninstallState.TooMany ? RemovalWord.TooMany : RemovalWord.Refused,
            reply.TriesLeft);
    }

    private static string DigitsOf(string typed, int longest) => new([.. typed.Where(char.IsAsciiDigit).Take(longest)]);
}

/// <summary>The words of the uninstall window (03-screens.md section 12).</summary>
public static class RemovalWords
{
    public const string Title = "Uninstall " + ServiceIdentity.DisplayName;
    public const string AskApprover = "Uninstalling needs approval from someone at your company.";
    public const string ApproverBox = "Approver's User ID (8 digits)";
    public const string SendCode = "Send code to approver";
    public const string AskCode = "We emailed a 6-digit code to the approver. Ask them for it.";
    public const string CodeBox = "Code from the approver";
    public const string Uninstall = "Approve and uninstall";
    public const string Refused = "Uninstall not approved.";
    public const string TooMany = "Too many tries from this computer. Try again in an hour. Every attempt has been reported to the company.";
    public const string NotSent = "The email couldn't be sent. The approver can send a new code from Uninstall requests, or approve there.";
    public const string Removing = "Approved. Uninstall is running.";
    public const string Removed = ServiceIdentity.DisplayName + " has been removed from this computer.";
    public const string NotRunning = ServiceIdentity.DisplayName + " isn't running now. Restart this computer and try again.";
    public const string NeedsApproval = AskApprover + " Open Windows Settings, Apps, " + ServiceIdentity.DisplayName + ", and choose Uninstall.";
    public const string Cancel = "Cancel";
    public const string Close = "Close";

    public static string For(RemovalNews news) => news.Word switch
    {
        RemovalWord.TooMany => TooMany,
        RemovalWord.NotSent => NotSent,
        RemovalWord.Refused => news.TriesLeft switch
        {
            null => Refused,
            1 => $"{Refused} 1 try left this hour.",
            { } left => $"{Refused} {left} tries left this hour.",
        },
        _ => string.Empty,
    };
}
