import { count } from "@/lib/formats";
import type { Words } from "@/modules/words/words";
import { minutesToHours } from "@/modules/work/work";

/** What the database tells about an alert, wherever it is shown. */
export type AlertFacts = {
  type: string;
  at: string;
  count?: number;
  /** Whom it is about. An alert about a PC alone has no person. */
  who?: string;
  pc?: string;
  task?: string;
  detail?: Record<string, string | number>;
};

const names: Record<string, (words: Words) => string> = {
  failed_signins: () => "Failed PC sign-ins",
  tamper: () => "Tampering",
  unmatched_account: () => "Unmatched Windows account",
  over_break: () => "Over break",
  over_private: () => "Private time over limit",
  uninstall: () => "Uninstall attempt",
  over_estimate: ({ task }) => `${task.One} over estimate`,
  over_budget: () => "Over budget",
  seat_waiting: () => "Waiting for seat",
};
export const alertName = (type: string, words: Words) => names[type]?.(words) ?? "Alert";

const times = (number = 1) => (number > 1 ? ` ${number} times` : "");

const texts: Record<string, (alert: AlertFacts, words: Words) => string> = {
  failed_signins: ({ pc, count: tries = 0 }) => `${count(tries, "failed sign-in")} on ${pc}`,
  tamper: ({ pc, count }) => `The program on ${pc} was stopped${times(count)}`,
  unmatched_account: ({ pc }) => `A Windows account on ${pc} isn't matched to anyone`,
  over_break: ({ detail: { over, took, policy } = {} }) =>
    over === "short"
      ? `${count(Number(took), "short break")} (policy ${policy})`
      : `${over === "lunch" ? "Lunch break" : "Breaks"} ${count(Number(took), "minute")}${over === "lunch" ? "" : " in all"} (policy ${policy})`,
  over_private: ({ detail: { minutes, limit } = {} }) =>
    `Private time ${count(Number(minutes), "minute")} (limit ${limit})`,
  uninstall: ({ pc, count }) => `Someone tried to remove DayDesk from ${pc}${times(count)}`,
  over_estimate: ({ task, detail }, words) =>
    `${task ?? words.task.One} is over its estimate of ${minutesToHours(Number(detail?.estimate_min))}h`,
  over_budget: (_alert, words) => `A ${words.project.one} is over its budget`,
  seat_waiting: ({ pc }) => `${pc} waits for a seat and records nothing`,
};

/** What happened, in one line without a full stop. */
export const alertText = (alert: AlertFacts, words: Words) => texts[alert.type]?.(alert, words) ?? "";

/** "Late login: Karthik Iyer", or the PC when nobody is named. */
export const alertTitle = (alert: AlertFacts, words: Words) =>
  [alertName(alert.type, words), alert.who ?? alert.pc].filter(Boolean).join(": ");
