using DayDesk.Agent.Core;
using DayDesk.Agent.Helper;
using Xunit;
using static DayDesk.Agent.Tests.WindowsPartsTests;

namespace DayDesk.Agent.Tests;

/// <summary>M7: the uninstall window shows what the service says, and nothing more.</summary>
public sealed class UninstallWindowTests
{
    private readonly List<RemovalAsk> _asked = [];
    private RemovalNews? _says = new(RemovalStep.Approver);
    private bool _isGone;

    private UninstallWindow New(Look? look = null, float scale = 1f)
    {
        var window = new UninstallWindow(
            ask =>
            {
                _asked.Add(ask);
                return Task.FromResult(_says);
            },
            () => _isGone, look ?? Look.Light, scale);
        window.Show();
        Application.DoEvents();
        return window;
    }

    private static string[] Shown(UninstallWindow window) =>
        [.. Everything(window).Where(c => c.Visible && c is Label or Button && c.Text.Length > 0).Select(c => c.Text)];

    private static TextBox Box(UninstallWindow window) => Everything(window).OfType<TextBox>().Single(b => b.Visible);

    private static void Press(UninstallWindow window, string button)
    {
        window.Controls.OfType<Button>().Single(b => b.Visible && b.Text == button).PerformClick();
        Application.DoEvents();
    }

    [Theory]
    [InlineData("light", 1f)]
    [InlineData("dark", 1.25f)]
    public void Each_step_shows_its_own_words_and_box(string name, float scale)
    {
        OnScreenThread(() =>
        {
            using var window = New(name == "light" ? Look.Light : Look.Dark, scale);
            Assert.Equal([RemovalWords.AskApprover, RemovalWords.ApproverBox, RemovalWords.Cancel, RemovalWords.SendCode], Shown(window));
            Save(window, $"uninstall-approver-{name}.png");

            Box(window).Text = "40999999";
            _says = new RemovalNews(RemovalStep.Approver, RemovalWord.Refused, TriesLeft: 4);
            Press(window, RemovalWords.SendCode);
            Assert.Contains(new RemovalAsk(Approver: "40999999"), _asked);
            Assert.Contains("Uninstall not approved. 4 tries left this hour.", Shown(window));
            Assert.Equal("40999999", Box(window).Text);
            Save(window, $"uninstall-refused-{name}.png");

            _says = new RemovalNews(RemovalStep.Code);
            Press(window, RemovalWords.SendCode);
            Assert.Equal([RemovalWords.AskCode, RemovalWords.CodeBox, RemovalWords.Cancel, RemovalWords.Uninstall], Shown(window));
            Assert.Empty(Box(window).Text);
            Save(window, $"uninstall-code-{name}.png");

            Box(window).Text = "271604";
            _says = new RemovalNews(RemovalStep.TooMany, RemovalWord.TooMany);
            Press(window, RemovalWords.Uninstall);
            Assert.Contains(new RemovalAsk(Code: "271604"), _asked);
            Assert.Equal([RemovalWords.Refused, RemovalWords.TooMany, RemovalWords.Close], Shown(window));
            Save(window, $"uninstall-too-many-{name}.png");
            Assert.All(Everything(window), c => Assert.True(!c.Visible || c.Parent!.ClientRectangle.Contains(c.Bounds), c.Text));
        });
    }

    [Fact]
    public void A_press_while_a_question_is_on_its_way_is_not_lost()
    {
        OnScreenThread(() =>
        {
            var slow = new TaskCompletionSource<RemovalNews?>();
            using var window = new UninstallWindow(
                ask =>
                {
                    _asked.Add(ask);
                    return _asked.Count == 1 ? slow.Task : Task.FromResult(_says);
                },
                () => false, Look.Light, 1f);
            window.Show();
            _ = window.AskAsync(new RemovalAsk());
            Box(window).Text = "40128338";
            Press(window, RemovalWords.SendCode);
            _says = new RemovalNews(RemovalStep.Code);
            slow.SetResult(new RemovalNews(RemovalStep.Approver));
            Application.DoEvents();
            Assert.Contains(new RemovalAsk(Approver: "40128338"), _asked);
            Assert.Contains(RemovalWords.AskCode, Shown(window));
        });
    }

    [Fact]
    public void A_screen_reader_hears_of_the_step_that_is_shown_and_of_no_other()
    {
        OnScreenThread(() =>
        {
            using var window = New();
            Assert.Contains(RemovalWords.ApproverBox, window.AccessibleDescription, StringComparison.Ordinal);
            Assert.DoesNotContain(RemovalWords.CodeBox, window.AccessibleDescription, StringComparison.Ordinal);
            _says = new RemovalNews(RemovalStep.Code, RemovalWord.Refused, TriesLeft: 2);
            Press(window, RemovalWords.SendCode);
            Assert.DoesNotContain(RemovalWords.ApproverBox, window.AccessibleDescription, StringComparison.Ordinal);
            var refusal = Everything(window).OfType<Label>().Single(l => l.Text.StartsWith(RemovalWords.Refused, StringComparison.Ordinal));
            Assert.Equal(System.Windows.Forms.Automation.AutomationLiveSetting.Assertive, refusal.LiveSetting);
        });
    }

    [Theory]
    [InlineData(null, "https://site.example", true)]
    [InlineData("key", null, true)]
    [InlineData("key", "http://localhost:5080", true)]
    [InlineData("key", "http://localhost:5080/", true)]
    [InlineData("key", "http://localhost:5081", false)]
    [InlineData("key", "https://site.example", false)]
    public void A_pc_of_a_company_stays_with_its_site(string? key, string? to, bool may) =>
        Assert.Equal(may, Installer.MayMove(key, "http://localhost:5080", to));

    /// <summary>A terminal that stands in the folder must not stop a removal halfway.</summary>
    [Fact]
    public void What_someone_has_open_does_not_stop_the_clearing()
    {
        var folder = Directory.CreateTempSubdirectory("daydesk-clear-").FullName;
        var inside = Directory.CreateDirectory(Path.Combine(folder, "waiting")).FullName;
        File.WriteAllText(Path.Combine(inside, "a.part"), "x");
        File.WriteAllText(Path.Combine(folder, "state.dat"), "x");
        var before = Environment.CurrentDirectory;
        Environment.CurrentDirectory = inside;
        try
        {
            Installer.Clear(folder);
            Assert.Empty(Directory.EnumerateFiles(folder, "*", SearchOption.AllDirectories));
        }
        finally
        {
            Environment.CurrentDirectory = before;
        }

        Installer.Clear(folder);
        Assert.False(Directory.Exists(folder));
        Installer.Clear(folder);
    }

    /// <summary>The approver may approve on the site while the window is open.</summary>
    [Fact]
    public void It_follows_the_service_until_the_program_has_gone()
    {
        OnScreenThread(() =>
        {
            using var window = New();
            _says = new RemovalNews(RemovalStep.Removing);
            _ = window.AskAsync(new RemovalAsk());
            Assert.Contains(RemovalWords.Removing, Shown(window));

            // The service has gone, and the files go in a moment.
            _says = null;
            _ = window.AskAsync(new RemovalAsk());
            Assert.True(window.Visible);
            _isGone = true;
            _ = window.AskAsync(new RemovalAsk());
            Assert.Equal((false, UninstallEnd.Removed), (window.Visible, window.End));
        });
    }

    [Fact]
    public void A_service_that_does_not_answer_is_not_an_approval()
    {
        OnScreenThread(() =>
        {
            using var window = New();
            (_says, _isGone) = (null, false);
            Press(window, RemovalWords.SendCode);
            Assert.Contains(RemovalWords.NotRunning, Shown(window));
            Press(window, RemovalWords.Cancel);
            Assert.Equal((false, UninstallEnd.Closed), (window.Visible, window.End));
        });
    }

    [Fact]
    public void Of_a_pc_that_belongs_to_no_company_it_asks_nothing()
    {
        OnScreenThread(() =>
        {
            using var window = New();
            _says = new RemovalNews(RemovalStep.Free);
            _ = window.AskAsync(new RemovalAsk());
            Assert.Equal((false, UninstallEnd.Free), (window.Visible, window.End));
        });
    }

    [Fact]
    public async Task The_window_reaches_the_service_over_its_pipe()
    {
        using var stop = new CancellationTokenSource();
        var server = new HttpServerConnection(new Uri("http://localhost:9"));
        var loop = new AgentLoop(server, FileStore.Open(Path.GetTempPath()), TimeProvider.System, new PcFacts("PC", "10", "0", "1"), "");
        var serving = RemovalPipe.ServeAsync(() => new RemovalTalk(server, loop, TimeProvider.System, () => { }), stop.Token);
        for (var i = 0; i < 6; i++)
        {
            await using var pipe = await RemovalPipe.ConnectAsync(TimeSpan.FromSeconds(10), toService: false);
            var frames = new Frames(pipe!);
            await frames.WriteAsync(new RemovalAsk(), TestContext.Current.CancellationToken);
            Assert.Equal(RemovalStep.Free, (await frames.ReadAsync<RemovalNews>(TestContext.Current.CancellationToken))!.Step);
        }

        // This test isn't a service, and what isn't one may only want to hear the code.
        Assert.Null(await RemovalPipe.ConnectAsync(TimeSpan.FromSeconds(10)));
        await stop.CancelAsync();
        await serving;
        server.Dispose();
    }
}
