using DayDesk.Agent.Core;
using DayDesk.Agent.Helper;
using Xunit;
using static DayDesk.Agent.Tests.WindowsPartsTests;

namespace DayDesk.Agent.Tests;

/// <summary>M16 and M19, by the real Windows: an alert with its dispute, the idle question, and the pace of input.</summary>
public sealed partial class TalkWindowsTests
{
    private static readonly AlertOrder LateStart = new(Guid.NewGuid(), "Late start", "first activity 09:58, shift starts 09:30.");
    private static readonly IdleOrder Away = new(Guid.NewGuid(), "14m", "10:52–11:06");

    [Theory]
    [InlineData("light", 1f)]
    [InlineData("dark", 1.25f)]
    public void An_alert_says_what_it_is_and_takes_a_dispute(string name, float scale)
    {
        OnScreenThread(() =>
        {
            var sent = new List<string>();
            using var window = new AlertWindow(LateStart, sent.Add, LookOf(name), scale);
            window.Show();
            Application.DoEvents();
            Assert.Equal("Alert on your account", window.Text);
            Assert.Equal(
                ["Late start · first activity 09:58, shift starts 09:30.", "If this is wrong, tell your manager why. They accept or reject it.",
                    "For example: I was at the bank for the company deposit.", "Close", "Send dispute"],
                Shown(window));
            AssertAllInside(window);
            Save(window, $"alert-{name}.png");

            var box = Everything(window).OfType<TextBox>().Single();
            Assert.True(box.Multiline);
            box.Text = " no ";
            Press(window, "Send dispute");
            Assert.Contains("Write at least a few words.", Shown(window));
            Assert.DoesNotContain("For example: I was at the bank for the company deposit.", Shown(window));
            Assert.Empty(sent);
            AssertAllInside(window);
            Save(window, $"alert-too-short-{name}.png");

            box.Text = "I was at the bank for the company deposit.";
            Press(window, "Send dispute");
            Assert.Equal(["I was at the bank for the company deposit."], sent);
            Assert.Contains("Sending…", Shown(window));
            Press(window, "Send dispute");
            Assert.Single(sent);

            window.Render(DisputeState.Waits);
            Assert.Equal([AlertWords.Waits, "OK"], Shown(window));
            window.Render(DisputeState.Refused);
            Assert.Equal(["This alert was disputed already. See My alerts on the site.", "OK"], Shown(window));
            AssertAllInside(window);
            window.Render(DisputeState.Sent);
            Assert.Equal(["Dispute sent to your manager", "OK"], Shown(window));
            Save(window, $"alert-sent-{name}.png");
            Press(window, "OK");
            Assert.True(window.IsDisposed);
        });
    }

    [Theory]
    [InlineData("light", 1f)]
    [InlineData("dark", 1.25f)]
    public void The_idle_question_takes_one_answer_and_a_note(string name, float scale)
    {
        OnScreenThread(() =>
        {
            var said = new List<IdleNews>();
            using var window = new IdleWindow(Away, said.Add, LookOf(name), scale);
            window.Show();
            Application.DoEvents();
            Assert.Equal("Welcome back", window.Text);
            Assert.Equal(
                ["You were away 14m (10:52–11:06). What were you doing?", "Meeting", "Phone call", "Break", "Away from desk for work", "Add a note (optional)", "Skip", "Save"],
                Shown(window));
            AssertAllInside(window);
            Save(window, $"idle-{name}.png");
            Assert.False(window.IsTouched);

            Press(window, "Save");
            Assert.Contains("Pick what you were doing", Shown(window));
            Assert.Empty(said);

            Chip(window, "Break").PerformClick();
            Chip(window, "Meeting").PerformClick();
            Assert.True(window.IsTouched);
            Assert.All(Chips(window), c => Assert.False(string.IsNullOrEmpty(c.AccessibilityObject.DefaultAction)));
            Assert.Equal(["Meeting"], Chips(window).Where(c => c.AccessibilityObject.State.HasFlag(AccessibleStates.Checked)).Select(c => c.Text));
            Everything(window).OfType<TextBox>().Single().Text = "Weekly stock review";
            Application.DoEvents();
            Assert.DoesNotContain("Pick what you were doing", Shown(window));
            AssertAllInside(window);
            Save(window, $"idle-meeting-{name}.png");

            Press(window, "Save");
            Assert.Equal([new IdleNews(Away.Id, IdleAnswer.Meeting, "Weekly stock review")], said);
            Assert.Equal(["Saved as \"Meeting\". Your manager sees it beside the idle time.", "OK"], Shown(window));
            Save(window, $"idle-saved-{name}.png");
            Press(window, "OK");
            Assert.True(window.IsDisposed);
            Assert.Single(said);
        });
    }

    [Fact]
    public void Skipping_or_closing_the_question_says_so_once()
    {
        OnScreenThread(() =>
        {
            foreach (var close in new Action<IdleWindow>[] { w => Press(w, "Skip"), w => w.Close() })
            {
                var said = new List<IdleNews>();
                var window = new IdleWindow(Away, said.Add, Look.Light, 1);
                window.Show();
                Application.DoEvents();
                close(window);
                Assert.Equal([new IdleNews(Away.Id)], said);
            }
        });
    }

    [Fact]
    public void One_window_at_a_time_and_none_in_Background_mode()
    {
        OnScreenThread(() =>
        {
            var (alerts, answers) = (new List<AlertNews>(), new List<IdleNews>());
            using var talk = new Talk(alerts.Add, answers.Add);
            var orders = new TalkOrders(LateStart, null, Away);
            talk.Follow(orders, mayTalk: true);
            talk.Follow(orders with { }, mayTalk: true);

            // Whoever comes back is asked first. The alert is not on the screen yet, and the service isn't told that it is.
            Assert.Single(Application.OpenForms.OfType<IdleWindow>());
            Assert.Empty(alerts);

            // Another account came to the front, or the screen locked. The window waits.
            talk.Follow(null, mayTalk: true);
            Assert.Single(Application.OpenForms.OfType<IdleWindow>());
            var newer = Away with { Id = Guid.NewGuid(), Took = "20m" };
            talk.Follow(orders with { Idle = newer }, mayTalk: true);
            var question = Assert.Single(Application.OpenForms.OfType<IdleWindow>());
            Assert.Contains(Shown(question), t => t.StartsWith("You were away 20m", StringComparison.Ordinal));
            Assert.Empty(answers);

            // One that somebody is answering stays.
            Chip(question, "Break").PerformClick();
            talk.Follow(orders with { Idle = Away with { Id = Guid.NewGuid() } }, mayTalk: true);
            Assert.False(question.IsDisposed);
            Press(question, "Skip");
            Press(Assert.Single(Application.OpenForms.OfType<IdleWindow>()), "Skip");
            Assert.Equal(2, answers.Count);

            var alert = Assert.Single(Application.OpenForms.OfType<AlertWindow>());
            Assert.Equal([new AlertNews(LateStart.Id)], alerts);
            talk.Follow(new TalkOrders(Alert: LateStart), mayTalk: true);
            Assert.False(alert.IsDisposed);
            Everything(alert).OfType<TextBox>().Single().Text = "I was at the bank.";
            Press(alert, "Send dispute");
            Assert.Equal(new AlertNews(LateStart.Id, "I was at the bank."), alerts[^1]);
            talk.Follow(new TalkOrders(Answer: new DisputeAnswer(LateStart.Id, DisputeState.Sent)), mayTalk: true);
            Assert.Contains("Dispute sent to your manager", Shown(alert));

            talk.Follow(null, mayTalk: false);
            Assert.True(alert.IsDisposed);
            talk.Follow(orders with { Alert = LateStart with { Id = Guid.NewGuid() }, Idle = newer with { Id = Guid.NewGuid() } }, mayTalk: false);
            Assert.Empty(Application.OpenForms.Cast<Form>());
        });
    }

    [Fact]
    public void Each_move_click_and_key_reaches_the_watch_for_too_regular_input()
    {
        OnScreenThread(() =>
        {
            var told = new List<SteadyNews>();
            var watch = new SteadyWatch(told.Add, () => []);
            using var input = new InputCounter(watch);
            for (var second = 0; second <= 1860; second += 10)
            {
                input.Count(Mouse(x: 3), TimeSpan.FromSeconds(second));
                watch.Look(TimeSpan.FromSeconds(second + 1), "Notepad");
            }

            Assert.Equal((SteadyKind.Moves, 10.0, "Notepad"), Assert.Single(told) is var one ? (one.Input, one.Gap, one.App) : default);

            // Shift types nothing, and still is a hand.
            input.Count(Key(42, 0x10), TimeSpan.FromSeconds(1865));
            Assert.Equal(1860, told[^1].Took.TotalSeconds);
            told.Clear();
            for (var second = 1870; second <= 3730; second += 2)
            {
                input.Count(Mouse(buttons: 1), TimeSpan.FromSeconds(second));
                input.Count(Mouse(buttons: 2), TimeSpan.FromSeconds(second + 0.05));
                watch.Look(TimeSpan.FromSeconds(second + 1), "Notepad");
            }

            Assert.Equal(SteadyKind.Clicks, told[0].Input);
        });

        static byte[] Key(ushort place, ushort key)
        {
            var message = new byte[128];
            message[0] = 1;
            BitConverter.TryWriteBytes(message.AsSpan(24), place);
            BitConverter.TryWriteBytes(message.AsSpan(30), key);
            return message;
        }

        static byte[] Mouse(ushort buttons = 0, int x = 0)
        {
            var message = new byte[128];
            BitConverter.TryWriteBytes(message.AsSpan(28), buttons);
            BitConverter.TryWriteBytes(message.AsSpan(36), x);
            return message;
        }
    }

    /// <summary>As a small program does that moves the mouse to keep a PC awake.</summary>
    [Fact]
    public void Windows_tells_the_pace_of_real_moves_exactly_enough()
    {
        OnScreenThread(() =>
        {
            var told = new List<SteadyNews>();
            var watch = new SteadyWatch(told.Add, () => ["Mouse Jiggler"], TimeSpan.FromSeconds(12));
            using var input = new InputCounter(watch) { IsOn = true };
            Assert.True(input.IsOn);
            var hand = Task.Run(() =>
            {
                var clock = System.Diagnostics.Stopwatch.StartNew();
                for (var move = 0; move < 10; move++)
                {
                    while (clock.Elapsed < TimeSpan.FromSeconds(1.5 * move))
                    {
                        Thread.Sleep(5);
                    }

                    Nudge(1, move % 2 == 0 ? 5 : -5, 0, 0, 0);
                }
            });
            for (var look = 1; !hand.IsCompleted; look++)
            {
                Application.DoEvents();

                // Now and then this thread is busy, and what Windows says waits to be read.
                Thread.Sleep(look % 100 == 0 ? 900 : 20);
            }

            Application.DoEvents();
            watch.Look(InputCounter.Now(), "Notepad");
            watch.End(InputCounter.Now());
            Assert.NotEmpty(told);
            Assert.InRange(told[^1].Gap, 1.4, 1.6);
            Assert.InRange(told[^1].Took.TotalSeconds, 12, 14.5);
            Assert.Equal((SteadyKind.Moves, "Notepad", "Mouse Jiggler"), (told[^1].Input, told[^1].App, told[^1].Tool));
        });
    }

    [System.Runtime.InteropServices.LibraryImport("user32.dll", EntryPoint = "mouse_event")]
    private static partial void Nudge(uint what, int x, int y, int data, nint extra);

    [Fact]
    public void The_running_programs_are_named_as_people_know_them() =>
        Assert.Contains(new Front().Running(), name => name.Contains("dotnet", StringComparison.OrdinalIgnoreCase) || name.Contains("DayDesk.Agent.Tests", StringComparison.OrdinalIgnoreCase));

    [Theory]
    [InlineData(225, true)]
    [InlineData(226, true)]
    [InlineData(1260, true)]
    [InlineData(4551, true)]
    [InlineData(5, false)]
    [InlineData(2, false)]
    public void Only_an_antivirus_or_a_policy_is_called_blocked(int code, bool isHeldBack) =>
        Assert.Equal(isHeldBack, HelperProcess.IsHeldBack(new System.ComponentModel.Win32Exception(code)));

    private static Look LookOf(string name) => name == "light" ? Look.Light : Look.Dark;

    private static IEnumerable<Button> Chips(Form window) => Everything(window).OfType<ConsoleChip>();

    private static Button Chip(Form window, string text) => Chips(window).Single(c => c.Text == text);

    private static string[] Shown(Form window) =>
        [.. Everything(window).Where(c => c is Label or Button && c.Visible && c.Text.Length > 0).Select(c => c.Text)];

    private static void AssertAllInside(Form window) =>
        Assert.All(Everything(window), c => Assert.True(!c.Visible || c.Parent!.ClientRectangle.Contains(c.Bounds), c.Text));

    private static void Press(Form window, string button)
    {
        window.Controls.OfType<Button>().Single(b => b.Visible && b.Text == button).PerformClick();
        Application.DoEvents();
    }
}
