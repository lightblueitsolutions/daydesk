/** Which apps and websites count as productive. The company has a list, a team can have its own, and so can a profile for
 * chosen people. */
export const verdicts = ["productive", "neutral", "unproductive"] as const;
export type Verdict = (typeof verdicts)[number];
export const verdictWords: Record<Verdict, string> = {
  productive: "Productive",
  neutral: "Neutral",
  unproductive: "Unproductive",
};

type Named = { id: string; name: string };
export type Entry = {
  kind: "app" | "site";
  name: string;
  verdict: Verdict;
  /** This list says something else here than the company's. */
  differs: boolean;
  /** It stands on this very list, not only on the company's or among what was used. */
  own: boolean;
};
/** One page of a list. */
export type ProfileList = {
  /** The teams with a list of their own. */
  lists: Named[];
  /** The teams without one, for those who may change lists. */
  teams: Named[] | null;
  /** The lists for chosen people. */
  profiles: Named[];
  /** Who has the open profile, as far as the reader sees them. */
  people: { user_number: string; name: string }[] | null;
  may_change: boolean;
  updated_at: string | null;
  by: string | null;
  found: number;
  /** How many names stand on this very list. */
  listed: number;
  rows: Entry[];
};
export const namesOnAPage = 50;

/** `list` is a team or a profile. Without one it is the company's. */
export const listAddress = (list?: string, page = 1) => {
  const asked = new URLSearchParams({ ...(list && { list }), ...(page > 1 && { page: `${page}` }) });
  return asked.size ? `/mon-profiles?${asked}` : "/mon-profiles";
};

/** Someone to whom a profile can be given. */
export type Candidate = {
  id: string;
  user_number: string;
  name: string;
  location: string;
  area: string;
  /** The profile that they have now. */
  profile: string | null;
  /** They have the one that is open. */
  here: boolean;
};

/** A row of a spreadsheet, with its number there. */
export type SheetRow = { row: number; name: string; group: string };
export const mostRows = 5000;

export type Imported = {
  saved: number;
  /** Rows of a template that stood on the list already. */
  kept: number;
  problems: { row: number; why: "name" | "group" }[];
  recounted: boolean;
};

const whyWords = { name: "no app or website", group: "unknown group" };

/** "Import failed on row 14: unknown group." Five at most are named. */
export function problemWords(problems: Imported["problems"]) {
  const named = problems.slice(0, 5).map(({ row, why }) => `row ${row}: ${whyWords[why]}`);
  const more = problems.length - named.length;
  return `Import failed on ${named.join(", ")}${more ? `, and ${more} more` : ""}.`;
}

/** Whether what people see is judged again already. */
export const recalculated = (all: boolean) =>
  all ? "shown data recalculated" : "newest days recalculated, older ones follow in a few minutes";
