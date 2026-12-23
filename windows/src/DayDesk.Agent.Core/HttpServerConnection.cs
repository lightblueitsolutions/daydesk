using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Net.Sockets;
using System.Text.Json;

namespace DayDesk.Agent.Core;

/// <summary>Talks to the upload entrance, the only door the program can use.</summary>
public sealed class HttpServerConnection : IServerConnection, IDisposable
{
    /// <summary>Sending a clip over a slow line takes a while. It may, as long as it goes on.</summary>
    private static readonly TimeSpan LongestHalt = TimeSpan.FromMinutes(2);

    private readonly HttpClient _http;

    /// <summary>For the file store. It never carries the device key.</summary>
    private readonly HttpClient _files;
    private readonly bool _isStandIn;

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
        _files = new HttpClient(handler ?? new SocketsHttpHandler { AllowAutoRedirect = false }) { Timeout = Timeout.InfiniteTimeSpan };
        _isStandIn = server.IsLoopback;
    }

    public async Task<EnrolReply> EnrolAsync(EnrolRequest request, CancellationToken cancel) =>
        await PostAsync<EnrolReply>("api/device/enrol", null, request, cancel).ConfigureAwait(false);

    public async Task<CheckInReply> CheckInAsync(string deviceKey, CheckInRequest request, CancellationToken cancel) =>
        await PostAsync<CheckInReply>("api/device/check-in", deviceKey, request, cancel).ConfigureAwait(false);

    public async Task<UploadReply> UploadAsync(string deviceKey, UploadBatch batch, CancellationToken cancel) =>
        await PostAsync<UploadReply>("api/device/upload-batch", deviceKey, batch, cancel).ConfigureAwait(false);

    public async Task<LinkReply> UploadLinkAsync(string deviceKey, UploadLinkRequest request, CancellationToken cancel) =>
        await PostAsync<LinkReply>("api/device/upload-link", deviceKey, request, cancel).ConfigureAwait(false);

    public async Task<LinkReply> ClipLinkAsync(string deviceKey, ClipLinkRequest request, CancellationToken cancel) =>
        await PostAsync<LinkReply>("api/device/clip-link", deviceKey, request, cancel).ConfigureAwait(false);

    public async Task<LinkReply> PageLinkAsync(string deviceKey, PageLinkRequest request, CancellationToken cancel) =>
        await PostAsync<LinkReply>("api/device/page-link", deviceKey, request, cancel).ConfigureAwait(false);

    public async Task<MediaDoneReply> MediaDoneAsync(string deviceKey, MediaDoneRequest request, CancellationToken cancel) =>
        await PostAsync<MediaDoneReply>("api/device/media-done", deviceKey, request, cancel).ConfigureAwait(false);

    public async Task<LiveReply> LiveAnswerAsync(string deviceKey, LiveAnswer answer, CancellationToken cancel) =>
        await PostAsync<LiveReply>("api/device/live-answer", deviceKey, answer, cancel).ConfigureAwait(false);

    public async Task<LivePicturesReply> LivePicturesAsync(string deviceKey, LivePicturesRequest request, CancellationToken cancel) =>
        await PostAsync<LivePicturesReply>("api/device/live-pictures", deviceKey, request, cancel).ConfigureAwait(false);

    public async Task<UninstallReply> UninstallRequestAsync(string deviceKey, UninstallRequest request, CancellationToken cancel) =>
        await PostAsync<UninstallReply>("api/device/uninstall-request", deviceKey, request, cancel).ConfigureAwait(false);

    public async Task<UninstallReply> UninstallCodeAsync(string deviceKey, UninstallCode code, CancellationToken cancel) =>
        await PostAsync<UninstallReply>("api/device/uninstall-code", deviceKey, code, cancel).ConfigureAwait(false);

    public async Task<UninstallDoneReply> UninstallDoneAsync(string deviceKey, UninstallDone done, CancellationToken cancel) =>
        await PostAsync<UninstallDoneReply>("api/device/uninstall-done", deviceKey, done, cancel).ConfigureAwait(false);

    public async Task<PutAnswer> PutAsync(string link, string type, Stream file, CancellationToken cancel)
    {
        if (!Uri.TryCreate(link, UriKind.Absolute, out var place) || (place.Scheme != Uri.UriSchemeHttps && !(_isStandIn && place.IsLoopback)))
        {
            return PutAnswer.Failed;
        }

        using var patience = CancellationTokenSource.CreateLinkedTokenSource(cancel);
        patience.CancelAfter(LongestHalt);
        var watched = new WatchedStream(file, () => patience.CancelAfter(LongestHalt));
        using var message = new HttpRequestMessage(HttpMethod.Put, place) { Content = new StreamContent(watched) };
        message.Content.Headers.ContentType = new MediaTypeHeaderValue(type);
        message.Content.Headers.ContentLength = file.Length;
        try
        {
            using var reply = await _files.SendAsync(message, patience.Token).ConfigureAwait(false);
            return reply.IsSuccessStatusCode ? PutAnswer.Saved
                : reply.StatusCode is HttpStatusCode.Forbidden ? PutAnswer.Refused
                : PutAnswer.Failed;
        }
        catch (Exception problem) when (problem is HttpRequestException or IOException
            || (problem is OperationCanceledException && !cancel.IsCancellationRequested))
        {
            return PutAnswer.Failed;
        }
    }

    public void Dispose()
    {
        _http.Dispose();
        _files.Dispose();
    }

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

            if (body is UploadBatch or UploadLinkRequest or ClipLinkRequest or PageLinkRequest or MediaDoneRequest or LiveAnswer or LivePicturesRequest
                    or UninstallRequest or UninstallCode && reply.StatusCode is HttpStatusCode.BadRequest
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
            throw new ServerUnreachableException("The server could not be reached.", problem) { IsHeldBack = IsHeldBack(problem) };
        }
    }

    /// <summary>Windows says "access denied" to a program that its firewall doesn't let out, and to no other.</summary>
    public static bool IsHeldBack(Exception? problem) =>
        problem is SocketException { SocketErrorCode: SocketError.AccessDenied } || (problem?.InnerException is { } inner && IsHeldBack(inner));

    /// <summary>Says each time when the next part of the file is fetched.</summary>
    private sealed class WatchedStream(Stream file, Action goesOn) : Stream
    {
        public override bool CanRead => true;

        public override bool CanSeek => false;

        public override bool CanWrite => false;

        public override long Length => file.Length;

        public override long Position { get => file.Position; set => throw new NotSupportedException(); }

        public override int Read(byte[] buffer, int offset, int count)
        {
            goesOn();
            return file.Read(buffer, offset, count);
        }

        public override ValueTask<int> ReadAsync(Memory<byte> buffer, CancellationToken cancellationToken = default)
        {
            goesOn();
            return file.ReadAsync(buffer, cancellationToken);
        }

        public override void Flush()
        {
        }

        public override long Seek(long offset, SeekOrigin origin) => throw new NotSupportedException();

        public override void SetLength(long value) => throw new NotSupportedException();

        public override void Write(byte[] buffer, int offset, int count) => throw new NotSupportedException();
    }
}
