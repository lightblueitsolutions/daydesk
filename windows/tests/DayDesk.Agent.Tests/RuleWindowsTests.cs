using DayDesk.Agent.Core;
using DayDesk.Agent.Helper;
using Xunit;
using static DayDesk.Agent.Tests.WindowsPartsTests;

namespace DayDesk.Agent.Tests;

/// <summary>M17 and M18, by the real Windows: the warning of a rule, the window about a blocked app, and time zones.</summary>
public sealed class RuleWindowsTests
{
    [Theory]
    [InlineData("light", 1f)]
    [InlineData("dark", 1.25f)]
    public void A_warning_says_what_is_not_allowed_and_asks_why_it_is_for_work(string name, float scale)
    {
        OnScreenThread(() =>
        {
            var reasons = new List<string>();
            using var window = new WarnWindow("youtube.com", reasons.Add, LookOf(name), scale);
            window.Show();
            Application.DoEvents();
            Assert.Equal("DayDesk · Heads up", window.Text);
            Assert.Equal(["youtube.com isn't allowed here at this time under your company's rules.", "This is for work", "OK, closing it"], Shown(window));
            Save(window, $"warning-{name}.png");

            var bottom = window.Bottom;
            Press(window, "This is for work");
            Assert.True(window.IsAsking);
            Assert.Equal("Why is this for work?", window.Text);
            Assert.Equivalent(new[] { "Reason", "Your manager sees this beside the alert.", "Cancel", "Send" }, Shown(window), strict: true);
            Assert.Equal(bottom, window.Bottom);
            Save(window, $"warning-reason-{name}.png");

            var box = Everything(window).OfType<TextBox>().Single();
            box.Text = "  ";
            Press(window, "Send");
            Assert.Contains("Write a short reason.", Shown(window));
            Assert.Empty(reasons);
            Assert.Equal(bottom, window.Bottom);
            Save(window, $"warning-no-reason-{name}.png");

            box.Text = " For the buyer ";
            Assert.All(Everything(window), c => Assert.True(!c.Visible || c.Parent!.ClientRectangle.Contains(c.Bounds), c.Text));
            Press(window, "Send");
            Assert.Equal(["For the buyer"], reasons);
            Assert.True(window.IsDisposed);
        });
    }

    [Fact]
    public void A_box_has_the_keyboard_also_when_its_window_comes_to_the_front_later()
    {
        OnScreenThread(() =>
        {
            using var window = new Form();
            using var first = new Button();
            using var box = new ConsoleBox(Look.Light, "Reason", longest: 200, isProse: true);
            window.Controls.Add(first);
            window.Controls.Add(box);
            box.TakeKeyboard();
            window.Show();
            Application.DoEvents();
            Assert.Same(Everything(window).OfType<TextBox>().Single(), window.ActiveControl);
        });
    }

    [Fact]
    public void Closing_a_warning_or_its_question_gives_no_answer()
    {
        OnScreenThread(() =>
        {
            foreach (var buttons in new[] { new[] { "OK, closing it" }, ["This is for work", "Cancel"] })
            {
                var window = new WarnWindow(what: null, _ => Assert.Fail("Nobody gave a reason."), Look.Light, 1);
                window.Show();
                Application.DoEvents();
                Assert.Contains("This isn't allowed here at this time under your company's rules.", Shown(window));
                Array.ForEach(buttons, b => Press(window, b));
                Assert.True(window.IsDisposed);
            }
        });
    }

    [Fact]
    public void The_same_warning_shows_once_and_a_new_one_waits_while_someone_is_writing()
    {
        OnScreenThread(() =>
        {
            var answers = new List<WarnAnswer>();
            using var notes = NotesOf(answers.Add);
            var (first, second) = (new WarnOrder(Guid.NewGuid(), "youtube.com"), new WarnOrder(Guid.NewGuid(), "x.com"));
            notes.Follow(first, mayShow: true);
            notes.Follow(first with { }, mayShow: true);
            Press(Open(), "This is for work");
            notes.Follow(second, mayShow: true);
            notes.Follow(null, mayShow: true);
            var writing = Open();
            Assert.True(writing.IsAsking);
            Everything(writing).OfType<TextBox>().Single().Text = "For the buyer";
            Press(writing, "Send");
            Assert.Equal([new WarnAnswer(first.Fire, "For the buyer")], answers);
            Assert.Contains("x.com isn't allowed here at this time under your company's rules.", Shown(Open()));
            notes.Follow(first with { Fire = Guid.NewGuid() }, mayShow: true);
            Assert.Contains("youtube.com isn't allowed here at this time under your company's rules.", Shown(Open()));
            Press(Open(), "OK, closing it");
            Assert.Empty(Application.OpenForms.OfType<WarnWindow>());

            static WarnWindow Open() => Assert.Single(Application.OpenForms.OfType<WarnWindow>());
        });
    }

    [Fact]
    public void Nothing_stays_open_when_the_account_changes_to_Background_mode()
    {
        OnScreenThread(() =>
        {
            using var notes = NotesOf(_ => { });
            notes.Follow(new WarnOrder(Guid.NewGuid(), "youtube.com"), mayShow: true);
            notes.AppIsBlocked("Steam");
            Assert.Equal(2, Application.OpenForms.Count);
            notes.Follow(null, mayShow: false);
            Assert.Empty(Application.OpenForms.OfType<Form>());
        });
    }

    [Theory]
    [InlineData("light", 1f)]
    [InlineData("dark", 1.25f)]
    public void The_window_about_a_blocked_app_says_who_closed_it(string name, float scale)
    {
        OnScreenThread(() =>
        {
            using var window = new AppBlockedWindow("Steam", LookOf(name), scale);
            window.Show();
            Application.DoEvents();
            Assert.Equal(
                ["This app is blocked by your company.", "DayDesk runs on this computer for your company, and asked Steam to close.", "If you need it for your work, ask your manager.", "OK"],
                Shown(window));
            Save(window, $"app-blocked-{name}.png");
            Press(window, "OK");
            Assert.True(window.IsDisposed);
        });
    }

    // ---- "Not on your profile"

    [Theory]
    [InlineData("light", 1f)]
    [InlineData("dark", 1.25f)]
    public void What_is_not_on_the_profile_can_be_asked_for_or_closed(string name, float scale)
    {
        OnScreenThread(() =>
        {
            var asked = new List<string?>();
            var order = new AskOrder(Guid.NewGuid(), new ProfileName("youtube.com", IsSite: true), WasClosed: false, IsShared: false);
            using var window = new ProfileWindow(order, "Demo Exports Private Limited", asked.Add, () => Assert.Fail("Nobody closed it."), LookOf(name), scale);
            window.Show();
            Application.DoEvents();
            Assert.Equal("Not on your profile", window.Text);
            Assert.Equivalent(
                new[] { "youtube.com isn't on your productivity profile at Demo Exports Private Limited.", "Why do you need it? (optional)", "Ask for it", "Close it" },
                Shown(window), strict: true);
            Assert.All(Everything(window), c => Assert.True(!c.Visible || c.Parent!.ClientRectangle.Contains(c.Bounds), c.Text));
            Save(window, $"profile-{name}.png");
            Everything(window).OfType<TextBox>().Single().Text = " For the buyer ";
            Assert.True(window.IsAsking);
            Press(window, "Ask for it");
            Assert.Equal(["For the buyer"], asked);
            Assert.True(window.IsDisposed);

            // On a computer that several people share, and closed already.
            using var closed = new ProfileWindow(
                order with { What = new ProfileName("Solitaire"), WasClosed = true, IsShared = true }, "Demo Exports Private Limited", asked.Add, () => { }, LookOf(name), scale);
            closed.Show();
            Application.DoEvents();
            Assert.Equal("Not on the profile", closed.Text);
            Assert.Equivalent(
                new[]
                {
                    "Solitaire isn't on the productivity profile of this computer at Demo Exports Private Limited.",
                    "It was closed, because your company allows only what is on the profile.", "Why do you need it? (optional)", "Ask for it", "OK",
                },
                Shown(closed), strict: true);
            Save(closed, $"profile-closed-{name}.png");
            Press(closed, "Ask for it");
            Assert.Null(asked[^1]);
        });
    }

    [Fact]
    public void The_window_about_the_profile_comes_once_until_the_app_was_closed_and_Close_it_closes_it()
    {
        OnScreenThread(() =>
        {
            var (answers, closed) = (new List<WarnAnswer>(), new List<ProfileName>());
            HashSet<long> open = [1, 2];
            var answered = new AnsweredNames(TimeProvider.System, open.Contains);
            var (app, site) = (new ProfileName("Stamp Album"), new ProfileName("shop.example", IsSite: true));
            answered.See(app, 1);
            answered.See(site, 2);
            using var notes = new RuleNotes(answers.Add, closed.Add, answered);
            var first = Follow(app);
            notes.Follow(first with { }, "Demo Exports Private Limited", isInteractive: true, isPrivate: false);
            Press(Open(), "Ask for it");
            Assert.Equal([new WarnAnswer(first.Fire, null, Ask: true)], answers);
            Follow(app);
            Assert.Empty(Windows());
            open.Remove(1);
            Follow(app);
            Press(Open(), "Close it");
            Assert.Equal([app], closed);

            // A tab that was closed and comes again is a new visit.
            Follow(site);
            Press(Open(), "Close it");
            Follow(site);
            Press(Open(), "Close it");
            Assert.Equal([app, site, site], closed);

            // It was closed by the program. That is told each time, and "OK" closes nothing.
            Follow(site, wasClosed: true);
            Press(Open(), "OK");
            Follow(site, wasClosed: true);
            Press(Open(), "OK");
            Assert.Equal(3, closed.Count);
            Assert.Single(answers);

            AskOrder Follow(ProfileName what, bool wasClosed = false)
            {
                var order = new AskOrder(Guid.NewGuid(), what, wasClosed, IsShared: false);
                notes.Follow(order, "Demo Exports Private Limited", isInteractive: true, isPrivate: false);
                return order;
            }
        });
    }

    [Fact]
    public void The_window_about_the_profile_waits_for_who_writes_and_goes_in_Private_time_and_in_Background_mode()
    {
        OnScreenThread(() =>
        {
            using var notes = NotesOf(_ => { });
            var (app, site) = (new AskOrder(Guid.NewGuid(), new ProfileName("Stamp Album"), false, false), new AskOrder(Guid.NewGuid(), new ProfileName("shop.example", IsSite: true), true, false));
            notes.Follow(app, null, isInteractive: true, isPrivate: false);
            Everything(Open()).OfType<TextBox>().Single().Text = "x";
            notes.Follow(site, null, isInteractive: true, isPrivate: false);
            notes.Follow(null, null, isInteractive: true, isPrivate: false);
            Assert.Equal(app, Open().Order);
            Press(Open(), "Ask for it");
            Assert.Equal(site, Open().Order);
            Assert.Contains("shop.example isn't on your productivity profile.", Shown(Open()));
            notes.Follow(null, null, isInteractive: false, isPrivate: false);
            Assert.Empty(Windows());

            var shared = app with { Fire = Guid.NewGuid(), IsShared = true, WasClosed = true };
            notes.Follow(app with { Fire = Guid.NewGuid(), WasClosed = true }, null, isInteractive: false, isPrivate: false);
            Assert.Empty(Windows());
            notes.Follow(shared, null, isInteractive: false, isPrivate: false);
            // As the program does with each new order. There is no warning in Background mode, and this window stays.
            notes.Follow(null, mayShow: false);
            notes.Follow(null, null, isInteractive: false, isPrivate: false);
            Assert.Equal(shared, Open().Order);
            notes.Follow(null, null, isInteractive: false, isPrivate: true);
            Assert.Empty(Windows());
            notes.Follow(shared with { Fire = Guid.NewGuid() }, null, isInteractive: false, isPrivate: true);
            Assert.Empty(Windows());

            // The same firing once more, because it was closed again within a minute.
            notes.Follow(shared, null, isInteractive: false, isPrivate: false);
            Assert.Empty(Windows());
            notes.Follow(shared with { Again = 1 }, null, isInteractive: false, isPrivate: false);
            Assert.Equal(1, Open().Order.Again);

            // One waits, and a third one comes after the box was left empty: only one window is ever there.
            var box = Everything(Open()).OfType<TextBox>().Single();
            box.Text = "x";
            notes.Follow(shared with { Fire = Guid.NewGuid(), What = new ProfileName("Second") }, null, isInteractive: false, isPrivate: false);
            box.Text = "";
            notes.Follow(shared with { Fire = Guid.NewGuid(), What = new ProfileName("Third") }, null, isInteractive: false, isPrivate: false);
            Assert.Equal("Third", Open().Order.What.Name);
        });
    }

    private static List<ProfileWindow> Windows() => [.. Application.OpenForms.OfType<ProfileWindow>()];

    private static ProfileWindow Open() => Assert.Single(Windows());

    private static RuleNotes NotesOf(Action<WarnAnswer> answer) => new(answer, _ => { }, new AnsweredNames(TimeProvider.System, _ => true));

    [Theory]
    [InlineData("Asia/Kolkata", 330)]
    [InlineData("Asia/Dubai", 240)]
    [InlineData("Etc/UTC", 0)]
    public void The_hours_of_a_rule_are_those_of_the_company(string name, int minutes) =>
        Assert.Equal(TimeSpan.FromMinutes(minutes), TimeZones.Of(name)?.BaseUtcOffset);

    [Fact]
    public void A_zone_that_nobody_knows_is_none() => Assert.Null(TimeZones.Of("Nowhere/At all"));

    private static Look LookOf(string name) => name == "light" ? Look.Light : Look.Dark;

    private static string[] Shown(Form window) =>
        [.. Everything(window).Where(c => c is Label or Button && c.Text.Length > 0).Select(c => c.Text)];

    private static void Press(Form window, string button)
    {
        window.Controls.OfType<Button>().Single(b => b.Visible && b.Text == button).PerformClick();
        Application.DoEvents();
    }
}
