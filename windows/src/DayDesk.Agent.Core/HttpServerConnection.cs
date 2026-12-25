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

    public async Task<JudgeReply> JudgeAsync(string deviceKey, JudgeRequest request, CancellationToken cancel) =>
        await PostAsync<JudgeReply>("api/device/judge", deviceKey, request, cancel).ConfigureAwait(false);

    public async Task<LivePicturesReply> LivePicturesAsync(string deviceKey, LivePicturesRequest request, CancellationToken cancel) =>
        await PostAsync<LivePicturesReply>("api/device/live-pictures", deviceKey, request, cancel).ConfigureAwait(false);

    public async Task<UninstallReply> UninstallRequestAsync(string deviceKey, UninstallRequest request, CancellationToken cancel) =>
        await PostAsync<UninstallReply>("api/device/uninstall-request", deviceKey, request, cancel).ConfigureAwait(false);

    public async Task<UninstallReply> UninstallCodeAsync(string deviceKey, UninstallCode code, CancellationToken cancel) =>
        await PostAsync<UninstallReply>("api/device/uninstall-code", deviceKey, code, cancel).ConfigureAwait(false);

    public async Task<UninstallDoneReply> UninstallDoneAsync(string deviceKey, UninstallDone done, CancellationToken cancel) =>
        await PostAsync<UninstallDoneReply>("api/device/uninstall-done", deviceKey, done, cancel).ConfigureAwait(false);

    public async Task<UpdateLinkReply> UpdateLinkAsync(string deviceKey, UpdateLinkRequest request, CancellationToken cancel) =>
        await PostAsync<UpdateLinkReply>("api/device/update-link", deviceKey, request, cancel).ConfigureAwait(false);

    public async Task<bool> FetchAsync(string link, string path, long bytes, CancellationToken cancel)
    {
        if (PlaceOf(link) is not { } place)
        {
            return false;
        }

        var file = new FileStream(path, FileMode.OpenOrCreate, FileAccess.Write, FileShare.Read);
        await using (file.ConfigureAwait(false))
        {
            using var patience = CancellationTokenSource.CreateLinkedTokenSource(cancel);
            patience.CancelAfter(LongestHalt);
            using var message = new HttpRequestMessage(HttpMethod.Get, place);
            if (file.Length > 0)
            {
                message.Headers.Range = new RangeHeaderValue(file.Length, null);
            }

            try
            {
                using var reply = await _files.SendAsync(message, HttpCompletionOption.ResponseHeadersRead, patience.Token).ConfigureAwait(false);
                if (!reply.IsSuccessStatusCode)
                {
                    return false;
                }

                if (reply.StatusCode is not HttpStatusCode.PartialContent)
                {
                    file.SetLength(0);
                }

                file.Position = file.Length;
                var content = await reply.Content.ReadAsStreamAsync(patience.Token).ConfigureAwait(false);
                await using (content.ConfigureAwait(false))
                {
                    var piece = new byte[81_920];
                    while (await NextAsync(content, piece, patience.Token).ConfigureAwait(false) is > 0 and var length)
                    {
                        if (file.Position + length > bytes)
                        {
                            return false;
                        }

                        patience.CancelAfter(LongestHalt);
                        await file.WriteAsync(piece.AsMemory(0, length), cancel).ConfigureAwait(false);
                    }
                }

                return file.Position == bytes;
            }
            catch (Exception problem) when (problem is HttpRequestException
                || (problem is OperationCanceledException && !cancel.IsCancellationRequested))
            {
                return false;
            }
        }
    }

    /// <summary>A line that breaks off is told apart from a disk that can't take more.</summary>
    private static async Task<int> NextAsync(Stream content, byte[] piece, CancellationToken cancel)
    {
        try
        {
            return await content.ReadAsync(piece, cancel).ConfigureAwait(false);
        }
        catch (IOException problem)
        {
            throw new HttpRequestException("The file broke off.", problem);
        }
    }

    public async Task<PutAnswer> PutAsync(string link, string type, Stream file, CancellationToken cancel)
    {
        if (PlaceOf(link) is not { } place)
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

    /// <summary>Null for an address that isn't safe. A stand-in on this same PC may have one without https.</summary>
    private Uri? PlaceOf(string link) =>
        Uri.TryCreate(link, UriKind.Absolute, out var place)
            && (place.Scheme == Uri.UriSchemeHttps || (_isStandIn && place.IsLoopback && place.Scheme == Uri.UriSchemeHttp)) ? place : null;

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
                    or UninstallRequest or UninstallCode or UpdateLinkRequest or JudgeRequest && reply.StatusCode is HttpStatusCode.BadRequest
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
