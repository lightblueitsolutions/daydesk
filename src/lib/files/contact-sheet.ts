import { join } from "node:path";
import PDFDocument from "pdfkit";
import { paperColours } from "./pdf";

type SheetPicture = {
  words: string;
  /** Nothing when the picture is gone. */
  jpeg?: Buffer;
};
export type ContactSheet = {
  title: string;
  /** Whose and when. */
  line: string;
  /** At the bottom of every page, beside its number. */
  foot: string;
  pictures: AsyncIterable<SheetPicture>;
};

// A4 on its side, in points.
const PAGE = { width: 841.89, height: 595.28 };
const EDGE = 36;
const FOOT = PAGE.height - 24;
const TOP = 80;
const [ACROSS, DOWN, GAP] = [4, 3, 10];
const WIDE = (PAGE.width - 2 * EDGE - (ACROSS - 1) * GAP) / ACROSS;
/** The shape of a screen. */
const TALL = (WIDE * 9) / 16;
const STEP = (FOOT - 10 - TOP) / DOWN;

const [INK, MUTED, RULE, SHADE] = paperColours as readonly string[];
const font = (weight: string) => join(process.cwd(), "windows/src/DayDesk.Agent/Fonts", `SourceSans3-${weight}.ttf`);

/** Small pictures side by side, each with its words, as a PDF that is made while it is being read. */
export async function* contactSheet({ title, line, foot, pictures }: ContactSheet): AsyncGenerator<Uint8Array> {
  const document = new PDFDocument({ size: "A4", layout: "landscape", margin: 0, info: { Title: title }, lang: "en" });
  document.registerFont("plain", font("Regular")).registerFont("bold", font("Semibold"));
  const write = (words: string, x: number, y: number, ink = INK!, size = 9, width = PAGE.width - 2 * EDGE) =>
    document
      .font("plain")
      .fontSize(size)
      .fillColor(ink)
      .text(words, x, y, { width, height: size + 3, ellipsis: true });
  let page = 0;
  const begin = () => {
    if (page++) document.addPage();
    document
      .font("bold")
      .fontSize(16)
      .fillColor(INK!)
      .text(title, EDGE, EDGE - 6, { lineBreak: false });
    write(line, EDGE, EDGE + 18, MUTED);
    write(foot, EDGE, FOOT, MUTED, 8, PAGE.width / 2);
    const number = `Page ${page}`;
    write(number, PAGE.width - EDGE - document.fontSize(8).widthOfString(number) - 1, FOOT, MUTED, 8);
  };
  begin();
  let place = 0;
  for await (const { words, jpeg } of pictures) {
    if (place === ACROSS * DOWN) {
      begin();
      place = 0;
      for (let part = document.read(); part; part = document.read()) yield part as Uint8Array;
    }
    const x = EDGE + (place % ACROSS) * (WIDE + GAP);
    const y = TOP + Math.floor(place / ACROSS) * STEP;
    document.rect(x, y, WIDE, TALL).fill(SHADE!);
    if (jpeg) document.image(jpeg, x, y, { fit: [WIDE, TALL], align: "center", valign: "center" });
    else write("Not in the file store any more", x + 8, y + 8, MUTED, 8, WIDE - 16);
    document.rect(x, y, WIDE, TALL).lineWidth(0.5).stroke(RULE!);
    write(words, x, y + TALL + 4, INK, 9, WIDE);
    place++;
  }
  document.end();
  for await (const part of document) yield part as Uint8Array;
}
