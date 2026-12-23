import { mostRows, verdicts, type SheetRow } from "./list";

const mostBytes = 2_000_000;

/** The cells of a spreadsheet, read in the browser: the file itself never leaves it. */
export async function readCells(file: File): Promise<{ cells: string[][] } | { problem: string }> {
  if (!file.size) return { problem: "Choose a spreadsheet." };
  if (file.size > mostBytes) return { problem: "This file is too big. 2 MB is the most." };
  const kind = /\.(xlsx|csv)$/i.exec(file.name)?.[1]?.toLowerCase();
  if (!kind) return { problem: "Choose an .xlsx or .csv file." };
  try {
    return { cells: kind === "csv" ? csvCells(await file.text()) : await xlsxCells(file) };
  } catch {
    return { problem: "This file can't be read. Save it again as .xlsx or .csv." };
  }
}

export async function readList(file: File): Promise<{ rows: SheetRow[] } | { problem: string }> {
  const read = await readCells(file);
  if ("problem" in read) return read;
  const rows = listRows(read.cells);
  if (!rows.length)
    return { problem: "Nothing found in this file. It needs an app or website and a group in each row." };
  if (rows.length > mostRows) return { problem: "This file has too many rows. 5,000 is the most at a time." };
  return { rows };
}

async function xlsxCells(file: File) {
  // Loaded only when someone imports.
  const { readSheet } = await import("read-excel-file/universal-single-thread");
  const sheet = await readSheet(file);
  return sheet.map((row) =>
    // Excel keeps a day as a moment, at midnight in London.
    row.map((cell) => (cell === null ? "" : cell instanceof Date ? cell.toISOString().slice(0, 10) : String(cell))),
  );
}

/** Cells of a CSV file. Excel writes semicolons in some countries, and a cell in quotes can hold anything. */
export function csvCells(text: string): string[][] {
  const plain = text.replace(/^\uFEFF/, "");
  const firstLine = plain.slice(0, plain.search(/[\r\n]|$/));
  const between = [",", ";", "\t"].toSorted((a, b) => firstLine.split(b).length - firstLine.split(a).length)[0]!;
  const rows: string[][] = [[""]];
  let quoted = false;
  for (let at = 0; at < plain.length; at++) {
    const letter = plain[at]!;
    const row = rows.at(-1)!;
    if (quoted) {
      if (letter !== '"') row[row.length - 1] += letter;
      else if (plain[at + 1] === '"') row[row.length - 1] += plain[++at]!;
      else quoted = false;
    } else if (letter === '"' && !row.at(-1)) quoted = true;
    else if (letter === between) row.push("");
    else if (letter === "\n") rows.push([""]);
    else if (letter !== "\r") row[row.length - 1] += letter;
  }
  return rows;
}

/** Finds the two columns by their heads, or takes the first two. Rows keep the number they have in the file. */
export function listRows(cells: string[][]): SheetRow[] {
  const tidy = cells.map((row) => row.map((cell) => cell.trim()));
  const first = tidy.findIndex((row) => row.some(Boolean));
  if (first < 0) return [];
  const heads = tidy[first]!.map((head) => head.toLowerCase());
  const isVerdict = (cell = "") => verdicts.some((verdict) => verdict === cell);
  const groupHead = heads.findIndex((head) => /^group$|productiv/.test(head) && !isVerdict(head));
  const nameHead = heads.findIndex((head) => /^(app|website|site|name)\b/.test(head));
  const hasHeads = groupHead >= 0 && nameHead >= 0 && groupHead !== nameHead;
  const [name, group] = hasHeads ? [nameHead, groupHead] : [0, 1];
  return tidy.flatMap((row, at) =>
    row.some(Boolean) && !(hasHeads && at === first)
      ? [{ row: at + 1, name: (row[name] ?? "").slice(0, 300), group: (row[group] ?? "").slice(0, 40) }]
      : [],
  );
}
