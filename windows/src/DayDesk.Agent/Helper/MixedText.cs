namespace DayDesk.Agent.Helper;

/// <summary>Words in one of the prototype's looks: bold, or in the letters for numbers. Colour is the text's own when left out.</summary>
internal sealed record Piece(string Text, bool Bold = false, bool Mono = false, Color? Colour = null);

/// <summary>A text of which some words stand out. Windows' own label has one look for all of it.</summary>
internal sealed class MixedText : Label
{
    private const TextFormatFlags Exactly = TextFormatFlags.NoPadding | TextFormatFlags.NoPrefix | TextFormatFlags.SingleLine;

    private readonly Dictionary<(bool Bold, bool Mono), Font> _fonts = [];
    private IReadOnlyList<Piece> _pieces = [];

    public void Say(params Piece[] pieces)
    {
        _pieces = pieces;

        // Screen readers and tests read it here.
        Text = string.Concat(pieces.Select(p => p.Text));
        Invalidate();
    }

    public void Rescale(float zoom)
    {
        Forget();
        foreach (var bold in new[] { false, true })
        {
            _fonts[(bold, false)] = bold ? Typeface.Bold(13 * zoom) : Typeface.Regular(13 * zoom);
            _fonts[(bold, true)] = Typeface.Mono(13 * zoom, bold);
        }
    }

    public int HeightFor(int width) => Lay(width).Height;

    protected override void OnPaint(PaintEventArgs e)
    {
        foreach (var (text, piece, font, place) in Lay(Width).Words)
        {
            TextRenderer.DrawText(e.Graphics, text, font, place, piece.Colour ?? ForeColor, Exactly);
        }
    }

    protected override void Dispose(bool disposing)
    {
        if (disposing)
        {
            Forget();
        }

        base.Dispose(disposing);
    }

    private void Forget()
    {
        foreach (var font in _fonts.Values)
        {
            font.Dispose();
        }

        _fonts.Clear();
    }

    /// <summary>Word after word, and a new line where the next one doesn't fit. All letters of a line stand on one level.</summary>
    private (List<(string Text, Piece Piece, Font Font, Point Place)> Words, int Height) Lay(int width)
    {
        var plain = _fonts[(false, false)];
        var (line, level) = (plain.Height, Rise(plain));

        // Windows' label leaves so much room beside its text.
        var edge = (int)Math.Ceiling(plain.Height / 6.0);
        var words = new List<(string, Piece, Font, Point)>();
        var (x, y) = (edge, 0);
        foreach (var piece in _pieces)
        {
            var font = _fonts[(piece.Bold, piece.Mono)];
            foreach (var word in WordsOf(piece.Text))
            {
                var needs = TextRenderer.MeasureText(word.TrimEnd(), font, Size.Empty, Exactly).Width;
                if (x > edge && x + needs > width - edge && word.Trim().Length > 0)
                {
                    (x, y) = (edge, y + line);
                }

                words.Add((word, piece, font, new Point(x, y + level - Rise(font))));
                x += TextRenderer.MeasureText(word, font, Size.Empty, Exactly).Width;
            }
        }

        return (words, y + line);
    }

    /// <summary>Each word with the spaces behind it.</summary>
    private static IEnumerable<string> WordsOf(string text)
    {
        var from = 0;
        for (var i = 1; i <= text.Length; i++)
        {
            if (i == text.Length || (text[i] != ' ' && text[i - 1] == ' '))
            {
                yield return text[from..i];
                from = i;
            }
        }
    }

    /// <summary>From the top of the letters' room to the level that they stand on.</summary>
    private static int Rise(Font font) =>
        (int)Math.Round(font.Size * font.FontFamily.GetCellAscent(font.Style) / font.FontFamily.GetEmHeight(font.Style));
}
