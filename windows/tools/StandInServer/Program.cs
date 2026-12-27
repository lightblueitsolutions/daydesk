// Stands in for the site on this PC only, for trials.
// Usage: StandInServer <port> <log file> [minutes the PC clock should look wrong by] [answers file]
// The answers file is read at each check-in: { "settings": { "version": 2, ... }, "commands": [ ... ] }. Without it
// the PC is Unassigned. Pictures and clips are kept in the folder "files" beside the log file.
// A newer version of the program stands in the folder "programs" beside the log file, such as 0.2.0.exe. With
// "silentFor": "0.2.0" in the answers file, that version gets no answer to its check-ins.
// The site's own pages for the PC tests (windows/kit/site) stand in the folder "site" beside the log file.
// The page /viewer watches the PC live, as the site's page does. What it saw stands in the log as /viewer/said.
using System.Globalization;
using System.Net;
using System.Text.Json.Nodes;
using StandInServer;

var port = int.Parse(args[0], CultureInfo.InvariantCulture);
var log = args[1];
var minutesOff = args.Length > 2 ? int.Parse(args[2], CultureInfo.InvariantCulture) : 0;
var answers = args.Length > 3 ? args[3] : null;
const string DemoKey = "demo-device-key-not-real";

var files = Directory.CreateDirectory(Path.Combine(Path.GetDirectoryName(Path.GetFullPath(log))!, "files")).FullName;
var programs = Path.Combine(Path.GetDirectoryName(files)!, "programs");
var done = new HashSet<string>();

var writing = new SemaphoreSlim(1, 1);
var live = new LiveStandIn(port);
var removal = new RemovalStandIn();
var site = new SiteStandIn(Path.Combine(Path.GetDirectoryName(files)!, "site"));

using var listener = new HttpListener();
listener.Prefixes.Add($"http://localhost:{port}/");
// "localhost" can be reached over IPv6 as well. Whoever has to come over IPv4 uses this one.
listener.Prefixes.Add($"http://127.0.0.1:{port}/");
listener.Start();
while (true)
{
    var next = await listener.GetContextAsync();
    _ = Task.Run(() => AnswerAsync(next));
}

async Task AnswerAsync(HttpListenerContext context)
{
    if (context.Request.HttpMethod == "PUT")
    {
        await KeepFileAsync(context);
        return;
    }

    if (await live.HandleAsync(context, WriteAsync) || await site.HandleAsync(context, WriteAsync))
    {
        return;
    }

    if (context.Request.Url!.AbsolutePath == "/stand-in/approve")
    {
        removal.Approve();
        await live.WakeAsync();
        context.Response.Close();
        return;
    }

    if (context.Request.Url!.AbsolutePath.StartsWith("/programs/", StringComparison.Ordinal))
    {
        await SendProgramAsync(context);
        return;
    }

    if (context.Request.Url!.AbsolutePath == "/blocked")
    {
        // A page as the site's own, for the tab of a blocked site.
        context.Response.ContentType = "text/html; charset=utf-8";
        await using var page = new StreamWriter(context.Response.OutputStream);
        await page.WriteAsync("<title>Site blocked</title><h1>This site is blocked by your company.</h1>");
        return;
    }

    using var reader = new StreamReader(context.Request.InputStream);
    var body = JsonNode.Parse(await reader.ReadToEndAsync());
    var path = context.Request.Url!.AbsolutePath;
    var allowed = path == "/api/device/enrol"
        ? (string?)body?["enrolmentCode"] == "DEMO-ENROL-CODE"
        : context.Request.Headers["Authorization"] == $"Bearer {DemoKey}" && !removal.HasLeft;

    JsonNode reply = path switch
    {
        "/api/device/enrol" => new JsonObject { ["deviceKey"] = DemoKey },
        "/api/device/check-in" => new JsonObject
        {
            ["serverTime"] = DateTimeOffset.UtcNow.AddMinutes(-minutesOff).ToString("O"),
            ["settings"] = SettingsFor((int?)body?["settingsVersion"]),
            ["commands"] = Commands((string?)body?["programVersion"]),
            ["wakeChannel"] = LiveStandIn.Channel,
            ["wakeAddress"] = live.WakeAddress,
            ["profileVersion"] = Answers()?["judge"]?["version"]?.DeepClone(),
        },
        "/api/device/judge" => Judge(body!),
        "/api/device/live-answer" => live.Take(body!),
        "/api/device/live-pictures" => live.PlacesFor(body!),
        "/api/device/uninstall-request" when allowed => removal.Request(body!),
        "/api/device/uninstall-code" when allowed => removal.Enter(body!),
        "/api/device/uninstall-done" when allowed => removal.Goodbye(),
        "/api/device/upload-link" => new JsonObject
        {
            ["done"] = false,
            ["type"] = "image/webp",
            ["picture"] = $"http://localhost:{port}/files/{IdIn(body)}.webp",
            ["small"] = $"http://localhost:{port}/files/{IdIn(body)}-small.webp",
        },
        "/api/device/clip-link" => new JsonObject
        {
            ["done"] = false,
            ["type"] = "video/mp4",
            ["clip"] = $"http://localhost:{port}/files/{IdIn(body)}.mp4",
        },
        "/api/device/page-link" => new JsonObject
        {
            ["done"] = false,
            ["type"] = "image/webp",
            ["picture"] = $"http://localhost:{port}/files/{IdIn(body)}.webp",
        },
        "/api/device/update-link" => new JsonObject
        {
            ["file"] = $"http://localhost:{port}/programs/{Version.Parse((string)body!["version"]!)}.exe",
            ["bytes"] = new FileInfo(Path.Combine(programs, $"{Version.Parse((string)body!["version"]!)}.exe")).Length,
        },
        "/api/device/media-done" => new JsonObject { ["saved"] = done.Add(IdIn(body)) || true },
        _ => new JsonObject { ["accepted"] = true },
    };

    var line = new JsonObject
    {
        ["at"] = DateTime.UtcNow.ToString("O"),
        ["path"] = path,
        ["allowed"] = allowed,
        ["body"] = body,
    };
    await WriteAsync(line);

    if (path == "/api/device/check-in" && (string?)Answers()?["silentFor"] is { } silent && silent == (string?)body?["programVersion"])
    {
        context.Response.StatusCode = 503;
        context.Response.Close();
        return;
    }

    context.Response.StatusCode = allowed ? 200 : 401;
    context.Response.ContentType = "application/json";
    await using var writer = new StreamWriter(context.Response.OutputStream);
    await writer.WriteAsync(allowed ? reply.ToJsonString() : "{}");
}

async Task WriteAsync(JsonObject line)
{
    await writing.WaitAsync();
    try
    {
        await File.AppendAllTextAsync(log, line.ToJsonString() + "\n");
    }
    finally
    {
        writing.Release();
    }
}

static string IdIn(JsonNode? body) => Guid.Parse((string)body!["id"]!).ToString();

// Like the file store: it knows nothing of the device key, and must never be shown it.
async Task KeepFileAsync(HttpListenerContext context)
{
    var name = Path.GetFileName(context.Request.Url!.AbsolutePath);
    await using (var file = File.Create(Path.Combine(files, name)))
    {
        await context.Request.InputStream.CopyToAsync(file);
    }

    var line = new JsonObject
    {
        ["at"] = DateTime.UtcNow.ToString("O"),
        ["path"] = "/files",
        ["allowed"] = true,
        ["name"] = name,
        ["type"] = context.Request.ContentType,
        ["bytes"] = new FileInfo(Path.Combine(files, name)).Length,
        ["showedTheKey"] = context.Request.Headers["Authorization"] is not null,
    };
    await WriteAsync(line);
    context.Response.StatusCode = 200;
    context.Response.Close();
}

// As on the site: what has arrived isn't asked for again.
JsonArray Commands(string? programVersion)
{
    JsonArray commands = Answers()?["commands"] is JsonArray all
        ? [.. all.Where(c => (string?)c!["name"] == "update" ? (string?)c["version"] != programVersion : !done.Contains((string)c!["id"]!)).Select(c => c!.DeepClone())]
        : [];
    foreach (var command in new[] { live.Command(), removal.Command() })
    {
        if (command is not null)
        {
            commands.Add(command);
        }
    }

    return commands;
}

JsonNode? Answers() => answers is not null && File.Exists(answers) ? JsonNode.Parse(File.ReadAllText(answers)) : null;

// As the site does: only what is held back has an answer, and a site is without its www.
JsonObject Judge(JsonNode body)
{
    static string Key(JsonNode? of) => of?["site"] is { } site
        ? "site " + (((string)site!).StartsWith("www.", StringComparison.Ordinal) ? ((string)site!)[4..] : (string)site!) : $"app {of?["app"]}".ToUpperInvariant();
    var asked = body["items"]!.AsArray().Select(Key).ToHashSet();
    var said = Answers()?["judge"];
    return new JsonObject
    {
        ["version"] = (string?)said?["version"] ?? string.Empty,
        ["answers"] = new JsonArray([.. (said?["answers"]?.AsArray() ?? []).Where(a => asked.Contains(Key(a))).Select(a => a!.DeepClone())]),
    };
}

JsonNode? SettingsFor(int? held)
{
    var settings = Answers() is { } told
        ? told["settings"]!.DeepClone()
        : new JsonObject { ["version"] = 1, ["record"] = false };
    site.Change(settings);
    return (int?)settings["version"] == held ? null : settings;
}

// As the file store does, also from the middle of a file.
async Task SendProgramAsync(HttpListenerContext context)
{
    await using var file = File.OpenRead(Path.Combine(programs, Path.GetFileName(context.Request.Url!.AbsolutePath)));
    if (context.Request.Headers["Range"] is { } range)
    {
        file.Position = long.Parse(range["bytes=".Length..].TrimEnd('-'), CultureInfo.InvariantCulture);
        context.Response.StatusCode = 206;
    }

    await WriteAsync(new JsonObject
    {
        ["at"] = DateTime.UtcNow.ToString("O"),
        ["path"] = "/programs",
        ["allowed"] = true,
        ["from"] = file.Position,
        ["showedTheKey"] = context.Request.Headers["Authorization"] is not null,
    });
    context.Response.ContentLength64 = file.Length - file.Position;
    await file.CopyToAsync(context.Response.OutputStream);
    context.Response.Close();
}
