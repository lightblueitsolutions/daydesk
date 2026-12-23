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

    private static CheckInRequest CheckIn => new(0, "0.1.0", DateTimeOffset.UnixEpoch);

    private static HttpServerConnection Answering(HttpStatusCode status, string body) =>
        new(new Uri("https://stand-in.invalid"), new FixedAnswer(status, body));

    private sealed class FixedAnswer(HttpStatusCode status, string body) : HttpMessageHandler
    {
        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken) =>
            Task.FromResult(new HttpResponseMessage(status)
            {
                Content = new StringContent(body, Encoding.UTF8, "application/json"),
            });
    }
}
