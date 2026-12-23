using System.Text.Json;
using System.Text.Json.Serialization;

namespace DayDesk.Agent.Core;

/// <summary>How messages are written, on the way to the site and between the program's own parts.</summary>
public static class Wire
{
    public static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web)
    {
        Converters = { new JsonStringEnumConverter(JsonNamingPolicy.SnakeCaseLower) },
        // Hindi or Arabic would take six bytes for a letter otherwise. Nothing here ends up inside a web page.
        Encoder = System.Text.Encodings.Web.JavaScriptEncoder.UnsafeRelaxedJsonEscaping,
        DefaultIgnoreCondition = JsonIgnoreCondition.WhenWritingNull,
    };
}
