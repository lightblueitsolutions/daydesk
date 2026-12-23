import { shortMomentOf } from "@/lib/dates";
import { money } from "@/lib/formats";
import type { Notice } from "@/frame/types";
import type { Words } from "@/modules/words/words";
import { aboutReports, type ReportName } from "@/modules/reports/reports";
import { weekWords } from "@/modules/work/reconcile";
import { minutesToHours, nearDay } from "@/modules/work/work";

/** What the bell holds: 50 notifications at most, and how many haven't been looked at. */
export type Bell = { waiting: number; notices: BellNotice[] };
export type BellNotice = {
  id: string;
  at: string;
  event: string;
  facts: Record<string, string | number | null>;
  link: string;
  seen: boolean;
};

export const emptyBell: Bell = { waiting: 0, notices: [] };

type Told = { timeZone: string; now: Date; words: Words };

const reportTitle = (name: unknown, words: Words) => aboutReports(words)[name as ReportName]?.[0] ?? "Report";

const events: Record<string, (facts: BellNotice["facts"], told: Told & { today: string }) => [string, string]> = {
  task_assigned: ({ code, title, due_on }, { words, today }) => [
    `${words.task.One} assigned: ${code}`,
    `${title}${due_on ? ` · due ${nearDay(String(due_on), today)}` : ""}`,
  ],
  tasks_assigned: ({ count, code, name }, { words }) => [
    `${count} ${count === 1 ? words.task.one : words.task.many} assigned in ${code}`,
    `${name}`,
  ],
  uninstall_tried: ({ pc, approver, sent_to, offline }) => [
    `Uninstall attempt on ${pc}`,
    sent_to
      ? `Waiting for ${sent_to} to approve`
      : `Not approved · ${offline ? "the PC was offline" : `approver User ID ${approver || "left empty"}`}`,
  ],
  task_over_estimate: ({ code, title, estimate_min, percent }, { words }) => [
    `${words.task.One} over its estimate: ${code}`,
    `${title ? `${title} · ` : ""}${percent}% or more over ${minutesToHours(Number(estimate_min))}h`,
  ],
  over_budget: ({ code, name, budget_min, budget_amount, currency }, { words }) => [
    `${words.project.One} over its budget: ${code}`,
    `${name} · all of ${budget_min ? `${minutesToHours(Number(budget_min))}h` : money(Number(budget_amount), String(currency))} is used`,
  ],
  timesheet_waiting: ({ who, week }, { today }) => [
    "Timesheet to approve",
    `${who} · week ${weekWords(String(week), today)}`,
  ],
  timesheet_decided: ({ state, week, note }, { today }) => [
    `Timesheet ${state === "approved" ? "approved" : "rejected"}`,
    `Week ${weekWords(String(week), today)}${note ? ` · "${note}"` : ""}`,
  ],
  report_ready: ({ name }, { words }) => [
    "Your report is ready",
    `${reportTitle(name, words)} · open it within 24 hours`,
  ],
  report_failed: ({ name }, { words }) => [
    "Couldn't make your report",
    `${reportTitle(name, words)} · open it and ask again`,
  ],
  mentioned: ({ code, by, words }) => [`@mention on ${code}`, `${by}: "${words}"`],
};

/** One notification in words. Nothing for one that only a newer version of the page knows. */
export function noticeWords({ id, at, event, facts, link }: BellNotice, told: Told): Notice | undefined {
  const { timeZone, now } = told;
  const today = new Intl.DateTimeFormat("en-CA", { timeZone }).format(now);
  const said = events[event]?.(facts, { ...told, today });
  if (!said) return undefined;
  const moment = shortMomentOf(at, timeZone, now);
  const isToday = moment.startsWith(shortMomentOf(now.toISOString(), timeZone, now).slice(0, 6));
  return {
    id,
    title: said[0],
    detail: said[1],
    href: link,
    kind: "accent",
    at: isToday ? moment.slice(-5) : moment,
  };
}
