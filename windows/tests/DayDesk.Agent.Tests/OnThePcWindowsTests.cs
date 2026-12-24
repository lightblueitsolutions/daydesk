using System.Diagnostics;
using System.Runtime.InteropServices;
using DayDesk.Agent.Core;
using DayDesk.Agent.Helper;
using DayDesk.Agent.Watching;
using Xunit;
using static DayDesk.Agent.Tests.WindowsPartsTests;

namespace DayDesk.Agent.Tests;

/// <summary>M14, by the real Windows: the menu, Private time, copies, scans, storage, networks and failed sign-ins.</summary>
public sealed partial class OnThePcWindowsTests
{
    private static readonly SiteLinks Links = SiteLinks.Of("https://monitor.daydesk.in");

    [Theory]
    [InlineData("light", 1f)]
    [InlineData("dark", 1.25f)]
    public void The_window_about_Private_time_says_what_the_prototype_says(string name, float scale)
    {
        OnScreenThread(() =>
        {
            var look = name == "light" ? Look.Light : Look.Dark;
            var pressed = new List<bool>();
            using var window = new PrivateTimeWindow(new PrivateOrder(IsOn: false, 15, 60), pressed.Add, look, scale);
            window.Show();
            Application.DoEvents();
            Assert.Equal([PrivateWords.Off, "Used today 15m of 60m", PrivateWords.Close, PrivateWords.Start], Shown(window));
            Save(window, $"private-off-{name}.png");
            Press(window, PrivateWords.Start);
            Assert.Equal([true], pressed);

            var bottom = window.Bottom;
            window.Render(new PrivateOrder(IsOn: true, 15, 60));
            Assert.Equal([PrivateWords.IsOn + " " + PrivateWords.Nothing, PrivateWords.Stays, "Used today 15m of 60m", PrivateWords.Close, PrivateWords.End], Shown(window));
            Assert.Equal(bottom, window.Bottom);
            Save(window, $"private-on-{name}.png");

            // The second click of a double-click falls on the button that has just come there.
            Press(window, PrivateWords.End);
            Assert.Equal([true], pressed);
            Thread.Sleep(1100);
            Press(window, PrivateWords.End);
            Assert.Equal([true, false], pressed);

            window.Render(new PrivateOrder(IsOn: true, 61, 60));
            Assert.Contains("Used today 61m of 60m · over the daily limit, your manager gets an alert", Shown(window));
            Save(window, $"private-over-{name}.png");
            Assert.All(Everything(window), c => Assert.True(!c.Visible || c.Parent!.ClientRectangle.Contains(c.Bounds), c.Text));

            using var none = new PrivateTimeWindow(now: null, pressed.Add, look, scale);
            none.Show();
            Application.DoEvents();
            Assert.Equal([PrivateWords.NotAvailable, PrivateWords.SwitchedOff, PrivateWords.Ok], Shown(none));
            Assert.All(Everything(none), c => Assert.True(!c.Visible || c.Parent!.ClientRectangle.Contains(c.Bounds), c.Text));
        });
    }

    [Theory]
    [InlineData("light", 1f)]
    [InlineData("dark", 1.25f)]
    public void After_Private_time_the_window_says_so_and_goes_and_nothing_in_it_can_begin_it_again(string name, float scale)
    {
        OnScreenThread(() =>
        {
            var pressed = new List<bool>();
            var isGone = false;
            using var window = new PrivateTimeWindow(
                new PrivateOrder(IsOn: true, 3, Most: null), pressed.Add, name == "light" ? Look.Light : Look.Dark, scale, endedForMs: 1500);
            window.FormClosed += (_, _) => isGone = true;
            window.Show();
            Application.DoEvents();
            Press(window, PrivateWords.End);
            window.Render(new PrivateOrder(IsOn: false, 3, Most: null));
            Assert.Equal([PrivateWords.HasEnded, "Used today 3m", PrivateWords.Close], Shown(window));
            Assert.Equal(PrivateWords.Close, ((Button)window.AcceptButton!).Text);
            Save(window, $"private-ended-{name}.png");

            // The service says the same again with every check-in.
            window.Render(new PrivateOrder(IsOn: false, 3, Most: null));
            Assert.Equal([PrivateWords.HasEnded, "Used today 3m", PrivateWords.Close], Shown(window));
            Assert.Equal([false], pressed);

            // The second click of a double-click falls on Close, and the words have to be read first.
            Press(window, PrivateWords.Close);
            Assert.False(isGone);

            // The company switched Private time off meanwhile.
            window.Render(null);
            Assert.Equal([PrivateWords.HasEnded, PrivateWords.Close], Shown(window));
            Wait(() =>
            {
                Application.DoEvents();
                return isGone;
            });
        });
    }

    [Fact]
    public void The_window_about_Private_time_has_a_button_that_closes_it_and_changes_nothing()
    {
        OnScreenThread(() =>
        {
            foreach (var isOn in new[] { false, true })
            {
                var pressed = new List<bool>();
                var isGone = false;
                using var window = new PrivateTimeWindow(new PrivateOrder(isOn, 3, 60), pressed.Add);
                window.FormClosed += (_, _) => isGone = true;
                window.Show();
                Application.DoEvents();
                Press(window, PrivateWords.Close);
                Assert.True(isGone);
                Assert.Empty(pressed);
            }
        });
    }

    [Theory]
    [InlineData("light", 1f)]
    [InlineData("dark", 1.25f)]
    public void The_reminder_of_Private_time_takes_no_keyboard_and_no_click_that_was_meant_for_something_else(string name, float scale)
    {
        OnScreenThread(() =>
        {
            var pressed = new List<bool>();
            var isGone = false;
            using var other = InFront();
            using var window = new PrivateTimeWindow(
                new PrivateOrder(IsOn: true, 15, 60), pressed.Add, name == "light" ? Look.Light : Look.Dark, scale, endedForMs: 1500, remindsForMs: 60_000);
            window.FormClosed += (_, _) => isGone = true;
            window.Show();
            Application.DoEvents();
            Assert.Equal(other.Handle, GetForegroundWindow());
            Assert.Equal([PrivateWords.IsOn + " " + PrivateWords.Nothing, PrivateWords.Stays, "Used today 15m of 60m", PrivateWords.Close, PrivateWords.End], Shown(window));
            Assert.All(Everything(window), c => Assert.True(!c.Visible || c.Parent!.ClientRectangle.Contains(c.Bounds), c.Text));
            Save(window, $"private-reminder-{name}.png");

            Assert.Equal(PrivateWords.Close, ((Button)window.AcceptButton!).Text);

            // It came under the mouse of someone who was just clicking there.
            Press(window, PrivateWords.End);
            Press(window, PrivateWords.Close);
            Assert.Empty(pressed);
            Assert.False(isGone);

            Thread.Sleep(1100);
            Press(window, PrivateWords.End);
            Assert.Equal([false], pressed);
            window.Render(new PrivateOrder(IsOn: false, 15, 60));
            Assert.Equal([PrivateWords.HasEnded, "Used today 15m of 60m", PrivateWords.Close], Shown(window));
            Assert.Equal(other.Handle, GetForegroundWindow());

            // Whoever closes the window that they write in goes on typing, and not into this one.
            other.Close();
            Application.DoEvents();
            Assert.NotEqual(window.Handle, GetForegroundWindow());
            WaitOnScreen(() => isGone);
        });
    }

    [Fact]
    public void A_click_of_the_mouse_on_the_reminder_ends_Private_time()
    {
        OnScreenThread(() =>
        {
            var pressed = new List<bool>();
            using var other = InFront();
            using var window = new PrivateTimeWindow(new PrivateOrder(IsOn: true, 15, 60), pressed.Add, remindsForMs: 60_000);
            window.Show();
            Pass(1200);
            var end = window.Controls.OfType<Button>().Single(b => b.Visible && b.Text == PrivateWords.End);
            Cursor.Position = end.PointToScreen(new Point(end.Width / 2, end.Height / 2));
            Pass(200);
            Click(2, 0, 0, 0, 0);
            Pass(50);
            Click(4, 0, 0, 0, 0);
            WaitOnScreen(() => pressed.Count > 0);
            Assert.Equal([false], pressed);
        });
    }

    [Fact]
    public void The_reminder_goes_by_itself_but_not_from_under_the_mouse()
    {
        OnScreenThread(() =>
        {
            var isGone = false;
            using var window = new PrivateTimeWindow(new PrivateOrder(IsOn: true, 15, 60), _ => { }, remindsForMs: 500);
            window.FormClosed += (_, _) => isGone = true;
            window.Show();
            Cursor.Position = new Point(window.Left + (window.Width / 2), window.Top + (window.Height / 2));
            Pass(1500);
            Assert.False(isGone);

            // The service says the same again with every check-in, and that doesn't keep it.
            Cursor.Position = Point.Empty;
            for (var until = Environment.TickCount64 + 5000; Environment.TickCount64 < until && !isGone; Pass(100))
            {
                window.Render(new PrivateOrder(IsOn: true, 15, 60));
            }

            Assert.True(isGone);
        });
    }

    [Fact]
    public void While_Private_time_is_on_its_reminder_comes_again_and_again_and_then_never()
    {
        OnScreenThread(() =>
        {
            Cursor.Position = Point.Empty;
            var wanted = new List<bool>();
            using var tray = new Tray(wanted.Add, () => { }, remindEveryMs: 1500, remindsForMs: 400);
            var off = new HelperOrders(Capture: true, Notice: null, Tray: true, Private: new PrivateOrder(false, 0, 60), Links: Links);
            var on = off with { Capture = false, Private = new PrivateOrder(true, 1, 60) };
            tray.Follow(off);
            NothingFor(2000);

            // The service speaks every second or so. That must not begin the wait anew.
            foreach (var _ in Enumerable.Range(0, 3))
            {
                WaitOnScreen(() =>
                {
                    tray.Follow(on);
                    return Open() is not null;
                });
                WaitOnScreen(() => Open() is null);
            }

            // Whoever opened the window sees it already. It stays, and the wait begins when they close it.
            tray.OpenPrivate();
            var own = Open()!;
            Pass(2500);
            Assert.Same(own, Open());
            Press(own, PrivateWords.Close);
            NothingFor(1200);
            WaitOnScreen(() => Open() is not null);

            // Opened from the menu while the reminder is there: the window that stays comes in its place.
            tray.OpenPrivate();
            own = Open()!;
            Pass(1200);
            Assert.Same(own, Open());
            own.Close();

            // In Background mode nothing shows by itself. The sign is still there to end it.
            WaitOnScreen(() => Open() is not null);
            tray.Follow(on with { Tray = false });
            NothingFor(2500);

            tray.Follow(on);
            WaitOnScreen(() => Open() is not null);
            tray.Follow(off);
            Assert.Contains(PrivateWords.HasEnded, Shown(Open()!));
            Open()!.Close();
            NothingFor(2500);
            Assert.Empty(wanted);

            // It would be there for a moment only, so one look isn't enough.
            static void NothingFor(int ms)
            {
                for (var until = Environment.TickCount64 + ms; Environment.TickCount64 < until; Pass(20))
                {
                    Assert.Null(Open());
                }
            }

            static PrivateTimeWindow? Open() => Application.OpenForms.OfType<PrivateTimeWindow>().SingleOrDefault();
        });
    }

    [Theory]
    [InlineData("light", 1f)]
    [InlineData("dark", 1.25f)]
    public void The_menu_of_the_sign_in_the_taskbar_opens_what_it_says(string name, float scale)
    {
        OnScreenThread(() =>
        {
            var done = new List<string>();
            var orders = new HelperOrders(Capture: true, Notice: null, Tray: true, Private: new PrivateOrder(false, 0, 60), Links: Links);
            foreach (var choice in new[] { 0, 1, 2 })
            {
                var menu = new TrayMenu(Tray.LinesFor(orders, done.Add, () => done.Add("private")), name == "light" ? Look.Light : Look.Dark, scale);
                menu.OpenAt(new Point(5000, 5000));
                Application.DoEvents();
                Assert.True(Screen.FromControl(menu).WorkingArea.Contains(menu.Bounds));
                var lines = menu.Controls.OfType<Button>().ToList();
                Assert.Equal(["Open My Work", "Open My Day", "Private time"], lines.Select(l => l.Text));
                Assert.Equal(["work.daydesk.in", "Today and the last 7 days", "Pause all capture"], lines.Select(l => l.AccessibleDescription));
                Save(menu, $"tray-menu-{name}.png");
                lines[choice].PerformClick();
                Application.DoEvents();
                Assert.True(menu.IsDisposed);
            }

            Assert.Equal(["https://work.daydesk.in/work-my", "https://monitor.daydesk.in/me-day", "private"], done);
        });
    }

    [Fact]
    public void Without_the_button_for_Private_time_the_menu_has_no_such_line_and_whoever_has_it_on_can_always_end_it()
    {
        Assert.Equal(2, Tray.LinesFor(new HelperOrders(true, null, Tray: true, Links: Links), _ => { }, () => { }).Count);
        var line = Assert.Single(Tray.LinesFor(new HelperOrders(false, null, Private: new PrivateOrder(true, 5, 60)), _ => { }, () => { }));
        Assert.Equal(PrivateWords.Title, line.Name);
        Assert.Empty(Tray.LinesFor(new HelperOrders(true, null), _ => { }, () => { }));
        using var sign = Tray.PictureOf(16);
        Assert.Equal(16, sign.Width);
    }

    // ---- the clipboard

    [Fact]
    public void What_is_copied_is_told_once_and_what_an_app_marks_as_secret_never()
    {
        var told = new List<CopyNews>();
        using var watch = new ClipboardWatch(r => { lock (told) { told.Add(r.Copied!); } });
        Thread.Sleep(500);
        Copy(d => d.SetText("before it was switched on"));
        Thread.Sleep(700);
        watch.IsOn = true;
        Copy(d => d.SetText("Total\t4,200"));
        Wait(() => Told().Count == 1);
        Copy(d => { d.SetText("my password"); d.SetData("ExcludeClipboardContentFromMonitorProcessing", new MemoryStream([1])); });
        Thread.Sleep(700);
        Copy(d => { d.SetText("my other password"); d.SetData("CanIncludeInClipboardHistory", new MemoryStream(new byte[4])); });
        Thread.Sleep(700);
        Copy(d => { d.SetText("may be kept"); d.SetData("CanIncludeInClipboardHistory", new MemoryStream([1, 0, 0, 0])); });
        Wait(() => Told().Count == 2);
        using var picture = new Bitmap(20, 20);
        Copy(d => d.SetImage(picture));
        Wait(() => Told().Count == 3);
        Copy(d => d.SetText(new string('x', 200_000)));
        Wait(() => Told().Count == 4);
        watch.IsOn = false;
        Copy(d => d.SetText("after it was switched off"));
        Thread.Sleep(700);
        Assert.Equal([new CopyNews("Total\t4,200"), new CopyNews("may be kept"), new CopyNews(IsImage: true), new CopyNews(new string('x', 5000))], Told());

        List<CopyNews> Told()
        {
            lock (told)
            {
                return [.. told];
            }
        }

        static void Copy(Action<DataObject> fill) => OnScreenThread(() =>
        {
            var data = new DataObject();
            fill(data);
            Clipboard.SetDataObject(data, copy: true, retryTimes: 20, retryDelay: 100);
        });
    }

    // ---- scans

    [Fact]
    public void A_new_picture_or_PDF_is_a_scan_only_while_a_program_that_scans_is_in_front()
    {
        var folder = Directory.CreateTempSubdirectory("daydesk-test-").FullName;
        var parts = Directory.CreateTempSubdirectory("daydesk-test-").FullName;
        var told = new List<ScanNews>();
        OnScreenThread(() =>
        {
            Assert.Null(ScanWatch.Scanning(Environment.ProcessId));

            // A harmless part of Windows under the name of the one for scanning.
            var part = Path.Combine(parts, "twain_32.dll");
            File.Copy(Path.Combine(Environment.SystemDirectory, "version.dll"), part);
            var loaded = NativeLibrary.Load(part);
            using var form = new Form { Text = "Scan", TopMost = true };
            form.Show();
            form.Activate();
            Application.DoEvents();
            Assert.NotNull(ScanWatch.Scanning(Environment.ProcessId));
            using var watch = new ScanWatch(r => { lock (told) { told.Add(r.Scan!); } }, [folder], () => ["Canon LiDE 300"]);
            watch.IsOn = true;
            if (GetForegroundWindow() == form.Handle)
            {
                for (var until = Environment.TickCount64 + 20_000; Environment.TickCount64 < until && told.Count == 0; Application.DoEvents())
                {
                    File.WriteAllText(Path.Combine(folder, $"{Guid.NewGuid():N}.txt"), "no scan");
                    var scan = Path.Combine(folder, "Bill of lading.pdf");
                    File.Delete(scan);
                    File.WriteAllText(scan, "made up");
                    Thread.Sleep(500);
                }

                Assert.All(told, t => Assert.Equal(("Canon LiDE 300", "Bill of lading.pdf"), (t.Scanner, t.File)));
                Assert.Single(told);
            }
            else
            {
                Assert.Fail("The test's own window did not come to the front.");
            }

            NativeLibrary.Free(loaded);
        });
        Assert.NotNull(ScanWatch.Scanners());
    }

    // ---- the whole PC

    [Theory]
    [InlineData("SanDisk ", "Ultra", 64_023_257_088L, "SanDisk Ultra 64 GB")]
    [InlineData("SanDisk", "Ultra", 62_109_253_632L, "SanDisk Ultra 64 GB")]
    [InlineData(null, "My Passport 25E2", 1_000_170_586_112L, "My Passport 25E2 1 TB")]
    [InlineData("WD", "Elements", 2_000_365_289_472L, "WD Elements 2 TB")]
    [InlineData(null, null, 500_000_000L, "USB storage 500 MB")]
    [InlineData("Kingston", "DataTraveler", null, "Kingston DataTraveler")]
    public void Storage_is_named_as_people_know_it(string? maker, string? model, long? bytes, string name) =>
        Assert.Equal(name, UsbStorage.NameOf(maker, model, bytes));

    [Fact]
    public void The_disks_inside_this_PC_are_no_USB_storage()
    {
        Assert.Contains(UsbStorage.Disks(), d => d is { IsUsb: false, Bytes: > 1_000_000_000 });
        Assert.Empty(new UsbStorage().Now());
    }

    [Fact]
    public void A_disk_that_is_plugged_in_and_pulled_out_again_is_seen()
    {
        // A disk in a file comes and goes in Windows like a stick, only its bus has another number.
        const int inFile = 15;
        var file = Path.Combine(Directory.CreateTempSubdirectory("daydesk-test-").FullName, "stick.vhd");
        var storage = new UsbStorage(inFile);
        var before = storage.Now();
        DiskPart($"create vdisk file=\"{file}\" maximum=64 type=fixed", "attach vdisk");
        try
        {
            var there = storage.Now();
            Assert.Equal(before.Count + 1, there.Count);
            Assert.EndsWith(" 67 MB", Assert.Single(there, t => !before.ContainsKey(t.Key)).Value, StringComparison.Ordinal);
        }
        finally
        {
            DiskPart($"select vdisk file=\"{file}\"", "detach vdisk");
        }

        Assert.Equal(before.Keys, storage.Now().Keys);
    }

    [Fact]
    public void A_device_that_is_plugged_in_and_pulled_out_again_is_seen_after_two_looks()
    {
        // Windows can make a DVD drive of its own. It gets another branch of the list than one that is plugged in by USB.
        var devices = new UsbDevices(PretendDvd.Branch);
        Assert.Null(devices.Now());
        var before = devices.Now()!;
        using (new PretendDvd())
        {
            Assert.Equal(before.Keys, devices.Now()!.Keys);
            var there = devices.Now()!;
            Assert.EndsWith("Virtual DVD-ROM (DVD drive)", Assert.Single(there, t => !before.ContainsKey(t.Key)).Value, StringComparison.OrdinalIgnoreCase);
        }

        Assert.Equal(before.Count + 1, devices.Now()!.Count);
        Assert.Equal(before.Keys, devices.Now()!.Keys);
    }

    [Fact]
    public void The_USB_devices_of_this_PC_can_be_listed()
    {
        var devices = new UsbDevices();
        devices.Now();
        Assert.NotNull(devices.Now());
    }

    [Theory]
    [InlineData("SAMSUNG_Android", "Galaxy A52 (phone or camera)", "USB/USB Composite Device", "WPD/Galaxy A52", "Modem/SAMSUNG Mobile USB Modem")]
    [InlineData("TM-T82", "EPSON TM-T82 Receipt (printer)", "USB/USB Printing Support", "Printer/EPSON TM-T82 Receipt")]
    [InlineData("USB Receiver", "USB Receiver (keyboard and mouse)", "USB/USB Composite Device", "HIDClass/USB Input Device", "Keyboard/HID Keyboard Device", "Mouse/HID-compliant mouse")]
    [InlineData("Barcode Scanner", "Barcode Scanner (keyboard)", "HIDClass/USB Input Device", "Keyboard/HID Keyboard Device")]
    [InlineData(null, "HD Webcam (camera)", "Camera/HD Webcam", "MEDIA/USB Audio")]
    [InlineData(null, "Unknown USB Device (Device Descriptor Request Failed)", "USB/Unknown USB Device (Device Descriptor Request Failed)")]
    [InlineData("Ultra", null, "USB/USB Mass Storage Device", "DiskDrive/SanDisk Ultra USB Device")]
    public void A_device_is_named_as_people_know_it_with_what_it_is(string? reported, string? name, params string[] parts) =>
        Assert.Equal(name, UsbDevices.NameOf([.. parts.Select(p => new UsbDevices.Part(p[..p.IndexOf('/')], p[(p.IndexOf('/') + 1)..]))], reported));

    [Fact]
    public void A_program_that_only_scans_needs_no_part_of_Windows_for_it()
    {
        Assert.True(ScanWatch.IsForScanning(@"C:\Windows\System32\WFS.exe"));
        Assert.False(ScanWatch.IsForScanning(@"C:\Windows\System32\notepad.exe"));
        Assert.Null(ScanWatch.Scanning(Environment.ProcessId, onlyOwnPrograms: true));
    }

    private static void DiskPart(params string[] lines)
    {
        var script = Path.GetTempFileName();
        File.WriteAllLines(script, lines);
        using var tool = System.Diagnostics.Process.Start(new System.Diagnostics.ProcessStartInfo("diskpart.exe", $"/s \"{script}\"") { RedirectStandardOutput = true, UseShellExecute = false })!;
        var said = tool.StandardOutput.ReadToEnd();
        tool.WaitForExit();
        Assert.True(tool.ExitCode == 0, said);
    }

    [Fact]
    public void This_PC_is_on_a_network_with_internet()
    {
        var (networks, hasInternet) = Connections.Now();
        Assert.True(hasInternet);
        Assert.All(networks, n => Assert.True(n.Key.Length > 0 && n.Name?.Length > 0));
        Assert.NotEmpty(networks);
        Assert.Equal(networks, Connections.Now().Networks);
    }

    [Fact]
    public void Someone_who_fails_to_sign_in_is_heard_and_a_name_that_this_PC_does_not_know_stays_out()
    {
        Directory.CreateDirectory(Folders.Data);
        var was = AuditPolicy.Now();
        var heard = new List<SignInFailure>();
        try
        {
            AuditPolicy.Set(1);
            using var watch = new SignInWatch(f => { lock (heard) { heard.Add(f); } });
            watch.Follow(isOn: true);
            Assert.Null(watch.Problem);
            Assert.Equal(3u, AuditPolicy.Now());
            Thread.Sleep(1000);
            // This test's own program isn't part of Windows, as a browser isn't: Windows writes its try down, and nobody hears it.
            Assert.False(LogonUser(Environment.UserName, ".", "not the password", 2, 0, out _));
            FailByWindows(Environment.UserName);
            Wait(() => heard.Count >= 1);
            FailByWindows("MyPassword1");
            Wait(() => heard.Count >= 2);
            Assert.Equal([Environment.UserName, null], heard.Select(h => h.KnownName));
            Assert.Null(watch.Problem);
            watch.Follow(isOn: false);
            Assert.Equal(1u, AuditPolicy.Now());
        }
        finally
        {
            AuditPolicy.Set(was);
        }
    }

    private static string[] Shown(Form window) =>
        [.. Everything(window).Where(c => c.Visible && c is Label or Button && c.Visible && c.Text.Length > 0).Select(c => c.Text)];

    private static void Press(Form window, string button)
    {
        window.Controls.OfType<Button>().Single(b => b.Visible && b.Text == button).PerformClick();
        Application.DoEvents();
    }

    /// <summary>A window that someone is just working in.</summary>
    private static Form InFront()
    {
        var form = new Form { Text = "Work", TopMost = true, StartPosition = FormStartPosition.Manual, Location = Point.Empty };
        form.Show();
        form.Activate();
        Application.DoEvents();
        Assert.Equal(form.Handle, GetForegroundWindow());
        return form;
    }

    /// <summary>Time goes by, and the windows of this thread live on.</summary>
    private static void Pass(int ms)
    {
        for (var until = Environment.TickCount64 + ms; Environment.TickCount64 < until; Thread.Sleep(20))
        {
            Application.DoEvents();
        }
    }

    private static void WaitOnScreen(Func<bool> isIt) => Wait(() =>
    {
        Application.DoEvents();
        return isIt();
    });

    private static void Wait(Func<bool> isIt)
    {
        for (var until = Environment.TickCount64 + 15_000; Environment.TickCount64 < until && !isIt();)
        {
            Thread.Sleep(50);
        }

        Assert.True(isIt());
    }

    /// <summary>The same try by a program of Windows itself.</summary>
    private static void FailByWindows(string name)
    {
        const string how = "[DllImport(\"advapi32.dll\", CharSet = CharSet.Unicode)] public static extern bool LogonUser(string n, string d, string p, int t, int v, out System.IntPtr k);";
        var script = $"$a = Add-Type -Name A -Namespace T -PassThru -MemberDefinition '{how}'; $k = [IntPtr]::Zero; if ($a::LogonUser('{name}', '.', 'not the password', 2, 0, [ref] $k)) {{ exit 1 }}";
        var shell = Path.Combine(Environment.SystemDirectory, @"WindowsPowerShell\v1.0\powershell.exe");
        using var run = Process.Start(new ProcessStartInfo(shell, ["-NoProfile", "-EncodedCommand", Convert.ToBase64String(System.Text.Encoding.Unicode.GetBytes(script))]) { CreateNoWindow = true })!;
        run.WaitForExit();
        Assert.Equal(0, run.ExitCode);
    }

    [LibraryImport("user32.dll")]
    private static partial nint GetForegroundWindow();

    [LibraryImport("user32.dll", EntryPoint = "mouse_event")]
    private static partial void Click(uint what, int x, int y, int data, nint extra);

    [LibraryImport("advapi32.dll", EntryPoint = "LogonUserW", StringMarshalling = StringMarshalling.Utf16, SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static partial bool LogonUser(string name, string place, string password, int type, int provider, out nint token);
}
