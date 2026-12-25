import { dayOf, shortMomentOf } from "@/lib/dates";
import { count as many, money } from "@/lib/formats";
import type { Notice } from "@/frame/types";
import { alertText, alertTitle, nameOf, type AlertFacts } from "@/modules/alerts/alerts";
import { payBy, seatWords, type LateInvoice, type Seats } from "@/modules/messages/facts";
import type { Words } from "@/modules/words/words";
import { reportTitle } from "@/modules/reports/reports";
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

const events: Record<string, (facts: BellNotice["facts"], told: Told & { today: string }) => [string, string]> = {
  task_assigned: ({ code, title, due_on }, { words, today }) => [
    `${words.task.One} assigned: ${code}`,
    `${title}${due_on ? ` · due ${nearDay(String(due_on), today)}` : ""}`,
  ],
  tasks_assigned: ({ count, code, name }, { words }) => [
    `${count} ${count === 1 ? words.task.one : words.task.many} assigned in ${code}`,
    `${name}`,
  ],
  uninstall_tried: ({ device, approver, sent_to, offline }) => [
    `Uninstall attempt on ${device}`,
    sent_to
      ? `Waiting for ${sent_to} to approve`
      : `Not approved · ${offline ? "the device was offline" : `approver User ID ${approver || "left empty"}`}`,
  ],
  task_over_estimate: ({ code, title, estimate_min, percent }, { words }) => [
    `${words.task.One} over its estimate: ${code}`,
    `${title ? `${title} · ` : ""}${percent}% or more over ${minutesToHours(Number(estimate_min))}h`,
  ],
  over_budget: ({ code, name, budget_min, budget_amount, currency, percent }, { words }) => [
    `${words.project.One} ${percent ? "near" : "over"} its budget: ${code}`,
    `${name} · ${percent ? `${percent}%` : "all"} of ${budget_min ? `${minutesToHours(Number(budget_min))}h` : money(Number(budget_amount), String(currency))} is used`,
  ],
  timesheet_waiting: ({ who, week }, { today }) => [
    "Timesheet to approve",
    `${who} · week ${weekWords(String(week), today)}`,
  ],
  timesheet_decided: ({ state, week, note }, { today }) => [
    `Timesheet ${state === "approved" ? "approved" : "rejected"}`,
    `Week ${weekWords(String(week), today)}${note ? ` · "${note}"` : ""}`,
  ],
  export_failed: () => ["Couldn't make your export", "Open it and start again"],
  report_ready: ({ name, days }, { words }) => [
    "Your report is ready",
    `${reportTitle(String(name), words)} · open it within ${days ? `${days} days` : "24 hours"}`,
  ],
  report_failed: ({ name }, { words }) => [
    "Couldn't make your report",
    `${reportTitle(String(name), words)} · open it and ask again`,
  ],
  alert_raised: (facts, { words }) => {
    const alert = facts as unknown as AlertFacts;
    return [alertTitle(alert, words), alertText(alert, words)];
  },
  rule_fired: (facts, { words }) => {
    const alert = facts as unknown as AlertFacts;
    const where = alert.who && alert.device ? ` on ${alert.device}` : "";
    return [alertTitle(alert, words), `${alertText(alert, words)}${where}`];
  },
  rule_reminder: (facts, { words }) => [
    "A reminder from your company",
    `${nameOf(facts as unknown as AlertFacts, words)} · please keep to the work policy on this computer`,
  ],
  my_alert: (facts, { words }) => {
    const alert = facts as unknown as AlertFacts;
    return [`Your alert: ${nameOf(alert, words)}`, alertText(alert, words)];
  },
  dispute_opened: (facts, { words }) => [
    `Dispute from ${facts.who}: ${nameOf(facts as unknown as AlertFacts, words)}`,
    `"${facts.comment}"`,
  ],
  dispute_decided: (facts, { words }) => {
    const alert = facts as unknown as AlertFacts;
    return [
      `Your dispute was ${facts.state === "accepted" ? "accepted" : "rejected"}`,
      `${nameOf(alert, words)} · ${alertText(alert, words)}`,
    ];
  },
  app_asked: ({ name, who, device, note }) => [
    `Asked for: ${name}`,
    [who ? `${who} on ${device}` : `Someone at ${device}`, note && `"${note}"`].filter(Boolean).join(" · "),
  ],
  app_answered: ({ name, state }) =>
    state === "allowed"
      ? [`You can use ${name} now`, "Your company allowed what you asked for"]
      : [`${name} wasn't allowed`, "Ask your manager if you need it for work"],
  two_factor_required: ({ from }, { timeZone }) => [
    "Set up two-factor sign-in",
    `Your role needs it by ${dayOf(String(from), timeZone)}`,
  ],
  seat_waiting: ({ device }) => [`${device} waits for a seat`, "It records nothing until a seat is free"],
  seats_approved: (facts) => [`Seat request ${facts.number} approved`, seatWords(facts as unknown as Seats, "more ")],
  seats_declined: (facts) => [`Seat request ${facts.number} declined`, seatWords(facts as unknown as Seats)],
  invoice_reminder: (facts) => [
    `Invoice ${facts.number} is ${many(Number(facts.overdue_days), "day")} overdue`,
    `Pay ${payBy(facts as unknown as LateInvoice)} to avoid a lock`,
  ],
  account_locked: ({ number, overdue_days }) => [
    "DayDesk was locked",
    `Invoice ${number} was ${many(Number(overdue_days), "day")} overdue`,
  ],
  task_due: ({ code, title }, { words }) => [`${words.task.One} due tomorrow: ${code}`, `${title}`],
  export_ready: () => ["Your export is ready", "Open it to save the file"],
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
