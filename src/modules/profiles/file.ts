import type { Words } from "@/modules/words/words";
import { mostRows, verdicts, type EntryKind, type SheetRow } from "./list";

const mostBytes = 2_000_000;

export type Tab = { name: string; cells: string[][] };
/** Every tab of a spreadsheet, read in the browser: the file itself never leaves it. */
export async function readTabs(file: File): Promise<{ tabs: Tab[] } | { problem: string }> {
  if (!file.size) return { problem: "Choose a spreadsheet." };
  if (file.size > mostBytes) return { problem: "This file is too big. 2 MB is the most." };
  const kind = /\.(xlsx|csv)$/i.exec(file.name)?.[1]?.toLowerCase();
  if (!kind) return { problem: "Choose an .xlsx or .csv file." };
  try {
    return {
      tabs: kind === "csv" ? [{ name: "", cells: csvCells(textOf(await file.arrayBuffer())) }] : await xlsxTabs(file),
    };
  } catch {
    return { problem: "This file can't be read. Save it again as .xlsx or .csv." };
  }
}
/** Only the cells of the first tab. */
export async function readCells(file: File): Promise<{ cells: string[][] } | { problem: string }> {
  const read = await readTabs(file);
  return "problem" in read ? read : { cells: read.tabs[0]?.cells ?? [] };
}

/** The older kind of sheet, with a row for each answer and a column "Group". DayDesk gave it out until 27 December 2026. */
export function readList(cells: string[][], words: Words): { rows: SheetRow[] } | { problem: string } {
  const rows = listRows(cells, words);
  if (!rows)
    return {
      problem:
        "This isn't the sheet from this page. Download it here, fill in the yellow part and upload the same file.",
    };
  if (!rows.length)
    return { problem: "Nothing found in this file. It needs an app or website and a group in each row." };
  if (rows.length > mostRows) return { problem: "This file has too many rows. 5,000 is the most at a time." };
  return { rows };
}

/** Excel saves a CSV file in more than one way: as Unicode, or in the older letters of Windows. */
export function textOf(bytes: ArrayBuffer): string {
  const [first, second] = new Uint8Array(bytes);
  if (first === 0xff && second === 0xfe) return new TextDecoder("utf-16le").decode(bytes);
  if (first === 0xfe && second === 0xff) return new TextDecoder("utf-16be").decode(bytes);
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("windows-1252").decode(bytes);
  }
}

async function xlsxTabs(file: File): Promise<Tab[]> {
  // Loaded only when someone imports.
  const { default: readAll } = await import("read-excel-file/universal-single-thread");
  const tabs = await readAll(file);
  return tabs.map(({ sheet, data }) => ({
    name: sheet,
    cells: data.map((row) =>
      // Excel keeps a day as a moment, at midnight in London.
      row.map((cell) => (cell === null ? "" : cell instanceof Date ? cell.toISOString().slice(0, 10) : String(cell))),
    ),
  }));
}

/** Cells of a CSV file. Excel writes semicolons in some countries, and a cell in quotes can hold anything. */
export function csvCells(text: string): string[][] {
  const unmarked = text.replace(/^\uFEFF/, "");
  // Excel's own way to say what stands between the cells. The line stays, empty, so that rows keep their numbers.
  const said = /^"?sep=(.)"?(?=\r?\n)/i.exec(unmarked);
  const plain = said ? unmarked.slice(said[0].length) : unmarked;
  const firstLine = plain.slice(0, plain.search(/[\r\n]|$/));
  const between =
    said?.[1] ?? [",", ";", "\t"].toSorted((a, b) => firstLine.split(b).length - firstLine.split(a).length)[0]!;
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

/** The columns of the sheet, by what their heads start with. Each head is for the first of them that it fits. */
const columns: Record<Exclude<keyof SheetRow, "row">, RegExp> = {
  profile: /^(productivity )?profiles?\b/,
  covers: /^(applies to|covers|who|for)\b/,
  kind: /^(kind|type)\b/,
  name: /^(apps?|applications?|programs?|software|websites?|sites?|names?)\b/,
  group: /^group\b|productiv/,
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

/** Finds the columns by their heads, also under a title, or takes the first two as name and group. Rows keep the number they
 * have in the file. Nothing: it can't tell what is what. */
export function listRows(cells: string[][], words: Words): SheetRow[] | undefined {
  const tidy = cells.map((row) => row.map((cell) => cell.trim()));
  const isVerdict = (cell = "") => verdicts.some((verdict) => verdict === cell.toLowerCase());
  const kinds = Object.keys(columns) as (keyof typeof columns)[];
  const placesIn = (row: string[]) => {
    const heads = row.map((cell) =>
      isVerdict(cell) ? undefined : kinds.find((kind) => columns[kind].test(cell.toLowerCase())),
    );
    return Object.fromEntries(kinds.map((kind) => [kind, heads.indexOf(kind)])) as Record<keyof typeof columns, number>;
  };
  const headsAt = tidy.slice(0, 10).findIndex((row) => {
    const at = placesIn(row);
    return at.name >= 0 && at.group >= 0;
  });
  const filled = tidy.filter((row) => row.some(Boolean));
  if (headsAt < 0 && filled.length && !filled.some(([, group]) => isVerdict(group))) return;
  const place = headsAt < 0 ? { profile: -1, covers: -1, kind: -1, name: 0, group: 1 } : placesIn(tidy[headsAt]!);
  return tidy.flatMap((row, line) => {
    if (!row.some(Boolean) || line <= headsAt) return [];
    const cell = (name: keyof typeof columns, most: number) => (row[place[name]] ?? "").slice(0, most);
    const kind = kindOf(cell("kind", 40));
    return [
      {
        row: line + 1,
        // The database knows the list for everyone by this name.
        profile: cell("profile", 80).replace(/^whole company$/i, "Company list"),
        covers: coversOf(cell("covers", 2000), words),
        kind,
        name: kind === "rest" ? "*" : cell("name", 300),
        group: cell("group", 40),
      },
    ];
  });
}
