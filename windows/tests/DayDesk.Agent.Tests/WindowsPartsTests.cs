using System.Diagnostics;
using System.Drawing;
using System.Globalization;
using System.Runtime.InteropServices;
using System.Text.RegularExpressions;
using System.Windows.Forms;
using DayDesk.Agent.Core;
using DayDesk.Agent.Helper;
using Microsoft.Win32;
using Xunit;

namespace DayDesk.Agent.Tests;

/// <summary>M2: the notice as it looks, and what the program reads from Windows.</summary>
public sealed class WindowsPartsTests
{
    private const string Company = "Demo Exports Private Limited";

    [Theory]
    [InlineData("light", 1f, false)]
    [InlineData("dark", 1f, false)]
    [InlineData("light", 1.25f, true)]
    [InlineData("light", 1f, false, true)]
    public void The_notice_shows_all_its_words_and_no_button_but_the_one(string name, float scale, bool ownPc, bool privateToo = false)
    {
        OnScreenThread(() =>
        {
            var confirmed = 0;
            using var window = new NoticeWindow(
                new NoticeOrder(1, Company, ownPc, privateToo), () => confirmed++, name == "light" ? Look.Light : Look.Dark, scale, tallest: 760, readFirst: TimeSpan.Zero);
            const int moreStyles = -20;
            const nint onTop = 0x8;
            Assert.Equal(onTop, GetWindowLong(window.Handle, moreStyles) & onTop);
            window.Show();
            Application.DoEvents();
            Save(window, $"notice-{(privateToo ? "private-" : "")}{name}-{scale.ToString(CultureInfo.InvariantCulture)}.png");

            var texts = string.Join('\n', Everything(window).OfType<Label>().Select(l => l.Text));
            Assert.Contains(Company, texts, StringComparison.Ordinal);
            Assert.Contains("viewed live", texts, StringComparison.Ordinal);
            Assert.All(Everything(window), c => Assert.True(c.Parent!.ClientRectangle.Contains(c.Bounds), c.Text));
            Assert.Contains("viewed live", window.AccessibleDescription, StringComparison.Ordinal);
            var button = Assert.Single(window.Controls.OfType<Button>());

            // Alt+F4 is not an answer, nor is another program that asks the window to close.
            const int close = 0x10;
            SendMessage(window.Handle, close, 0, 0);
            Assert.True(window.Visible);
            window.Close();
            Assert.True(window.Visible);
            Assert.Equal(0, confirmed);

            button.PerformClick();
            Assert.False(window.Visible);
            Assert.Equal(1, confirmed);
        });
    }

    /// <summary>120 characters is the longest name that the site takes. 640 pixels is what a small laptop at 150% has.</summary>
    [Theory]
    [InlineData(1f, 640)]
    [InlineData(1.5f, 640)]
    [InlineData(2f, 700)]
    [InlineData(1.5f, 760, true)]
    public void On_a_small_screen_the_text_moves_and_the_button_stays_in_sight(float scale, int tallest, bool privateToo = false)
    {
        OnScreenThread(() =>
        {
            var company = string.Join(' ', Enumerable.Repeat("Trial Company", 9))[..120];
            using var window = new NoticeWindow(new NoticeOrder(1, company, false, privateToo), () => { }, Look.Light, scale, tallest, TimeSpan.Zero);
            window.Show();
            Application.DoEvents();
            Save(window, $"notice-small-{(privateToo ? "private-" : "")}{scale.ToString(CultureInfo.InvariantCulture)}.png");

            Assert.InRange(window.Height, 1, tallest);
            Assert.True(window.ClientRectangle.Contains(Assert.Single(window.Controls.OfType<Button>()).Bounds));
            var body = Assert.Single(window.Controls.OfType<Panel>());
            var last = body.Controls.OfType<Label>().MaxBy(l => l.Top)!;
            for (var i = 0; i < 20; i++)
            {
                const int keyDown = 0x100;
                SendKey(window, keyDown, Keys.PageDown);
            }

            Assert.InRange(last.Bottom, 1, body.ClientSize.Height);
            Assert.All(body.Controls.OfType<Label>(), l => Assert.InRange(l.Right, 1, body.ClientSize.Width));
        });
    }

    [Fact]
    public void The_notice_comes_up_in_the_middle_of_the_screen_above_the_taskbar()
    {
        OnScreenThread(() =>
        {
            using var window = new NoticeWindow(new NoticeOrder(1, Company, IsOwnPc: false), () => { }, Look.Light);
            window.Show();
            var room = Screen.PrimaryScreen!.WorkingArea;

            Assert.True(room.Contains(window.Bounds), $"{window.Bounds} in {room}");
            Assert.InRange(window.Left + (window.Width / 2) - room.Left - (room.Width / 2), -1, 1);
            Assert.InRange(window.Top + (window.Height / 2) - room.Top - (room.Height / 2), -1, 1);
        });
    }

    [Theory]
    [InlineData(1.25f, 1f)]
    [InlineData(1f, 1.25f)]
    public void On_a_screen_with_another_scale_everything_is_placed_again(float from, float to)
    {
        OnScreenThread(() =>
        {
            var notice = new NoticeOrder(1, Company, IsOwnPc: false);
            using var moved = new NoticeWindow(notice, () => { }, Look.Light, from, 760, TimeSpan.Zero);
            using var fresh = new NoticeWindow(notice, () => { }, Look.Light, to, 760, TimeSpan.Zero);
            moved.Show();
            moved.Rescale(to);
            fresh.Show();

            Assert.Equal(fresh.ClientSize, moved.ClientSize);
            Assert.Equal(Everything(fresh).Select(c => (c.Text, c.Bounds, c.Font.Size)), Everything(moved).Select(c => (c.Text, c.Bounds, c.Font.Size)));
        });
    }

    [Fact]
    public void A_key_that_was_meant_for_another_window_confirms_nothing()
    {
        OnScreenThread(() =>
        {
            var confirmed = 0;
            using var window = new NoticeWindow(new NoticeOrder(1, Company, IsOwnPc: false), () => confirmed++, Look.Light, 1f);
            window.Show();
            var button = Assert.Single(window.Controls.OfType<Button>());
            button.PerformClick();
            Assert.Equal((false, 0), (button.Enabled, confirmed));

            for (var i = 0; i < 100 && !button.Enabled; i++)
            {
                Thread.Sleep(50);
                Application.DoEvents();
            }

            button.PerformClick();
            Assert.Equal(1, confirmed);
        });
    }

    [Fact]
    public void Keys_and_clicks_are_counted_and_nothing_else()
    {
        OnScreenThread(() =>
        {
            using var input = new InputCounter();
            input.Count(Key(30, down: true)); // One key that Windows repeats while it is held down.
            input.Count(Key(30, down: true));
            input.Count(Key(31, down: true)); // The next goes down before it is up, as in fast typing.
            input.Count(Key(30, down: false));
            input.Count(Key(31, down: false));
            input.Count(Key(30, down: true));
            input.Count(Key(42, down: true, key: 0x10)); // Shift.
            Assert.Equal(new InputCount(3, 0, false), input.Take());

            input.Count(Mouse(buttons: 0x1));
            input.Count(Mouse(buttons: 0x2)); // Going up again is no click.
            input.Count(Mouse(buttons: 0x4));
            Assert.Equal(new InputCount(0, 2, true), input.Take());
            input.Count(Mouse(x: 4));
            Assert.Equal(new InputCount(0, 0, true), input.Take());
        });

        static byte[] Key(ushort place, bool down, ushort key = 0x41)
        {
            var message = new byte[128];
            message[0] = 1;
            BitConverter.TryWriteBytes(message.AsSpan(24), place);
            BitConverter.TryWriteBytes(message.AsSpan(26), (ushort)(down ? 0 : 1));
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

    [Theory]
    [InlineData("chrome", "Chrome_WidgetWin_1", true)]
    [InlineData("MSEDGE", "Chrome_WidgetWin_1", true)]
    [InlineData("zen", "MozillaWindowClass", true)]
    [InlineData("thunderbird", "MozillaWindowClass", false)]
    [InlineData("Teams", "Chrome_WidgetWin_1", false)]
    [InlineData("notepad", "Notepad", false)]
    public void Browsers_are_known_from_other_programs(string file, string windowClass, bool isBrowser) =>
        Assert.Equal(isBrowser, Browsers.KindOf(file, windowClass) is not null);

    [Fact]
    public void A_window_that_isnt_a_browsers_never_says_that_it_isnt_private()
    {
        OnScreenThread(() =>
        {
            using var window = new Form { Text = "Secret - Google Chrome" };
            window.Show();
            var browsers = new Browsers();
            Page? page = null;
            for (var i = 0; i < 100 && page is null; i++)
            {
                page = browsers.Ask(window.Handle, BrowserKind.Chromium, window.Text);
                Application.DoEvents();
                Thread.Sleep(50);
            }

            Assert.Equal(new Page(null, null, HasBox: false), page);
        });
    }

    [Fact]
    public void A_program_is_called_by_the_name_that_people_know()
    {
        Assert.Equal("Notepad", Front.NameOf(Path.Combine(Environment.SystemDirectory, "notepad.exe"), 0));
        Assert.Equal("nowhere", Front.NameOf(@"C:\none\nowhere.exe", 0));
    }

    [Fact]
    public void An_account_that_is_in_use_is_not_taken_for_a_locked_one()
    {
        using var here = Process.GetCurrentProcess();
        Assert.False(Sessions.IsLocked(here.SessionId));
    }

    [Theory]
    [InlineData(0, false)]
    [InlineData(1, false)]
    [InlineData(-1, false)]
    [InlineData(unchecked((int)0xC0000005), true)]
    [InlineData(unchecked((int)0xE0434352), true)]
    public void A_crash_is_told_from_an_end_by_someone(int code, bool crash) => Assert.Equal(crash, HelperProcess.IsCrash(code));

    [Fact]
    public void The_program_is_replaced_while_someone_has_it_open()
    {
        var folder = Directory.CreateTempSubdirectory("daydesk-test-").FullName;
        var program = Path.Combine(folder, "program.exe");
        var newer = Path.Combine(folder, "newer.exe");
        File.Copy(Path.Combine(Environment.SystemDirectory, "ping.exe"), program);
        File.WriteAllText(newer, "the new one");
        using var open = Process.Start(new ProcessStartInfo(program, "-n 60 127.0.0.1") { CreateNoWindow = true })!;
        try
        {
            Installer.ReplaceProgram(newer, program);
            Assert.Equal("the new one", File.ReadAllText(program));
            Assert.False(open.HasExited);
            Assert.Equal(3, Directory.GetFiles(folder).Length);
        }
        finally
        {
            open.Kill();
            open.WaitForExit();
        }

        Installer.DeleteOldPrograms(folder);
        Assert.Equal(2, Directory.GetFiles(folder).Length);

        // When it can't be read, the old one stays and nothing else is left.
        Assert.Throws<FileNotFoundException>(() => Installer.ReplaceProgram(Path.Combine(folder, "gone.exe"), program));
        Assert.Equal("the new one", File.ReadAllText(program));
        Assert.Equal(2, Directory.GetFiles(folder).Length);
        Installer.WithRetries(() => Directory.Delete(folder, recursive: true));
    }

    [Fact]
    public void An_update_keeps_the_file_before_until_the_new_one_works()
    {
        var folder = Directory.CreateTempSubdirectory("daydesk-exchange-").FullName;
        var (place, kept) = (Path.Combine(folder, "program.exe"), Path.Combine(folder, "before.exe"));
        File.WriteAllText(place, "one");

        // Only prepared: nothing has changed, and nothing stays behind.
        var given = new Exchange(place, kept);
        given.Prepare(new MemoryStream("two"u8.ToArray()));
        Assert.Equal("one", File.ReadAllText(place));

        // Windows knows by now what to put back after a power cut, and finds it at any moment from here on.
        using (var session = Registry.LocalMachine.OpenSubKey(@"SYSTEM\CurrentControlSet\Control\Session Manager")!)
        {
            var moves = (string[])session.GetValue("PendingFileRenameOperations", Array.Empty<string>())!;
            Assert.EndsWith(place, moves[Array.FindIndex(moves, m => m.EndsWith(@"\??\" + kept, StringComparison.OrdinalIgnoreCase)) + 1], StringComparison.OrdinalIgnoreCase);
        }

        Assert.Equal("one", File.ReadAllText(kept));
        given.Undo();
        Assert.Equal([place], Directory.GetFiles(folder));

        var broken = new Exchange(place, kept);
        broken.Prepare(new MemoryStream("two"u8.ToArray()));
        broken.Do();
        Assert.Equal(("two", "one"), (File.ReadAllText(place), File.ReadAllText(kept)));
        broken.Undo();
        Assert.Equal("one", File.ReadAllText(place));
        Assert.False(File.Exists(kept));

        var good = new Exchange(place, kept);
        good.Prepare(new MemoryStream("three"u8.ToArray()));
        good.Do();
        good.Settle();
        good.Undo();
        Assert.Equal("three", File.ReadAllText(place));
        Assert.False(File.Exists(kept));
        Installer.WithRetries(() => Directory.Delete(folder, recursive: true));
    }

    [Theory]
    [InlineData("light")]
    [InlineData("dark")]
    public void The_colours_are_those_of_the_design_system(string theme)
    {
        var css = File.ReadAllText(Path.Combine(AppContext.BaseDirectory, "tokens.css"));
        var part = theme == "light" ? css[..css.IndexOf("[data-theme=\"dark\"]", StringComparison.Ordinal)] : css[css.IndexOf("[data-theme=\"dark\"]", StringComparison.Ordinal)..];
        var look = theme == "light" ? Look.Light : Look.Dark;
        foreach (var colour in typeof(Look).GetProperties().Where(p => p.PropertyType == typeof(Color)))
        {
            var token = "--" + Regex.Replace(colour.Name, "(?<=.)([A-Z])", "-$1").ToLowerInvariant();
            var written = Regex.Match(part, $@"{token}:\s*#([0-9A-F]{{6}});").Groups[1].Value;
            Assert.Equal((token, written), (token, $"{((Color)colour.GetValue(look)!).ToArgb() & 0xFFFFFF:X6}"));
        }
    }

    [Fact]
    public void The_text_is_in_the_typeface_of_the_product()
    {
        Assert.Equal("Source Sans 3", Typeface.Regular(13).FontFamily.Name);
        Assert.StartsWith("Source Sans 3 S", Typeface.SemiBold(13).FontFamily.Name, StringComparison.OrdinalIgnoreCase);
        Assert.True(Typeface.Bold(13).Bold);
    }

    [Theory]
    [InlineData("Windows 10 Pro", "22H2", 19045, "Windows 10 Pro 22H2")]
    [InlineData("Windows 10 Pro", "23H2", 22631, "Windows 11 Pro 23H2")]
    [InlineData("Windows 10 Home", null, 19045, "Windows 10 Home")]
    [InlineData(null, null, 0, "Windows")]
    public void Windows_is_called_by_its_real_name(string? product, string? version, int build, string expected)
    {
        Assert.Equal(expected, PcHardware.WindowsName(product, version, build));
    }

    [Fact]
    public void Hardware_is_told_as_people_know_it()
    {
        Assert.Equal(16384, PcHardware.WholeGigabytes(17_000_000_000));
        Assert.Equal(("NVMe SSD", "SSD", "HDD", null), (PcHardware.KindOf(4, 17), PcHardware.KindOf(4, 11), PcHardware.KindOf(3, 11), PcHardware.KindOf(0, 0)));
        Assert.NotEqual("Windows", PcHardware.Read().Windows);
        Assert.Equal(("virtual", 64), (PcHardware.Read().Form, PcHardware.Read().Identity?.System?.Length));
        Assert.Equal(PcHardware.Read().Identity, PcHardware.Identity());
        Assert.Equal(PcIdentity.Of(PcHardware.Read().Uuid, null, null, null, null)!.System, PcHardware.Identity()!.System);
        var sheet = new byte[128];
        (sheet[21], sheet[22]) = (53, 30);
        Assert.Equal(24, Screens.InchesOf(sheet));
        Assert.Null(Screens.InchesOf(new byte[128]));
        Assert.Null(Screens.InchesOf(null));
        Assert.All(Screens.Now(), s => Assert.True(s.Width > 0 && s.Height > 0));
    }

    [Theory]
    [InlineData("PATH=C:\\Windows", true)]
    [InlineData("DOTNET_STARTUP_HOOKS=C:\\x.dll", false)]
    [InlineData("coreclr_profiler={1}", false)]
    [InlineData("COMPlus_x=1", false)]
    [InlineData("COR_PROFILER={1}", false)]
    public void Nothing_in_an_account_can_load_other_code_into_the_helper(string line, bool harmless)
    {
        Assert.Equal(harmless, AccountEnvironment.IsHarmless(line));
    }

    internal static IEnumerable<Control> Everything(Control window) =>
        window.Controls.OfType<Control>().SelectMany(c => Everything(c).Prepend(c)).Where(c => c.Visible && c.Parent is not ScrollableControl { AutoScroll: true });

    private static void SendKey(Form window, int kind, Keys key)
    {
        var message = Message.Create(window.Controls.OfType<Button>().First().Handle, kind, (nint)key, 0);
        window.Controls.OfType<Button>().First().PreProcessMessage(ref message);
    }

    [DllImport("user32.dll", EntryPoint = "GetWindowLongPtrW")]
    private static extern nint GetWindowLong(nint window, int what);

    [DllImport("user32.dll", EntryPoint = "SendMessageW")]
    private static extern nint SendMessage(nint window, int message, nint first, nint second);

    internal static void Save(Form window, string name)
    {
        if (Environment.GetEnvironmentVariable("PICTURES") is not { Length: > 0 } folder)
        {
            return;
        }

        Directory.CreateDirectory(folder);
        using var picture = new Bitmap(window.Width, window.Height);
        window.DrawToBitmap(picture, new Rectangle(Point.Empty, window.Size));
        picture.Save(Path.Combine(folder, name));
    }

    /// <summary>Windows' own windows need a thread of the old kind.</summary>
    internal static void OnScreenThread(Action test)
    {
        Exception? problem = null;
        var thread = new Thread(() =>
        {
            try
            {
                test();
            }
            catch (Exception caught)
            {
                problem = caught;
            }
        });
        thread.SetApartmentState(ApartmentState.STA);
        thread.Start();
        thread.Join();
        if (problem is not null)
        {
            System.Runtime.ExceptionServices.ExceptionDispatchInfo.Throw(problem);
        }
    }
}
