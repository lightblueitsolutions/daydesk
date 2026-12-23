import { momentOf } from "@/lib/dates";
import type { Mark } from "@/ui/marks";

/** What the task-vs-activity check found, as the database answers it. */
export type CheckLine = {
  id: string;
  who: string;
  code: string;
  title: string;
  /** When its timer began and ended. */
  from: string;
  to: string | null;
  /** Nothing for a timer that stopped by itself. */
  app: string | null;
  minutes: number;
  tier: "not_allowed" | "allowed_not_expected" | "expected" | "private" | "stopped";
  state: "open" | "accepted_once" | "added_to_list" | "fine";
  /** Seen in the work account of the employee's own PC. */
  is_work_account: boolean;
  decided_by: string | null;
  /** Whether this person may put it on the expected list of its task. Only on the page of the check. */
  may_add?: boolean;
};

export type ChecksPage = {
  open: number;
  /** How many there are of what is shown, on all pages. */
  found: number;
  /** Whether that day has any at all. */
  any: boolean;
  long: number;
  short: number;
  is_on: boolean;
  off_for: number;
  has_pcs: boolean;
  /** How many tasks were timed that day that have no expected list. */
  no_list: number;
  may_decide: boolean;
  may_edit_time: boolean;
  lines: CheckLine[];
};

/** Something with a name that may have limits of its own. */
export type Limited = {
  kind: "team" | "person" | "task";
  id: string;
  name: string;
  long: number | null;
  short: number | null;
};

export const shows = [
  ["open", "Open"],
  ["accepted", "Accepted"],
  ["fine", "Fine"],
  ["all", "All"],
] as const;
export type Shown = (typeof shows)[number][0];
export const shownOf = (asked: unknown): Shown => shows.find(([show]) => show === asked)?.[0] ?? "open";

type Look = { day: string; show?: Shown; page?: number };
const queryOf = ({ day, show = "open", page = 1 }: Look) =>
  new URLSearchParams({ day, ...(show !== "open" && { show }), ...(page > 1 && { page: `${page}` }) });
export const checksAddress = (look: Look) => `/work-check?${queryOf(look)}`;
export const checksFile = (look: Look) => `/work-check/download?${queryOf(look)}`;

const reasons: Record<CheckLine["tier"], [string, Mark?]> = {
  not_allowed: ["Not on any allowed list", "danger"],
  allowed_not_expected: ["Allowed, not expected", "warning"],
  stopped: ["Stopped automatically", "danger"],
  expected: ["On the expected list"],
  // words-ok: "off-task" is what the check calls it
  private: ["Private, not off-task"],
};
export const whyOf = ({ tier }: Pick<CheckLine, "tier">) => reasons[tier][0];
export const markOf = ({ tier }: Pick<CheckLine, "tier">) => reasons[tier][1];

/** In a word, as a list shows it. */
export const stateWords: Record<CheckLine["state"], string> = {
  open: "open",
  accepted_once: "accepted",
  added_to_list: "fine",
  fine: "fine",
};

/** What became of it, and who decided that. */
export function decisionOf({ state, tier, decided_by }: Pick<CheckLine, "state" | "tier" | "decided_by">) {
  if (state === "open") return "Open";
  if (!decided_by) return "Fine";
  const did = {
    accepted_once: "Accepted once",
    added_to_list: "Added to the expected list",
    fine: tier === "stopped" ? "Time corrected" : "Fine",
  };
  return `${did[state]} by ${decided_by}`;
}

/** The rows of the file. `task` is what the customer calls one. */
export const asRows = (lines: CheckLine[], timeZone: string, task: string) => [
  ["Person", task, "Title", "From", "To", "App or website", "Minutes", "Why flagged", "Decision"],
  ...lines.map((line) => [
    line.who,
    line.code,
    line.title,
    momentOf(line.from, timeZone),
    line.to ? momentOf(line.to, timeZone) : "",
    [line.app, line.is_work_account && "(work account only)"].filter(Boolean).join(" "),
    `${line.minutes}`,
    whyOf(line),
    decisionOf(line),
  ]),
];

/** A name, with the limits that differ from the company's. */
export function limitWords({ name, long, short }: Limited) {
  const own = [long && `long ${long} min`, short && `short ${short} min`].filter(Boolean).join(", ");
  return own ? `${name} · ${own}` : name;
}
