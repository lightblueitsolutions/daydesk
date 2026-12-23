using System.Net;
using System.Text;
using DayDesk.Agent.Core;
using Xunit;

namespace DayDesk.Agent.Tests;

public sealed class ConnectionTests
{
    [Fact]
    public void Plain_http_is_refused_unless_the_server_is_this_pc()
    {
        Assert.Throws<ArgumentException>(() => new HttpServerConnection(new Uri("http://monitor.daydesk.in")));
        new HttpServerConnection(new Uri("http://localhost:5080")).Dispose();
    }

    [Fact]
    public async Task A_refused_key_and_a_refused_code_are_told_apart()
    {
        using var server = Answering(HttpStatusCode.Unauthorized, "{}");

        await Assert.ThrowsAsync<DeviceKeyRefusedException>(() => server.CheckInAsync("k", CheckIn, CancellationToken.None));
        await Assert.ThrowsAsync<ServerRefusedException>(
            () => server.EnrolAsync(new EnrolRequest(Guid.NewGuid(), "c", "p", "w", "v"), CancellationToken.None));
    }

    [Theory]
    [InlineData(HttpStatusCode.InternalServerError, "{}")]
    [InlineData(HttpStatusCode.OK, "<html>hotel sign-in page</html>")]
    public async Task A_broken_or_unexpected_answer_counts_as_offline(HttpStatusCode status, string body)
    {
        using var server = Answering(status, body);

        await Assert.ThrowsAsync<ServerUnreachableException>(() => server.CheckInAsync("k", CheckIn, CancellationToken.None));
    }

    /// <summary>The site will never take it, so it isn't a try without internet, and it isn't sent again and again.</summary>
    [Fact]
    public async Task A_refused_removal_is_an_answer()
    {
        using var server = Answering(HttpStatusCode.BadRequest, "{}");

        await Assert.ThrowsAsync<BatchRefusedException>(() => server.UninstallRequestAsync("k", new UninstallRequest(Guid.Empty, ""), CancellationToken.None));
        await Assert.ThrowsAsync<BatchRefusedException>(() => server.UninstallCodeAsync("k", new UninstallCode(Guid.Empty, ""), CancellationToken.None));
    }

    [Theory]
    [InlineData(HttpStatusCode.OK, PutAnswer.Saved)]
    [InlineData(HttpStatusCode.Forbidden, PutAnswer.Refused)]
    [InlineData(HttpStatusCode.ServiceUnavailable, PutAnswer.Failed)]
    public async Task The_file_store_is_never_shown_the_key_and_its_answer_says_what_to_do(HttpStatusCode status, PutAnswer expected)
    {
        var answer = new FixedAnswer(status, "{}");
        using var server = new HttpServerConnection(new Uri("https://stand-in.invalid"), answer);
        using var file = new MemoryStream(new byte[100_000]);

        Assert.Equal(expected, await server.PutAsync("https://files.invalid/x", "image/webp", file, CancellationToken.None));
        Assert.Equal((null, 100_000, "image/webp"), (answer.Key, answer.Length, answer.Type));
        Assert.Equal(PutAnswer.Failed, await server.PutAsync("http://files.invalid/x", "image/webp", file, CancellationToken.None));
    }

    private static CheckInRequest CheckIn => new(0, "0.1.0", DateTimeOffset.UnixEpoch);

    private static HttpServerConnection Answering(HttpStatusCode status, string body) =>
        new(new Uri("https://stand-in.invalid"), new FixedAnswer(status, body));

    private sealed class FixedAnswer(HttpStatusCode status, string body) : HttpMessageHandler
    {
        public string? Key { get; private set; }

        public string? Type { get; private set; }

        public int Length { get; private set; }

        protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
        {
            Key = request.Headers.Authorization?.ToString();
            Type = request.Content?.Headers.ContentType?.ToString();
            Length = (await (request.Content?.ReadAsByteArrayAsync(cancellationToken) ?? Task.FromResult<byte[]>([]))).Length;
            return new HttpResponseMessage(status) { Content = new StringContent(body, Encoding.UTF8, "application/json") };
        }
    }
}
