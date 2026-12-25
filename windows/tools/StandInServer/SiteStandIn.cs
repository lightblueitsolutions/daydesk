using System.Net;
using System.Text.Json.Nodes;

namespace StandInServer;

/// <summary>
/// Serves the pages of windows/kit/site, on which the PC tests change settings as a person does, and hands those
/// settings on to the device.
/// </summary>
internal sealed class SiteStandIn(string folder)
{
    /// <summary>The person of this computer on those pages.</summary>
    private const string Person = "Anjali Thomas";

    private readonly Lock _gate = new();
    private readonly string _file = Path.Combine(folder, "kept.json");

    // As earlier tests left it: 1 minute, and rules that are on. Afterwards those are off, and "Idle after" is 5.
    private readonly JsonObject _kept = File.Exists(Path.Combine(folder, "kept.json")) ? JsonNode.Parse(File.ReadAllText(Path.Combine(folder, "kept.json")))!.AsObject() : new()
    {
        ["changes"] = 0,
        ["company"] = "Demo Exports",
        ["computer"] = Environment.MachineName,
        ["mode"] = new JsonObject(),
        ["idle"] = 1,
        ["rules"] = new JsonObject { ["Test Block"] = true, ["Test Warning"] = false, ["Test word"] = true, ["Somebody's own rule"] = true },
    };

    public async Task<bool> HandleAsync(HttpListenerContext context, Func<JsonObject, Task> write)
    {
        var path = context.Request.Url!.AbsolutePath;
        if (path == "/stand-in/site")
        {
            if (context.Request.HttpMethod == "POST")
            {
                using var reader = new StreamReader(context.Request.InputStream);
                var changes = JsonNode.Parse(await reader.ReadToEndAsync())!.AsObject();
                Keep(changes);
                await write(new JsonObject { ["at"] = DateTime.UtcNow.ToString("O"), ["path"] = path, ["allowed"] = true, ["body"] = changes });
            }

            string kept;
            lock (_gate)
            {
                kept = _kept.ToJsonString();
            }

            await SendAsync(context, "application/json", System.Text.Encoding.UTF8.GetBytes(kept));
            return true;
        }

        if (context.Request.HttpMethod != "GET" || !Directory.Exists(folder) || path == "/blocked" || path.StartsWith("/programs/", StringComparison.Ordinal))
        {
            return false;
        }

        // Any other address is one of its pages, which finds out by itself what to show.
        var file = path.StartsWith("/assets/", StringComparison.Ordinal) ? Path.Combine(folder, "assets", Path.GetFileName(path)) : Path.Combine(folder, "index.html");
        var type = Path.GetExtension(file) switch
        {
            ".js" => "text/javascript",
            ".css" => "text/css",
            ".html" => "text/html; charset=utf-8",
            _ => "application/octet-stream",
        };
        await SendAsync(context, type, await File.ReadAllBytesAsync(file));
        return true;
    }

    /// <summary>What was chosen on the pages comes before what the trial says.</summary>
    public void Change(JsonNode settings)
    {
        lock (_gate)
        {
            var changes = (int)_kept["changes"]!;
            if (changes == 0 || settings["otherAccounts"] is not { } account)
            {
                return;
            }

            settings["version"] = (int)settings["version"]! + (changes * 1000);
            settings["idleAfterMinutes"] = (int)_kept["idle"]!;
            if ((string?)_kept["mode"]![Person] is { } mode)
            {
                var isInteractive = mode == "interactive";
                account["mode"] = mode;
                account["privateTime"] = isInteractive;
                settings["clipboard"] = isInteractive;
            }
        }
    }

    private void Keep(JsonObject changes)
    {
        lock (_gate)
        {
            _kept["changes"] = (int)_kept["changes"]! + 1;
            foreach (var (name, value) in changes)
            {
                if (value is JsonObject several)
                {
                    foreach (var (key, one) in several)
                    {
                        _kept[name]![key] = one?.DeepClone();
                    }
                }
                else
                {
                    _kept[name] = value?.DeepClone();
                }
            }

            File.WriteAllText(_file, _kept.ToJsonString());
        }
    }

    private static async Task SendAsync(HttpListenerContext context, string type, byte[] content)
    {
        context.Response.ContentType = type;
        context.Response.ContentLength64 = content.Length;
        await context.Response.OutputStream.WriteAsync(content);
        context.Response.Close();
    }
}
