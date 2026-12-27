import type { Category, Entry, EntryChange, EntryKind, Minutes, UsedRow, UsedThere, Verdict } from "./list";
import { guessedKinds, guessFor } from "./suggestions";

/** What is on a list while someone changes it. Nothing is saved before they press Save. */
export type DraftEntry = Entry & {
  /** We only guess whether it is an app or a website, so the database decides. */
  isGuess?: true;
};
/** Without an answer it is only a name that someone typed. */
export type Named = Pick<DraftEntry, "kind" | "name" | "isGuess">;

/** The same as the database tells apart. */
export const keyOf = ({ kind, name }: Pick<Entry, "kind" | "name">) => `${kind} ${name.trim().toLowerCase()}`;

const address = /^(https?:\/\/)?([\p{L}\d-]+\.)+\p{L}[\p{L}\d-]*(:\d+)?([/?#].*)?$/iu;
/** An address is a website, unless it ends the way a program does. */
export const guessKind = (name: string): "app" | "site" =>
  address.test(name.trim()) && !/\.(exe|root)$/i.test(name.trim()) ? "site" : "app";

/** A website goes by its bare address. */
export const tidyName = (kind: EntryKind, name: string) => {
  const plain = name.trim().replace(/\s+/g, " ");
  return kind === "site"
    ? plain
        .toLowerCase()
        .replace(/^https?:\/\//, "")
        .replace(/^www\./, "")
        .replace(/[/?#:].*$/, "")
    : plain;
};
export const longestName = 120;

export const namedBy = (typed: string): Named => {
  const kind = guessKind(typed);
  return { kind, name: tidyName(kind, typed), isGuess: true };
};

/** With this answer about one name in place of the one before. Without a verdict it goes. */
export const withAnswer = (entries: DraftEntry[], about: Named, verdict: Verdict | null): DraftEntry[] => [
  ...entries.filter((entry) => keyOf(entry) !== keyOf(about)),
  ...(verdict ? [{ ...about, verdict }] : []),
];

/** Only what differs from what is saved, so that nobody undoes what someone else did meanwhile. */
export function changesOf(saved: Entry[], draft: DraftEntry[]): EntryChange[] {
  const was = new Map(saved.map((entry) => [keyOf(entry), entry]));
  const now = new Set(draft.map(keyOf));
  return [
    ...saved.filter((entry) => !now.has(keyOf(entry))).map(({ kind, name }) => ({ kind, name, verdict: null })),
    ...draft
      .filter((entry) => was.get(keyOf(entry))?.verdict !== entry.verdict)
      .map(({ kind, name, verdict, isGuess }) => ({ kind: isGuess ? null : kind, name, verdict })),
  ];
}

export const restOf = (draft: Entry[]) => draft.find(({ kind }) => kind === "rest")?.verdict ?? null;
export const rest: Named = { kind: "rest", name: "*" };

const plainApp = (name: string) =>
  name
    .trim()
    .toLowerCase()
    .replace(/\.(exe|root)$/, "");
/** "m.youtube.com", "youtube.com", "com". */
const partsOf = (site: string) => {
  const parts = site.toLowerCase().split(".");
  return parts.map((_, from) => parts.slice(from).join("."));
};
export const categoryOf = (site: string, categories: Category[]) => {
  const parts = partsOf(site);
  return categories.find(({ sites }) => parts.some((part) => sites.includes(part)))?.name;
};

/** The entry that decides about something that was used, in the order of the database (app.said): its own name, then the kind of
 * website it is, then a part of its name. What is said about everything else isn't among them. */
export function entryFor(
  row: Pick<UsedRow, "kind" | "name" | "also">,
  entries: DraftEntry[],
  categories: Category[],
): DraftEntry | undefined {
  const of = (kind: EntryKind) => entries.filter((entry) => entry.kind === kind);
  const longest = (some: DraftEntry[]) => some.toSorted((a, b) => b.name.length - a.name.length)[0];
  const name = row.name.toLowerCase();
  const words = () => longest(of("word").filter((entry) => name.includes(entry.name.toLowerCase())));
  if (row.kind === "app") {
    const called = [plainApp(name), ...row.also];
    const apps = of("app");
    return (
      apps.find((entry) => entry.name.toLowerCase() === name) ??
      apps.find((entry) => called.includes(plainApp(entry.name))) ??
      words()
    );
  }
  const parts = partsOf(name);
  const category = categoryOf(name, categories)?.toLowerCase();
  return (
    longest(of("site").filter((entry) => parts.includes(entry.name.toLowerCase()))) ??
    of("category").find((entry) => entry.name.toLowerCase() === category) ??
    words()
  );
}

/** What DayDesk would answer where nobody has: about whole kinds of website, and about what was used and it knows. Never where a wider
 * profile has an answer, because that one counts already. */
export function suggestionsFor(
  used: UsedThere,
  { entries, refused, categories }: { entries: DraftEntry[]; refused: ReadonlySet<string>; categories: Category[] },
): Entry[] {
  const has = new Set(entries.map(keyOf));
  const isFree = (entry: Entry) => !has.has(keyOf(entry)) && !refused.has(keyOf(entry));
  const kinds = categories
    .filter(({ name }) => !used.kinds.some((kind) => kind.name === name))
    .flatMap(({ name }): Entry[] => {
      const verdict = guessedKinds[name];
      return verdict ? [{ kind: "category", name, verdict }] : [];
    })
    .filter(isFree);
  const known = [...entries, ...kinds];
  const isAll = restOf(entries) !== null;
  const names = used.rows.flatMap((row): Entry[] => {
    if (entryFor(row, known, categories)) return [];
    if (!isAll && row.parts.some(({ closer, wider }) => !closer && wider)) return [];
    const { verdict } = guessFor(row);
    return verdict ? [{ kind: row.kind, name: row.name, verdict }] : [];
  });
  return [...kinds, ...names.filter(isFree)];
}

export type Judged = {
  /** What it counts as there, or for most of its time when that differs. Nothing: nobody has decided about some of it. */
  verdict: Verdict | null;
  because: "entry" | "rest" | "wider" | "closer" | null;
  entry?: DraftEntry;
  /** The other profile that decides. Nothing for one that the reader doesn't see. */
  by?: string;
  by_company?: true;
};
export function judge(row: UsedRow, entries: DraftEntry[], categories: Category[]): Judged {
  const entry = entryFor(row, entries, categories);
  if (entry) return { verdict: entry.verdict, because: "entry", entry };
  const all = restOf(entries);
  if (all) return { verdict: all, because: "rest" };
  if (row.parts.some(({ closer, wider }) => !closer && !wider)) return { verdict: null, because: null };
  const most = row.parts.find(({ closer }) => !closer);
  if (most) return { verdict: most.wider!, because: "wider", by: most.wider_by, by_company: most.by_company };
  return { verdict: row.parts[0]!.closer!, because: "closer", by: row.parts[0]!.closer_by };
}

/** How the last 30 days would look with these answers. */
export function minutesOf(rows: UsedRow[], entries: DraftEntry[], categories: Category[]): Minutes {
  const sums: Minutes = { productive: 0, neutral: 0, unproductive: 0, open: 0 };
  const all = restOf(entries);
  for (const row of rows) {
    const own = entryFor(row, entries, categories)?.verdict ?? all;
    for (const { minutes, closer, wider } of row.parts) sums[closer ?? own ?? wider ?? "open"] += minutes;
  }
  return sums;
}

/** Kinds of website stand in a sentence as "social media". */
const inSentence = ({ kind, name }: Entry) =>
  kind === "category" ? name.toLowerCase() : kind === "word" ? `names with "${name}"` : name;
/** What gets an answer, in words. What someone did not use yet is in it too. */
export const saidAs = (entries: Entry[], verdict: Verdict) =>
  entries.filter((entry) => entry.verdict === verdict && entry.kind !== "rest").map(inSentence);
