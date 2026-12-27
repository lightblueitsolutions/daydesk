import type { Words } from "@/modules/words/words";
import type { Job } from "./actions";
import { categoryOf, entryFor, guessKind, judge, keyOf, longestName, suggestionsFor, tidyName } from "./draft";
import {
  freeName,
  linesOf,
  listName,
  pickName,
  pickOf,
  picksOn,
  placeName,
  verdictWords,
  type Category,
  type Entry,
  type EntryKind,
  type Line,
  type ProfilesPage,
  type UsedRow,
  type UsedThere,
  type Verdict,
} from "./list";
import { guessFor } from "./suggestions";

/** The sheet that comes filled: a row for each app and website that was used, and a column for each counter, team or profile, with the
 * answers that count there. One of them alone has the column "Is it work here?". */
export type SheetColumn = {
  key: string;
  head: string;
  entries: Entry[];
  used: UsedThere;
};
export type SheetLine = {
  kind: EntryKind;
  name: string;
  what: string;
  minutes: number;
  /** One for each column. */
  answers: (Verdict | null)[];
};
export const question = "Is it work here?";
export const nameHead = "App or website";
export const heads = [nameHead, "What it is", "Used in 30 days"] as const;
/** The last tab says to whom each column belongs, so that a name can be changed in DayDesk or in the sheet meanwhile. */
export const keysTab = "Leave this as it is";
/** At most so many columns side by side. More would be slow to make and hard to read. */
export const mostColumns = 40;

/** What stands over the column of a line, never twice the same. */
export function columnHeads(lines: Line[], words: Words): string[] {
  const taken = new Set<string>();
  return lines.map((line) => {
    const picks = "profile" in line ? picksOn(line.profile.scope, "include").map((pick) => pickName(pick, words)) : [];
    const base =
      "place" in line
        ? placeName(line.place)
        : line.profile.id === null || !picks.length || picks.length > 2
          ? listName(line.profile.name)
          : picks.join(" and ");
    let head = base;
    for (let n = 2; taken.has(head.toLowerCase()); n++) head = `${base} (${n})`;
    taken.add(head.toLowerCase());
    return head;
  });
}

export function sheetLines(columns: SheetColumn[], categories: Category[]): SheetLine[] {
  const filled = columns.map(({ entries, used }) => ({
    used,
    // A profile in use keeps what it says. Only where nothing is answered yet the suggestions stand in the cells.
    entries: entries.length ? entries : suggestionsFor(used, { entries, refused: new Set(), categories }),
    isNew: !entries.length,
  }));
  const rows = new Map<string, SheetLine>();
  const found = new Map<string, UsedRow>();
  filled.forEach(({ used, entries, isNew }, at) => {
    const offered = isNew ? [] : suggestionsFor(used, { entries, refused: new Set(), categories });
    for (const row of used.rows) {
      const key = keyOf(row);
      const kind = row.kind === "site" ? categoryOf(row.name, categories) : undefined;
      if (!rows.has(key))
        rows.set(key, {
          ...{ kind: row.kind, name: row.name, minutes: 0 },
          what: kind ?? guessFor(row).what,
          answers: columns.map(() => null),
        });
      found.set(key, row);
      const line = rows.get(key)!;
      line.minutes += row.minutes;
      line.answers[at] = entryFor(row, entries, categories)?.verdict ?? null;
      if (columns.length > 1 || line.answers[at]) continue;
      const { verdict, because } = judge(row, entries, categories);
      const offer = offered.find((one) => keyOf(one) === key);
      if (verdict && because !== "entry")
        line.what += `. ${verdictWords[verdict]} ${because === "rest" ? "like everything else here" : "for another profile that counts here"}`;
      else if (offer) line.what += `. DayDesk suggests ${verdictWords[offer.verdict].toLowerCase()}`;
    }
  });
  // Used in one place only, it has an answer in the other columns too: the one that would count there. A suggestion never goes against
  // the whole company.
  const company = columns.find(({ key }) => key === "company")?.entries ?? [];
  for (const [key, row] of found)
    filled.forEach(({ entries, isNew }, at) => {
      const isElsewhere = isNew && columns[at]!.key !== "company" && entryFor(row, company, categories);
      rows.get(key)!.answers[at] ??=
        entryFor(row, entries, categories)?.verdict ?? (isNew && !isElsewhere ? (guessFor(row).verdict ?? null) : null);
    });
  // The whole company's time holds that of every other column.
  if (columns.length > 1)
    for (const row of columns.find(({ key }) => key === "company")?.used.rows ?? [])
      rows.get(keyOf(row))!.minutes = row.minutes;
  const used = [...rows.values()].sort((a, b) => b.minutes - a.minutes);
  // Whole kinds of website come next, and then what has an answer and wasn't used.
  const kinds = categories.map(({ name, sites }): SheetLine => ({
    ...{ kind: "category", name, minutes: 0, answers: columns.map(() => null) },
    what: `Kind of website: ${sites.slice(0, 3).join(", ")} and others`,
  }));
  const further = new Map(kinds.map((line) => [keyOf(line), line]));
  filled.forEach(({ entries }, at) => {
    for (const entry of entries) {
      const key = keyOf(entry);
      if (entry.kind === "rest") continue;
      const line = rows.get(key) ?? further.get(key);
      if (line) line.answers[at] = entry.verdict;
      else
        further.set(key, {
          ...{ kind: entry.kind, name: entry.name, minutes: 0 },
          what: entry.kind === "word" ? "Every name with this in it" : "Not used in the last 30 days",
          answers: columns.map((_, n) => (n === at ? entry.verdict : null)),
        });
    }
  });
  return [...used, ...further.values()];
}

/** The name as it stands in the sheet. Only a part of a name is told apart, by the words before it. */
export const nameInSheet = ({ kind, name }: Pick<SheetLine, "kind" | "name">) =>
  kind === "word" ? `Name contains ${name}` : name;

/** What a filled sheet says. */
export type Answer = { row: number; kind: EntryKind | null; name: string; verdict: Verdict };
export type Unclear = Omit<Answer, "verdict"> & { said: string };
export type ReadColumn = { line: Line; head: string; answers: Answer[]; unclear: Unclear[] };
export type ReadSheet = {
  columns: ReadColumn[];
  /** Heads that are no counter, team or profile here. */
  unknown: string[];
};

const said: [RegExp, Verdict][] = [
  [/^(productive|p|yes|y|work)$/, "productive"],
  [/^(neutral|n\/a|neither)$/, "neutral"],
  [/^(unproductive|un-productive|not productive|u|no|not work)$/, "unproductive"],
];
export const verdictOf = (cell: string) => said.find(([form]) => form.test(cell.trim().toLowerCase()))?.[1];

/** Reads the filled sheet. Nothing: this is another kind of sheet. `single`: whose sheet it is when the file doesn't say, as in a CSV file. */
export function readFilled(
  tabs: { name: string; cells: string[][] }[],
  page: Pick<ProfilesPage, "places" | "profiles">,
  { words, categories, single }: { words: Words; categories: Category[]; single?: string },
): ReadSheet | undefined {
  const cells = tabs[0]?.cells.map((row) => row.map((cell) => cell.trim())) ?? [];
  const at = cells
    .slice(0, 10)
    .findIndex((row) => row[0]?.toLowerCase() === nameHead.toLowerCase() && !row.some((head) => /^group$/i.test(head)));
  if (at < 0) return;
  const lines = linesOf(page);
  const known = columnHeads(lines, words);
  const kept = tabs.find(({ name }) => name === keysTab)?.cells ?? [];
  const keys = new Map(kept.map(([head = "", key = ""]) => [head.trim().toLowerCase(), key.trim()]));
  const apps = new Set(kept.filter(([, key]) => key === "app").map(([name = ""]) => name.trim().toLowerCase()));
  /** What was a counter without a profile can have one since. */
  const byKey = (key: string | undefined) => {
    if (!key) return;
    const [, id] = key.split(":");
    return (
      lines.find((line) => line.key === key) ??
      lines.find(
        (line) =>
          id && "profile" in line && picksOn(line.profile.scope, "include").some((pick) => pick.target_id === id),
      )
    );
  };
  const kindOf = (name: string): Pick<Answer, "kind" | "name"> => {
    const [, word] = /^name contains\s+"?(.+?)"?$/i.exec(name) ?? [];
    if (word) return { kind: "word", name: word };
    const category = categories.find((one) => one.name.toLowerCase() === name.toLowerCase());
    if (category) return { kind: "category", name: category.name };
    const kind = apps.has(name.toLowerCase()) ? "app" : guessKind(name);
    return { kind: apps.has(name.toLowerCase()) ? "app" : null, name: tidyName(kind, name) };
  };
  const columns: ReadColumn[] = [];
  const unknown: string[] = [];
  cells[at]!.forEach((head, place) => {
    const called = head.toLowerCase();
    if (!head || heads.some((one) => one.toLowerCase() === called)) return;
    const key = keys.get(called) ?? (called === question.toLowerCase() ? single : undefined);
    const line = byKey(key) ?? lines[known.findIndex((one) => one.toLowerCase() === called)];
    if (!line || columns.some((column) => column.line === line)) return void unknown.push(head);
    const column: ReadColumn = { line, head: known[lines.indexOf(line)]!, answers: [], unclear: [] };
    cells.forEach((row, n) => {
      const name = row[0] ?? "";
      const cell = row[place] ?? "";
      if (n <= at || !name || !cell) return;
      const about = { row: n + 1, ...kindOf(name.slice(0, 300)) };
      const verdict = verdictOf(cell);
      if (verdict && about.name.length <= longestName) column.answers.push({ ...about, verdict });
      else column.unclear.push({ ...about, said: verdict ? "a name that is too long" : cell.slice(0, 60) });
    });
    columns.push(column);
  });
  return { columns, unknown };
}

/** What to save of it. An answer that its kind of website gives already isn't said twice, so that it can still be changed for the whole
 * kind at once. */
export function jobsOf(columns: ReadColumn[], page: Pick<ProfilesPage, "profiles">, categories: Category[]): Job[] {
  const taken = page.profiles.flatMap(({ name }) => (name ? [name] : []));
  return columns
    .filter(({ answers }) => answers.length > 0)
    .map(({ line, answers }) => {
      const wide = answers.flatMap(({ kind, name, verdict }) => (kind === "category" ? [{ kind, name, verdict }] : []));
      const changes = answers
        .filter(({ kind, name, verdict }) => {
          if (kind !== null || guessKind(name) !== "site") return true;
          return entryFor({ kind: "site", name, also: [] }, wide, categories)?.verdict !== verdict;
        })
        .map(({ kind, name, verdict }) => ({ kind, name, verdict }));
      if ("profile" in line) return { which: line.profile.id ?? "company", typed: { changes } };
      const name = freeName([line.place.name], taken);
      taken.push(name);
      return { which: "new", typed: { name, scope: [pickOf(line.place)], changes } };
    });
}
