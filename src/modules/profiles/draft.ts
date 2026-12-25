import type { Counts, Entry, EntryChange, EntryKind, Verdict } from "./list";

/** What is on a list while someone changes it. Nothing is saved before they press Save. */
export type DraftEntry = Entry & {
  /** We only guess whether it is an app or a website, so the database decides. */
  isGuess?: true;
  /** It came with the template that the new profile starts from. */
  isStart?: true;
};

/** The same as the database tells apart. */
export const keyOf = ({ kind, name }: Pick<Entry, "kind" | "name">) => `${kind} ${name.trim().toLowerCase()}`;

const address = /^(https?:\/\/)?([\p{L}\d-]+\.)+\p{L}[\p{L}\d-]*(:\d+)?([/?#].*)?$/iu;
/** An address is a website, unless it ends the way a program does. */
export const guessKind = (name: string): "app" | "site" =>
  address.test(name.trim()) && !/\.(exe|root)$/i.test(name.trim()) ? "site" : "app";

/** Why a name can't stand on a list, in words that end the sentence "X ...". Nothing: it can. */
export function whyNot(kind: EntryKind | null, name: string, categories: string[]): string | undefined {
  const typed = name.trim();
  if (kind === "rest") return;
  if (kind === "category")
    return categories.some((one) => one.toLowerCase() === typed.toLowerCase())
      ? undefined
      : "is no kind of website here";
  if (kind === "word" && typed.length < 3) return "is too short to look for. 3 letters is the least";
  if (kind === "site" && !address.test(typed)) return "is no address of a website, such as youtube.com";
  if (tidyName(kind ?? guessKind(typed), typed).length > 120) return "is too long. 120 letters is the most";
}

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

export const draftOf = (kind: EntryKind | null, typed: string, verdict: Verdict): DraftEntry => {
  const is = kind ?? guessKind(typed);
  return { kind: is, name: tidyName(is, typed), verdict, ...(!kind && { isGuess: true as const }) };
};

/** With another group. From then on it is the person's own choice, whatever template it came with. */
export const regroup = ({ isStart, ...entry }: DraftEntry, verdict: Verdict): DraftEntry => ({
  ...entry,
  ...(isStart && entry.verdict === verdict && { isStart }),
  verdict,
});

/** Puts entries on the draft. What is there already gets the new group, or stays as it is with `onlyNew`. */
export function putOn(draft: DraftEntry[], added: DraftEntry[], onlyNew = false): DraftEntry[] {
  const all = new Map(draft.map((entry) => [keyOf(entry), entry]));
  const fresh = new Map<string, DraftEntry>();
  for (const entry of added) {
    const key = keyOf(entry);
    if (!all.has(key)) fresh.set(key, entry);
    else if (!onlyNew) all.set(key, regroup(all.get(key)!, entry.verdict));
  }
  // The newest stand first, where the person looks.
  return [...fresh.values(), ...all.values()];
}

/** The draft with another template under it. What the person put there themselves stays. */
export const startFrom = (draft: DraftEntry[], template: Entry[]) => {
  const own = draft.filter(({ isStart }) => !isStart);
  const has = new Set(own.map(keyOf));
  return [
    ...own,
    ...template.filter((entry) => !has.has(keyOf(entry))).map((entry): DraftEntry => ({ ...entry, isStart: true })),
  ];
};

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

export function countsOf(draft: Entry[]): Counts {
  const counts: Counts = { productive: 0, neutral: 0, unproductive: 0 };
  for (const { kind, verdict } of draft) if (kind !== "rest") counts[verdict]++;
  return counts;
}
export const restOf = (draft: Entry[]) => draft.find(({ kind }) => kind === "rest")?.verdict ?? null;
export const withRest = (draft: DraftEntry[], verdict: Verdict | null): DraftEntry[] => {
  const named = draft.filter(({ kind }) => kind !== "rest");
  return verdict ? [...named, { kind: "rest", name: "*", verdict }] : named;
};
