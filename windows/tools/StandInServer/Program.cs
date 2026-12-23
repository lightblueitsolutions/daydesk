// Stands in for the site on this PC only, for trials.
// Usage: StandInServer <port> <log file> [minutes the PC clock should look wrong by] [answers file]
// The answers file is read at each check-in: { "settings": { "version": 2, ... }, "commands": [ ... ] }. Without it
// the PC is Unassigned. Pictures and clips are kept in the folder "files" beside the log file.
using System.Globalization;
using System.Net;
using System.Text.Json.Nodes;

var port = int.Parse(args[0], CultureInfo.InvariantCulture);
var log = args[1];
var minutesOff = args.Length > 2 ? int.Parse(args[2], CultureInfo.InvariantCulture) : 0;
var answers = args.Length > 3 ? args[3] : null;
const string DemoKey = "demo-device-key-not-real";

var files = Directory.CreateDirectory(Path.Combine(Path.GetDirectoryName(Path.GetFullPath(log))!, "files")).FullName;
var done = new HashSet<string>();

using var listener = new HttpListener();
listener.Prefixes.Add($"http://localhost:{port}/");
listener.Start();
while (true)
{
    var context = await listener.GetContextAsync();
    if (context.Request.HttpMethod == "PUT")
    {
        await KeepFileAsync(context);
        continue;
    }

    using var reader = new StreamReader(context.Request.InputStream);
    var body = JsonNode.Parse(await reader.ReadToEndAsync());
    var path = context.Request.Url!.AbsolutePath;
    var allowed = path == "/api/device/enrol"
        ? (string?)body?["enrolmentCode"] == "DEMO-ENROL-CODE"
        : context.Request.Headers["Authorization"] == $"Bearer {DemoKey}";

    JsonNode reply = path switch
    {
        "/api/device/enrol" => new JsonObject { ["deviceKey"] = DemoKey },
        "/api/device/check-in" => new JsonObject
        {
            ["serverTime"] = DateTimeOffset.UtcNow.AddMinutes(-minutesOff).ToString("O"),
            ["settings"] = SettingsFor((int?)body?["settingsVersion"]),
            ["commands"] = Commands(),
        },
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
    await File.AppendAllTextAsync(log, line.ToJsonString() + "\n");

    context.Response.StatusCode = allowed ? 200 : 401;
    context.Response.ContentType = "application/json";
    await using var writer = new StreamWriter(context.Response.OutputStream);
    await writer.WriteAsync(allowed ? reply.ToJsonString() : "{}");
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
    await File.AppendAllTextAsync(log, line.ToJsonString() + "\n");
    context.Response.StatusCode = 200;
    context.Response.Close();
}

// As on the site: what has arrived isn't asked for again.
JsonArray Commands() =>
    answers is not null && File.Exists(answers) && JsonNode.Parse(File.ReadAllText(answers))!["commands"] is JsonArray all
        ? [.. all.Where(c => !done.Contains((string)c!["id"]!)).Select(c => c!.DeepClone())]
        : [];

JsonNode? SettingsFor(int? held)
{
    var settings = answers is not null && File.Exists(answers)
        ? JsonNode.Parse(File.ReadAllText(answers))!["settings"]!.DeepClone()
        : new JsonObject { ["version"] = 1, ["record"] = false };
    return (int?)settings["version"] == held ? null : settings;
}
