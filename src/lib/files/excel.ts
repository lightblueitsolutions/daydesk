import type { Cell } from "./cell";
import { zipFile, type ZipEntry } from "./zip";

export type Sheet = {
  name: string;
  /** The width is in letters. `answers`: a column to fill in, yellow, where each cell offers these words to pick from. */
  columns: { head: string; width?: number; answers?: string[] }[];
  rows: AsyncIterable<Cell[]>;
};

/** What a sheet of Excel can hold, with its head. */
const MOST_ROWS = 1_048_575;
const MOST_LETTERS = 32_767;

const marks: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" };
/** Without the characters that XML doesn't allow at all, such as a bell. */
const safe = (text: string) =>
  text
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]|\p{Surrogate}/gu, "")
    .replace(/[&<>"]/g, (mark) => marks[mark]!);
const xml = (body: string) => `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n${body}`;
const main = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"';
const office = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const packages = "http://schemas.openxmlformats.org/package/2006";

/** A, B … Z, AA. */
const letters = (place: number): string =>
  (place >= 26 ? letters(Math.floor(place / 26) - 1) : "") + String.fromCharCode(65 + (place % 26));

/** Excel allows 31 letters and not all signs, and no name twice. */
function sheetName(name: string, taken: Set<string>, part: number) {
  const end = part > 1 ? ` ${part}` : "";
  const clean =
    name
      .replace(/[[\]:*?/\\]/g, " ")
      .replace(/^'+|'+$/g, "")
      .trim() || "Sheet";
  let made = clean.slice(0, 31 - end.length).trim() + end;
  for (let more = 2; taken.has(made.toLowerCase()); more++) made = `${clean.slice(0, 27)} ${more}`;
  taken.add(made.toLowerCase());
  return made;
}

/**
 * An Excel file, made while it is being read. A text is only ever a text there, so none of them can run as a formula.
 * Rows that don't fit in one sheet go on in the next.
 */
export const excelFile = (sheets: Sheet[], { most = MOST_ROWS } = {}) => zipFile(partsOf(sheets, most));

async function* partsOf(sheets: Sheet[], most: number): AsyncGenerator<ZipEntry> {
  const names: string[] = [];
  const taken = new Set<string>();
  // 0 is plain and 1 is the head of a column. 2 and 3 are the same in a column to fill in. The others come as they are met.
  const formats = new Map<string, number>();
  for (const { name, columns, rows } of sheets) {
    const all = rows[Symbol.asyncIterator]();
    let next = await all.next();
    for (let part = 1; part === 1 || !next.done; part++) {
      names.push(sheetName(name, taken, part));
      const lines = async function* () {
        yield xml(`<worksheet ${main}><sheetViews><sheetView workbookViewId="0">`);
        yield '<pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>';
        yield columns
          .map(
            ({ width = 16, answers }, place) =>
              `<col min="${place + 1}" max="${place + 1}" width="${width}"${answers ? ' style="2"' : ""} customWidth="1"/>`,
          )
          .join("");
        yield "</cols><sheetData>";
        yield rowOf(
          1,
          columns.map(({ head }) => ({ words: head })),
          (_, place) => (columns[place]?.answers ? 3 : 1),
        );
        let line = 1;
        // Many rows at a time: one by one they would take several times as long.
        let ready = "";
        for (; !next.done && line <= most; next = await all.next()) {
          ready += rowOf(++line, next.value, (cell, place) => (columns[place]?.answers ? 2 : styleOf(cell)));
          if (ready.length < 65_536) continue;
          yield ready;
          ready = "";
        }
        yield ready;
        yield `</sheetData><autoFilter ref="A1:${letters(columns.length - 1)}${line}"/>${choices(columns)}</worksheet>`;
      };
      yield { name: `xl/worksheets/sheet${names.length}.xml`, parts: lines() };
    }
  }
  const one = (name: string, body: string): ZipEntry => ({
    name,
    parts: (async function* () {
      yield xml(body);
    })(),
  });
  const kinds = "application/vnd.openxmlformats-officedocument.spreadsheetml";
  yield one(
    "xl/workbook.xml",
    `<workbook ${main} xmlns:r="${office}"><sheets>${names
      .map((name, place) => `<sheet name="${safe(name)}" sheetId="${place + 1}" r:id="rId${place + 1}"/>`)
      .join("")}</sheets></workbook>`,
  );
  yield one("xl/styles.xml", styles([...formats.keys()]));
  yield one(
    "xl/_rels/workbook.xml.rels",
    `<Relationships xmlns="${packages}/relationships">${names
      .map(
        (_, place) =>
          `<Relationship Id="rId${place + 1}" Type="${office}/worksheet" Target="worksheets/sheet${place + 1}.xml"/>`,
      )
      .join(
        "",
      )}<Relationship Id="rId${names.length + 1}" Type="${office}/styles" Target="styles.xml"/></Relationships>`,
  );
  yield one(
    "_rels/.rels",
    `<Relationships xmlns="${packages}/relationships"><Relationship Id="rId1" Type="${office}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
  );
  yield one(
    "[Content_Types].xml",
    `<Types xmlns="${packages}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="${kinds}.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="${kinds}.styles+xml"/>${names
      .map(
        (_, place) =>
          `<Override PartName="/xl/worksheets/sheet${place + 1}.xml" ContentType="${kinds}.worksheet+xml"/>`,
      )
      .join("")}</Types>`,
  );

  function styleOf({ value, format }: Cell) {
    if (value === undefined || !format) return 0;
    if (!formats.has(format)) formats.set(format, formats.size + 4);
    return formats.get(format)!;
  }
}

/** The words to pick from, down the whole column, so that a row someone adds has them too. */
function choices(columns: Sheet["columns"]) {
  const made = columns.flatMap(({ answers }, place) => {
    const at = letters(place);
    // Anything else can be typed too. What isn't clear is asked about when the file is read.
    return answers
      ? [
          `<dataValidation type="list" allowBlank="1" sqref="${at}2:${at}${MOST_ROWS}"><formula1>"${answers.map(safe).join(",")}"</formula1></dataValidation>`,
        ]
      : [];
  });
  return made.length ? `<dataValidations count="${made.length}">${made.join("")}</dataValidations>` : "";
}

function rowOf(line: number, cells: Cell[], styleOf: (cell: Cell, place: number) => number) {
  const made = cells.map((cell, place) => {
    const at = `r="${letters(place)}${line}" s="${styleOf(cell, place)}"`;
    return cell.value === undefined
      ? `<c ${at} t="inlineStr"><is><t xml:space="preserve">${safe(cell.words.slice(0, MOST_LETTERS))}</t></is></c>`
      : `<c ${at}><v>${cell.value}</v></c>`;
  });
  return `<row r="${line}">${made.join("")}</row>`;
}

function styles(formats: string[]) {
  const first = 164;
  const plain = 'fontId="0" fillId="0" borderId="0" xfId="0"';
  // The pale yellow of the light view (tokens.css, --warning-wash). A thin line keeps the cells apart, which a fill hides.
  const yellow =
    '<fill><patternFill patternType="solid"><fgColor rgb="FFFBF1D9"/><bgColor indexed="64"/></patternFill></fill>';
  const edge = (side: string) => `<${side} style="thin"><color indexed="22"/></${side}>`;
  return `<styleSheet ${main}><numFmts count="${formats.length + 1}"><numFmt numFmtId="${first}" formatCode="@"/>${formats
    .map((format, place) => `<numFmt numFmtId="${first + 1 + place}" formatCode="${safe(format)}"/>`)
    .join(
      "",
    )}</numFmts><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>${yellow}</fills><borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border><border>${["left", "right", "top", "bottom"].map(edge).join("")}<diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="${formats.length + 4}"><xf numFmtId="0" ${plain}/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/><xf numFmtId="0" fontId="0" fillId="2" borderId="1" xfId="0" applyFill="1" applyBorder="1"/><xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1"/>${formats
    .map((_, place) => `<xf numFmtId="${first + 1 + place}" ${plain} applyNumberFormat="1"/>`)
    .join("")}</cellXfs></styleSheet>`;
}
