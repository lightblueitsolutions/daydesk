using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;

namespace DayDesk.Agent.Core;

/// <summary>Talks to the upload entrance, the only door the program can use.</summary>
public sealed class HttpServerConnection : IServerConnection, IDisposable
{
    private readonly HttpClient _http;

    public HttpServerConnection(Uri server, HttpMessageHandler? handler = null)
    {
        // Plain http is accepted only for a stand-in server on this same PC.
        if (server.Scheme != Uri.UriSchemeHttps && !server.IsLoopback)
        {
            throw new ArgumentException("The server address must start with https.", nameof(server));
        }

        _http = new HttpClient(handler ?? new SocketsHttpHandler { AllowAutoRedirect = false })
        {
            BaseAddress = server,
            Timeout = TimeSpan.FromSeconds(30),
        };
    }

    public async Task<EnrolReply> EnrolAsync(EnrolRequest request, CancellationToken cancel) =>
        await PostAsync<EnrolReply>("api/device/enrol", null, request, cancel).ConfigureAwait(false);

    public async Task<CheckInReply> CheckInAsync(string deviceKey, CheckInRequest request, CancellationToken cancel) =>
        await PostAsync<CheckInReply>("api/device/check-in", deviceKey, request, cancel).ConfigureAwait(false);

    public async Task<UploadReply> UploadAsync(string deviceKey, UploadBatch batch, CancellationToken cancel) =>
        await PostAsync<UploadReply>("api/device/upload-batch", deviceKey, batch, cancel).ConfigureAwait(false);

    public void Dispose() => _http.Dispose();

    private async Task<T> PostAsync<T>(string path, string? key, object body, CancellationToken cancel)
    {
        using var message = new HttpRequestMessage(HttpMethod.Post, path)
        {
            Content = JsonContent.Create(body, body.GetType(), options: Wire.Json),
        };
        if (key is not null)
        {
            message.Headers.Authorization = new AuthenticationHeaderValue("Bearer", key);
        }

        try
        {
            using var reply = await _http.SendAsync(message, cancel).ConfigureAwait(false);
            if (reply.StatusCode is HttpStatusCode.Unauthorized)
            {
                throw key is null ? new ServerRefusedException("expired") : new DeviceKeyRefusedException();
            }

            if (body is UploadBatch && reply.StatusCode is HttpStatusCode.BadRequest
                or HttpStatusCode.RequestEntityTooLarge or HttpStatusCode.UnprocessableEntity)
            {
                throw new BatchRefusedException();
            }

            if (reply.StatusCode is HttpStatusCode.TooManyRequests)
            {
                throw new ServerBusyException();
            }

            reply.EnsureSuccessStatusCode();
            return await reply.Content.ReadFromJsonAsync<T>(Wire.Json, cancel).ConfigureAwait(false)
                ?? throw new JsonException("Empty reply.");
        }
        catch (Exception problem) when (problem is HttpRequestException or JsonException
            || (problem is TaskCanceledException && !cancel.IsCancellationRequested))
        {
            throw new ServerUnreachableException("The server could not be reached.", problem);
        }
    }
}
