/** Which apps and websites count as productive. The company has a list, and a team can have its own. */
export const verdicts = ["productive", "neutral", "unproductive"] as const;
export type Verdict = (typeof verdicts)[number];
export const verdictWords: Record<Verdict, string> = {
  productive: "Productive",
  neutral: "Neutral",
  unproductive: "Unproductive",
};

type TeamName = { id: string; name: string };
export type Entry = {
  kind: "app" | "site";
  name: string;
  verdict: Verdict;
  /** A team's list says something else here than the company's. */
  differs: boolean;
};
/** One page of a list. */
export type ProfileList = {
  /** The teams with a list of their own. */
  lists: TeamName[];
  /** The teams without one, for those who may change lists. */
  teams: TeamName[] | null;
  may_change: boolean;
  updated_at: string | null;
  by: string | null;
  found: number;
  rows: Entry[];
};
export const namesOnAPage = 50;

export const listAddress = (team?: string, page = 1) => {
  const asked = new URLSearchParams({ ...(team && { team }), ...(page > 1 && { page: `${page}` }) });
  return asked.size ? `/mon-profiles?${asked}` : "/mon-profiles";
};

/** A row of a spreadsheet, with its number there. */
export type SheetRow = { row: number; name: string; group: string };
export const mostRows = 5000;

export type Imported = { saved: number; problems: { row: number; why: "name" | "group" }[]; recounted: boolean };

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
