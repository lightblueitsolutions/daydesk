import { momentOf } from "@/lib/dates";
import { usedAs } from "@/modules/devices/device";
import { rightRows, sensitiveRows } from "@/modules/roles/rights";
import { renamable, type Words } from "@/modules/words/words";

type Facts = Record<string, unknown> | null;

export type AuditEntry = {
  id: string;
  at: string;
  who: string;
  what: string;
  detail: string | null;
  before: Facts;
  after: Facts;
  via: string;
  /** The AI assistant that did it in this person's name. */
  assistant?: string | null;
};

export const onePage = 100;

/** The filters, in the order of the prototype. */
export const kinds = [
  ["all", "All"],
  ["live", "Live view"],
  ["export", "Media export"],
  ["settings", "Settings"],
  ["support", "Support access"],
  ["blur", "Blur"],
] as const;
export type AuditKind = (typeof kinds)[number][0];
export const isKind = (asked: string | null): asked is AuditKind => kinds.some(([kind]) => kind === asked);

/** How each fact is called on the screens. Anything else is shown under its own name. */
const factNames = ({ area, team, task }: Words): Record<string, string> => ({
  applies_to: "Applies to",
  area: area.One,
  default_mode: "Default mode",
  device_price: "Price for a monitored device",
  device_seats: "Monitored device seats",
  device_use: "Used by",
  use: "Used by",
  employee_id: "Employee ID",
  gstin: "GSTIN",
  has_work_login: "Work login",
  is_monitored: "Monitored",
  must_change: "Must change it at first sign-in",
  private_time_allowed: "Private time",
  scope: "Viewing scope",
  shared_price: "Price for a shared device",
  shared_seats: "Shared device seats",
  task_check_on: `${task.One}-vs-activity check`,
  teams: team.Many,
  title: "Designation",
  two_factor: "Two-factor",
  two_factor_on: "Two-factor",
});

/** A right is called what Role Master calls it, with the letter of its column when a row holds several. */
function rightNames(words: Words) {
  const names = new Map(sensitiveRows.map(({ name, right }) => [right, name]));
  for (const row of rightRows) {
    const name = typeof row.name === "string" ? row.name : row.name(words);
    for (const step of row.steps)
      for (const right of step.rights)
        names.set(right, row.steps.length > 1 ? `${name}, ${step.says.split(" ").at(-1)}` : name);
  }
  return names;
}

const plain = (key: string) => {
  const words = key.replaceAll("_", " ").replaceAll(".", ": ");
  return words[0]!.toUpperCase() + words.slice(1);
};
const switches = ["task_check_on", "two_factor_on", "on", "after_hours"];
const sides = { include: "", exclude: "except " };

/** "include same_area Front Desk in Head Office", as the database writes a part of a viewing scope. */
function scopePart(part: string, words: Words) {
  const [, side, kind, rest = ""] = /^(include|exclude) (\w+) ?(.*)$/.exec(part) ?? [];
  if (!side || !kind) return part;
  const word = renamable.find((one) => one === kind.replace("same_", ""));
  const what = kind === "all" ? "whole company" : word ? `${words[word].one} ${rest}` : rest;
  return sides[side as keyof typeof sides] + what;
}

function valueOf(key: string, value: unknown, isRight: boolean, words: Words): string {
  if (value === null || value === undefined || value === "" || (Array.isArray(value) && !value.length))
    return key === "mode" ? "from role" : "none";
  if (typeof value === "boolean") {
    if (isRight || switches.includes(key)) return value ? "on" : "off";
    return value ? "yes" : "no";
  }
  if (Array.isArray(value) && value.every((one) => typeof one === "string"))
    return value.map((one) => (key === "scope" || key === "applies_to" ? scopePart(one, words) : one)).join(", ");
  if (key === "entries" && typeof value === "object")
    return Object.entries(value)
      .map(([name, verdict]) => `${name} ${verdict ?? "not on the list"}`)
      .join(", ");
  if (typeof value === "object") return JSON.stringify(value);
  if ((key === "use" || key === "device_use") && Object.hasOwn(usedAs, String(value)))
    return usedAs[value as keyof typeof usedAs];
  return key === "mode" || key === "default_mode" ? plain(String(value)) : String(value);
}

/** The trail is never written again, so what it kept before PCs became devices still has the old names. */
export const inNamesOfNow = (facts: Facts): Facts =>
  facts &&
  Object.fromEntries(
    Object.entries(facts).map(([key, value]) => [key.replace(/(?<![a-z])pc(s?)(?![a-z])/g, "device$1"), value]),
  );

/** What an entry is about and what changed, in one line. */
export function detailOf(entry: Pick<AuditEntry, "detail" | "before" | "after">, words: Words) {
  const { detail } = entry;
  const [before, after] = [inNamesOfNow(entry.before), inNamesOfNow(entry.after)];
  const names = factNames(words);
  const rights = rightNames(words);
  const parts = Object.keys({ ...before, ...after }).flatMap((key) => {
    const right = rights.get(key);
    const name = right ?? names[key] ?? plain(key);
    const [was, is] = [before?.[key], after?.[key]];
    // A contact detail is never kept in the audit trail, only that it changed.
    if (was === "changed" || is === "changed") return `${name} changed`;
    const [old, now] = [was, is].map((value) => valueOf(key, value, right !== undefined, words));
    if (before && after && key in before && key in after) return `${name}: ${old} → ${now}`;
    const only = is === undefined ? was : is;
    const empty = only === null || (Array.isArray(only) && !only.length);
    return empty || only === detail ? [] : `${name}: ${is === undefined ? old : now}`;
  });
  return [detail, ...parts].filter(Boolean).join(" · ");
}

function whoOf({ who, via, assistant }: AuditEntry) {
  if (via === "console" && who === "DayDesk") return "DayDesk support";
  return via === "ai" ? `${who} via AI assistant (${assistant ?? "unknown"})` : who;
}

/** What the page and the file show of an entry. */
export const entryRow = (entry: AuditEntry, words: Words, timeZone: string) => ({
  id: entry.id,
  at: entry.at,
  when: momentOf(entry.at, timeZone),
  who: whoOf(entry),
  what: entry.what,
  detail: detailOf(entry, words),
});
export type EntryRow = ReturnType<typeof entryRow>;
