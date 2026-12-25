import type { Words } from "@/modules/words/words";
import { mostRows, verdicts, type EntryKind, type SheetRow } from "./list";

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

export async function readList(file: File, words: Words): Promise<{ rows: SheetRow[] } | { problem: string }> {
  const read = await readCells(file);
  if ("problem" in read) return read;
  const rows = listRows(read.cells, words);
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

/** The columns of the sheet, by what their heads start with. */
const columns: Record<Exclude<keyof SheetRow, "row">, RegExp> = {
  profile: /^(productivity )?profile\b/,
  covers: /^(applies to|covers|who|for)\b/,
  kind: /^(kind|type)\b/,
  name: /^(app|website|site|name)\b/,
  group: /^group$|productiv/,
};

const kindSaid: [RegExp, EntryKind][] = [
  [/^(app|application|program|software)$/, "app"],
  [/^(website|site|web|web ?site|address)$/, "site"],
  [/^(kind of website|website kind|category)$/, "category"],
  [/^(name contains|contains|part of (a |the )?name|word)$/, "word"],
  [/^(everything else|all else|the rest|rest|others?)$/, "rest"],
];
/** What the database calls it. A word that means nothing goes as it is, so that the answer can name it. */
const kindOf = (said: string) => {
  const plain = said.toLowerCase().replace(/\s+/g, " ");
  return kindSaid.find(([form]) => form.test(plain))?.[1] ?? said;
};

/** "Department: Billing; DEV-004" in DayDesk's own words, because each customer can call these things differently. */
export function coversOf(said: string, words: Words) {
  const own = (["location", "area", "team"] as const).flatMap((word) =>
    [words[word].one, words[word].many].map((called) => [called, word] as const),
  );
  const called = new Map<string, string>([
    ...own,
    ["employee", "person"],
    ["user", "person"],
    ["pc", "device"],
    ["computer", "device"],
  ]);
  return said
    .split(/[;\n]/)
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part) => {
      const [, before, name] = /^([^:]+?)\s*:\s*(.*)$/.exec(part) ?? [];
      const word = before && called.get(before.toLowerCase());
      return word ? `${word}: ${name}` : part;
    })
    .join("; ");
}

/** Finds the columns by their heads, or takes the first two as name and group. Rows keep the number they have in the
 * file. */
export function listRows(cells: string[][], words: Words): SheetRow[] {
  const tidy = cells.map((row) => row.map((cell) => cell.trim()));
  const first = tidy.findIndex((row) => row.some(Boolean));
  if (first < 0) return [];
  const heads = tidy[first]!.map((head) => head.toLowerCase());
  const isVerdict = (cell: string) => verdicts.some((verdict) => verdict === cell);
  const at = Object.fromEntries(
    Object.entries(columns).map(([name, form]) => [
      name,
      heads.findIndex((head) => form.test(head) && !isVerdict(head)),
    ]),
  ) as Record<keyof typeof columns, number>;
  const hasHeads = at.name >= 0 && at.group >= 0;
  const place = hasHeads ? at : { profile: -1, covers: -1, kind: -1, name: 0, group: 1 };
  return tidy.flatMap((row, line) => {
    if (!row.some(Boolean) || (hasHeads && line === first)) return [];
    const cell = (name: keyof typeof columns, most: number) => (row[place[name]] ?? "").slice(0, most);
    const kind = kindOf(cell("kind", 40));
    return [
      {
        row: line + 1,
        profile: cell("profile", 80),
        covers: coversOf(cell("covers", 2000), words),
        kind,
        name: kind === "rest" ? "*" : cell("name", 300),
        group: cell("group", 40),
      },
    ];
  });
}
