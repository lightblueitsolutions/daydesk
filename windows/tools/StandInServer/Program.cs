// Stands in for the site on this PC only, for trials.
// Usage: StandInServer <port> <log file> [minutes the PC clock should look wrong by] [answers file]
// The answers file is read at each check-in: { "settings": { "version": 2, ... } }. Without it the PC is Unassigned.
using System.Globalization;
using System.Net;
using System.Text.Json.Nodes;

var port = int.Parse(args[0], CultureInfo.InvariantCulture);
var log = args[1];
var minutesOff = args.Length > 2 ? int.Parse(args[2], CultureInfo.InvariantCulture) : 0;
var answers = args.Length > 3 ? args[3] : null;
const string DemoKey = "demo-device-key-not-real";

using var listener = new HttpListener();
listener.Prefixes.Add($"http://localhost:{port}/");
listener.Start();
while (true)
{
    var context = await listener.GetContextAsync();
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
        },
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

JsonNode? SettingsFor(int? held)
{
    var settings = answers is not null && File.Exists(answers)
        ? JsonNode.Parse(File.ReadAllText(answers))!["settings"]!.DeepClone()
        : new JsonObject { ["version"] = 1, ["record"] = false };
    return (int?)settings["version"] == held ? null : settings;
}
