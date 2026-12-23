import { join } from "node:path";
import PDFDocument from "pdfkit";
import type { Cell } from "./cell";

export type PdfTable = {
  title: string;
  /** Under the title: the period and what was chosen. */
  lines: string[];
  columns: { head: string; number?: boolean }[];
  rows: AsyncIterable<Cell[]>;
  /** At the bottom of every page, beside its number. */
  foot: string;
};

// A4 on its side, in points.
const PAGE = { width: 841.89, height: 595.28 };
const EDGE = 36;
const FOOT = PAGE.height - 24;
const [SIZE, LINE] = [9, 12];
const [ABOVE, BESIDE] = [4, 6];
/** As many rows decide how wide the columns are. */
const SAMPLE = 200;

const colour = (hex: string) => [1, 3, 5].map((at) => (parseInt(hex.slice(at, at + 2), 16) / 255).toFixed(3)).join(" ");
/** The light colours of tokens.css: --ink, --ink-muted, --line and --surface-sunken. */
export const paperColours = ["#121519", "#48525A", "#DADEE1", "#F4F5F6"] as const;
const [INK, MUTED, RULE, SHADE] = paperColours.map(colour);

const fonts = ["Regular", "Semibold"].map((weight) =>
  join(process.cwd(), "windows/src/DayDesk.Agent/Fonts", `SourceSans3-${weight}.ttf`),
);

/** What the library knows about a font, beyond its types. */
type Face = { id: string; ref: () => unknown; encode: (text: string) => [string[], { advanceWidth: number }[]] };

/** A font that writes letter by letter and remembers each one. The library works out every word, 30 times as slowly. */
function writer(document: PDFKit.PDFDocument, file: string) {
  const face = (document.font(file) as unknown as { _font: Face })._font;
  const known = new Map<string, { code: string; wide: number }>();
  const letter = (one: string) => {
    let found = known.get(one);
    if (!found) {
      const [codes, places] = face.encode(one);
      found = { code: codes.join(""), wide: places.reduce((sum, place) => sum + place.advanceWidth, 0) / 1000 };
      known.set(one, found);
    }
    return found;
  };
  return {
    face,
    codes: (text: string) => [...text].map((one) => letter(one).code).join(""),
    wide: (text: string, size: number) => [...text].reduce((sum, one) => sum + letter(one).wide, 0) * size,
  };
}
type Writer = ReturnType<typeof writer>;

/** Breaks a text into lines, between words, or inside one that is too long for a line of its own. */
function linesOf(text: string, room: number, { wide }: Writer, size = SIZE) {
  const lines: string[] = [];
  for (const row of text.split(/\r\n|[\n\r]/)) {
    let line = "";
    for (const word of row.split(/(?<=\s)/)) {
      if (wide((line + word).trimEnd(), size) <= room) {
        line += word;
        continue;
      }
      if (line) lines.push(line.trimEnd());
      line = "";
      for (const one of word) {
        if (line && wide((line + one).trimEnd(), size) > room) {
          lines.push(line);
          line = "";
        }
        line += one;
      }
    }
    lines.push(line.trimEnd());
  }
  return lines;
}

/** Shares the page out: each column gets what it needs, and when that is too much, the widest give way. */
function widthsOf(needs: number[], room: number) {
  const total = needs.reduce((sum, need) => sum + need, 0);
  if (total <= room) return needs.map((need) => need + ((room - total) * need) / total);
  let [low, high] = [0, Math.max(...needs)];
  for (let step = 0; step < 30; step++) {
    const most = (low + high) / 2;
    if (needs.reduce((sum, need) => sum + Math.min(need, most), 0) > room) high = most;
    else low = most;
  }
  return needs.map((need) => Math.min(need, low));
}

/** A table as a PDF, made while it is being read, so that a long one never stands in memory. */
export async function* pdfFile({ title, lines, columns, rows, foot }: PdfTable): AsyncGenerator<Uint8Array> {
  const document = new PDFDocument({ size: "A4", layout: "landscape", margin: 0, info: { Title: title }, lang: "en" });
  const [plain, bold] = fonts.map((file) => writer(document, file)) as [Writer, Writer];
  let marks: string[] = [];
  let page = 1;
  const shade = (x: number, y: number, width: number, height: number, ink = RULE!) =>
    marks.push(`${ink} rg ${[x, y, width, height].map((one) => one.toFixed(2)).join(" ")} re f`);
  const write = (text: string, x: number, y: number, how: { font?: Writer; size?: number; ink?: string } = {}) => {
    const { font = plain, size = SIZE, ink = INK } = how;
    if (text)
      marks.push(
        `BT ${ink} rg /${font.face.id} ${size} Tf 1 0 0 -1 ${x.toFixed(2)} ${(y + size).toFixed(2)} Tm <${font.codes(text)}> Tj ET`,
      );
  };
  const finish = () => {
    write(foot, EDGE, FOOT, { ink: MUTED, size: 8 });
    const number = `Page ${page}`;
    write(number, PAGE.width - EDGE - plain.wide(number, 8), FOOT, { ink: MUTED, size: 8 });
    const used = (document.page as unknown as { fonts: Record<string, unknown> }).fonts;
    for (const { face } of [plain, bold]) used[face.id] = face.ref();
    (document as unknown as { addContent: (marks: string) => void }).addContent(marks.join("\n"));
    marks = [];
  };
  function* made() {
    for (let part = document.read(); part; part = document.read()) yield part as Uint8Array;
  }

  // The first rows say how much room each column needs.
  const all = rows[Symbol.asyncIterator]();
  const sample: Cell[][] = [];
  while (sample.length < SAMPLE) {
    const next = await all.next();
    if (next.done) break;
    sample.push(next.value);
  }
  const needs = columns.map(({ head }, place) =>
    Math.max(
      bold.wide(head, SIZE),
      // Room for three letters more, for a longer number further on.
      ...sample.map((row) => plain.wide(row[place]!.words, SIZE) + plain.wide("000", SIZE)),
    ),
  );
  const widths = widthsOf(
    needs.map((need) => need + 2 * BESIDE),
    PAGE.width - 2 * EDGE,
  );
  const starts = widths.map((_, place) => EDGE + widths.slice(0, place).reduce((sum, one) => sum + one, 0));

  let y = EDGE - 6;
  write(title, EDGE, y, { font: bold, size: 16 });
  y += 24;
  for (const line of lines.flatMap((one) => linesOf(one, PAGE.width - 2 * EDGE, plain))) {
    write(line, EDGE, y, { ink: MUTED });
    y += LINE;
  }
  y += 8;

  const draw = (row: string[][], font: Writer, place: { from: number; to: number }) => {
    row.forEach((cell, column) =>
      cell.slice(place.from, place.to).forEach((line, number) => {
        const room = widths[column]! - 2 * BESIDE;
        const x = starts[column]! + BESIDE + (columns[column]!.number ? room - font.wide(line, SIZE) : 0);
        write(line, x, y + ABOVE + number * LINE - 1, { font });
      }),
    );
  };
  const broken = (words: string[], font: Writer) =>
    words.map((one, column) => linesOf(one, widths[column]! - 2 * BESIDE, font));
  const heads = broken(
    columns.map(({ head }) => head),
    bold,
  );
  const headHeight = Math.max(...heads.map((head) => head.length)) * LINE + 2 * ABOVE;
  const drawHeads = () => {
    shade(EDGE, y, PAGE.width - 2 * EDGE, headHeight, SHADE);
    draw(heads, bold, { from: 0, to: Infinity });
    y += headHeight;
    shade(EDGE, y, PAGE.width - 2 * EDGE, 0.75);
  };
  drawHeads();
  const bottom = FOOT - 10;
  const turn = () => {
    finish();
    document.addPage();
    page++;
    y = EDGE - 6;
    drawHeads();
  };

  const rest = { [Symbol.asyncIterator]: () => all };
  async function* everything() {
    yield* sample;
    yield* rest;
  }
  for await (const row of everything()) {
    const cells = broken(
      row.map((cell) => cell.words),
      plain,
    );
    const tall = Math.max(...cells.map((cell) => cell.length));
    if (y + tall * LINE + 2 * ABOVE > bottom && y > EDGE - 6 + headHeight) {
      turn();
      yield* made();
    }
    // A row taller than a page goes on in the next one.
    for (let from = 0; from < tall;) {
      const fits = Math.max(1, Math.floor((bottom - y - 2 * ABOVE) / LINE));
      draw(cells, plain, { from, to: from + fits });
      y += Math.min(fits, tall - from) * LINE + 2 * ABOVE;
      from += fits;
      if (from < tall) turn();
    }
    shade(EDGE, y, PAGE.width - 2 * EDGE, 0.5);
  }
  finish();
  document.end();
  for await (const part of document) yield part as Uint8Array;
}
