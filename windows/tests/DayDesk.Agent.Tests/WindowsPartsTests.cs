using System.Drawing;
using System.Globalization;
using System.Text.RegularExpressions;
using System.Windows.Forms;
using DayDesk.Agent.Core;
using DayDesk.Agent.Helper;
using Xunit;

namespace DayDesk.Agent.Tests;

/// <summary>M2: the notice as it looks, and what the program reads from Windows.</summary>
public sealed class WindowsPartsTests
{
    private const string Company = "Demo Exports Private Limited";

    [Theory]
    [InlineData("light", 1f, false)]
    [InlineData("dark", 1f, false)]
    [InlineData("light", 1.5f, true)]
    public void The_notice_shows_all_its_words_and_no_button_but_the_one(string name, float scale, bool ownPc)
    {
        OnScreenThread(() =>
        {
            var confirmed = 0;
            using var window = new NoticeWindow(
                new NoticeOrder(1, Company, ownPc), () => confirmed++, name == "light" ? Look.Light : Look.Dark, scale);
            window.Show();
            Application.DoEvents();
            Save(window, $"notice-{name}-{scale.ToString(CultureInfo.InvariantCulture)}.png");

            var texts = string.Join('\n', window.Controls.OfType<Label>().Select(l => l.Text));
            Assert.Contains(Company, texts, StringComparison.Ordinal);
            Assert.Contains("viewed live", texts, StringComparison.Ordinal);
            Assert.All(window.Controls.OfType<Control>(), c => Assert.True(window.ClientRectangle.Contains(c.Bounds), c.Text));
            var button = Assert.Single(window.Controls.OfType<Button>());

            // Alt+F4 is not an answer.
            window.Close();
            Assert.True(window.Visible);
            Assert.Equal(0, confirmed);

            button.PerformClick();
            Assert.False(window.Visible);
            Assert.Equal(1, confirmed);
        });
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

    private static void Save(Form window, string name)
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
    private static void OnScreenThread(Action test)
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
