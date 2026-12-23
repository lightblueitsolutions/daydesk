using System.Text.Json.Nodes;

namespace StandInServer;

/// <summary>
/// Answers as the site does when someone wants to remove the program. User ID 40128338 may approve, and the code is
/// always 271604. A trial that is over approves at /stand-in/approve, as an approver does on the site.
/// </summary>
internal sealed class RemovalStandIn
{
    private const string Approver = "40128338";
    private const string Code = "271604";
    private const int Most = 5;

    private readonly Lock _gate = new();
    private int _tries;
    private int _wrongCodes;
    private string? _codeFor;
    private string? _approved;

    /// <summary>The key works no more after the goodbye.</summary>
    public bool HasLeft { get; private set; }

    public void Approve()
    {
        lock (_gate)
        {
            _approved ??= Guid.NewGuid().ToString();
        }
    }

    public JsonNode? Command()
    {
        lock (_gate)
        {
            return _approved is null ? null : new JsonObject { ["name"] = "uninstall", ["id"] = _approved };
        }
    }

    public JsonNode Request(JsonNode asked)
    {
        lock (_gate)
        {
            if ((bool?)asked["offline"] == true)
            {
                return new JsonObject { ["state"] = "refused" };
            }

            if (++_tries > Most)
            {
                return new JsonObject { ["state"] = "too_many", ["waitSeconds"] = 3600 };
            }

            if ((string?)asked["approver"] != Approver)
            {
                return new JsonObject { ["state"] = "refused", ["triesLeft"] = Most - _tries };
            }

            (_codeFor, _wrongCodes) = ((string?)asked["id"], 0);
            return new JsonObject { ["state"] = "code_sent", ["triesLeft"] = Most - _tries };
        }
    }

    public JsonNode Enter(JsonNode entered)
    {
        lock (_gate)
        {
            if (_codeFor is not null && (string?)entered["id"] == _codeFor && (string?)entered["code"] == Code)
            {
                _approved = _codeFor;
                return new JsonObject { ["state"] = "approved" };
            }

            _wrongCodes++;
            _tries++;
            return _tries > Most
                ? new JsonObject { ["state"] = "too_many", ["waitSeconds"] = 3600 }
                : new JsonObject { ["state"] = "refused", ["triesLeft"] = Most - _tries, ["codeTriesLeft"] = Math.Max(0, 3 - _wrongCodes) };
        }
    }

    public JsonNode Goodbye()
    {
        HasLeft = true;
        return new JsonObject { ["done"] = true };
    }
}
