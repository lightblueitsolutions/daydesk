using System.Text.Json;
using System.Text.Json.Serialization;

namespace DayDesk.Agent.Core;

/// <summary>How messages are written, on the way to the site and between the program's own parts.</summary>
public static class Wire
{
    public static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web)
    {
        Converters = { new JsonStringEnumConverter(JsonNamingPolicy.SnakeCaseLower) },
        DefaultIgnoreCondition = JsonIgnoreCondition.WhenWritingNull,
    };
}
