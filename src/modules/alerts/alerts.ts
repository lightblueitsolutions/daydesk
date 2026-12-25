import { momentOf, timeOf } from "@/lib/dates";
import { count } from "@/lib/formats";
import { firedWords } from "@/modules/rules/rules";
import { ownWords, type OwnWord, type Words } from "@/modules/words/words";
import { minutesToHours } from "@/modules/work/work";
import type { IconName } from "@/ui/icon";
import type { Mark } from "@/ui/marks";

/** What the database tells about an alert, wherever it is shown. */
export type AlertFacts = {
  type: string;
  at: string;
  /** The time zone of the person or the device, whose clock the words follow. */
  zone?: string;
  count?: number;
  /** Whom it is about. An alert about a device alone has no person. */
  who?: string;
  device?: string;
  task?: string;
  project?: string;
  detail?: Record<string, string | number | boolean>;
};

const names: Record<string, (words: Words, limit?: number) => string> = {
  late_login: () => "Late login",
  long_idle: () => "Long idle",
  unproductive_apps: () => "Unproductive apps",
  failed_signins: () => "Failed device sign-ins",
  tamper: () => "Tampering",
  device_silent: (_words, limit) => (limit ? `Device silent ${count(limit, "minute")}` : "Device silent"),
  unmatched_account: () => "Unmatched Windows account",
  possible_other_user: () => "Possible other user",
  over_break: () => "Over break",
  over_private: () => "Private time over limit",
  uninstall: () => "Uninstall attempt",
  over_estimate: ({ task }) => `${task.One} over estimate`,
  over_budget: () => "Over budget",
  seat_waiting: () => "Waiting for seat",
  rule: () => "Rule",
};
/** `limit` is the one the alert had, or its rule has now. */
export const alertName = (type: string, words: Words, limit?: number | null) =>
  names[type]?.(words, limit ?? undefined) ?? "Alert";

/** Its name with the limit that it had. The alert of a rule has the name of the rule. */
export const nameOf = ({ type, detail }: { type: string; detail?: AlertFacts["detail"] | null }, words: Words) =>
  detail?.rule
    ? String(detail.rule)
    : alertName(type, words, detail?.limit === undefined ? undefined : Number(detail.limit));

const urgent = ["failed_signins", "tamper", "device_silent", "uninstall", "possible_other_user"];
/** Something may be wrong with a device, or with who is at it. The rest is about somebody's day. */
export const isUrgent = (type: string) => urgent.includes(type);

const times = (number = 1) => (number > 1 ? ` ${number} times` : "");

/** What about someone's typing, clicks or hours is far from their last 30 days. */
export const unlikeWords = (detail: AlertFacts["detail"], zone: string) => {
  const { typing, usual_typing, clicks, usual_clicks, from, to, usual_from, usual_to } = detail ?? {};
  const parts = [
    typing !== undefined && `typing ${typing} WPM vs usual ${usual_typing} WPM`,
    clicks !== undefined && `clicks ${clicks} a minute vs usual ${usual_clicks}`,
    from !== undefined &&
      `hours ${timeOf(String(from), zone)}–${timeOf(String(to), zone)} vs usual ${usual_from}–${usual_to}`,
  ];
  const words = parts.filter(Boolean).join("; ");
  return words && words[0]!.toUpperCase() + words.slice(1);
};

const texts: Record<string, (alert: AlertFacts & { zone: string }, words: Words) => string> = {
  late_login: ({ zone, detail: { first_at, shift_from, grace } = {} }) =>
    `First activity ${timeOf(String(first_at), zone)}, shift starts ${timeOf(String(shift_from), zone)}${Number(grace) ? ` (grace ${grace} min)` : ""}`,
  long_idle: ({ detail: { minutes, limit } = {} }) => `Idle for ${count(Number(minutes), "minute")} (limit ${limit})`,
  unproductive_apps: ({ detail: { minutes, limit, name } = {} }) =>
    `${count(Number(minutes), "minute")} in unproductive apps (limit ${limit})${name ? `, most of them in ${name}` : ""}`,
  device_silent: ({ device, at, zone, detail }) => {
    const since = String(detail?.since);
    const sameDay = momentOf(since, zone).slice(0, 11) === momentOf(at, zone).slice(0, 11);
    return `No contact from ${device} since ${(sameDay ? timeOf : momentOf)(since, zone)}`;
  },
  failed_signins: ({ device, count: tries = 0 }) => `${count(tries, "failed sign-in")} on ${device}`,
  tamper: ({ device, count }) => `The program on ${device} was stopped${times(count)}`,
  unmatched_account: ({ device }) => `A Windows account on ${device} isn't matched to anyone`,
  possible_other_user: ({ detail, zone }) => unlikeWords(detail, zone),
  over_break: ({ detail: { over, took, policy } = {} }) =>
    over === "short"
      ? `${count(Number(took), "short break")} (policy ${policy})`
      : `${over === "lunch" ? "Lunch break" : "Breaks"} ${count(Number(took), "minute")}${over === "lunch" ? "" : " in all"} (policy ${policy})`,
  over_private: ({ detail: { minutes, limit } = {} }) =>
    `Private time ${count(Number(minutes), "minute")} (limit ${limit})`,
  uninstall: ({ device, count }) => `Someone tried to remove DayDesk from ${device}${times(count)}`,
  over_estimate: ({ task, detail }, words) =>
    `${task ?? words.task.One} is over its estimate of ${minutesToHours(Number(detail?.estimate_min))}h`,
  over_budget: ({ project, detail: { by, percent = 100 } = {} }, words) => {
    const name = project ?? `A ${words.project.one}`;
    const used = percent === 100 ? "all" : `${percent}%`;
    return `${name} has used ${used} of its ${by === "money" ? "money" : "hours"}`;
  },
  seat_waiting: ({ device }) => `${device} waits for a seat and records nothing`,
  rule: (alert) => {
    const words = firedWords(alert);
    return `${words[0]!.toUpperCase()}${words.slice(1)}${alert.count! > 1 ? ` ·${times(alert.count)}` : ""}`;
  },
};

/** What happened, in one line without a full stop. */
export const alertText = (alert: AlertFacts, words: Words) =>
  texts[alert.type]?.({ ...alert, zone: alert.zone ?? "Asia/Kolkata" }, words) ?? "";

/** "Late login: Karthik Iyer", or the device when nobody is named. */
export const alertTitle = (alert: AlertFacts, words: Words) =>
  [nameOf(alert, words), alert.who ?? alert.device].filter(Boolean).join(": ");

/** What the device of an Interactive person shows them. The program has no words of its own for an alert. */
export const onTheDevice = ({
  words: own,
  name,
  id,
  ...alert
}: AlertFacts & { name: string; id: string; words: OwnWord[] }) => {
  const words = ownWords(own);
  return { name, id, at: alert.at, title: nameOf(alert, words), text: alertText(alert, words) };
};

// Alerts (S04), and one's own (S42) -----------------------------------------------------------------------------------

export const alertsPage = "/mon-alerts";
export const myAlertsPage = "/me-alerts";
export const alertsOnAPage = 50;

export const alertTabs = [
  ["new", "New"],
  ["disputed", "Disputed"],
  ["resolved", "Resolved"],
  ["all", "All"],
  ["disputes", "Disputes"],
] as const;
export type AlertTab = (typeof alertTabs)[number][0];

export type AlertState = "new" | "disputed" | "resolved";
export const stateWords: Record<AlertState, string> = { new: "New", disputed: "Disputed", resolved: "Resolved" };
export type Delivery = "instant" | "digest";
export type RoleName = "manager" | "admin" | "super_admin";
export const roleNames: Record<RoleName, string> = { manager: "Manager", admin: "Admin", super_admin: "Super Admin" };

export type AlertLine = AlertFacts & {
  id: string;
  state: AlertState;
  delivery: Delivery;
  /** Alerts like this one are silenced at its place today. */
  silenced: boolean;
};
export type OpenAlert = AlertLine & {
  /** The User ID of the person, for the address of their day. */
  number: string | null;
  /** The day it belongs to. A night shift is one day. */
  day: string;
  mode: "interactive" | "background" | null;
  /** The mode is this person's own, not the one of their role. */
  own_mode: boolean | null;
  place: string | null;
  may_open_device: boolean | null;
  send_to: RoleName[];
  resolved_by: string | null;
  notes: { by: string; at: string; text: string }[];
};
export type DisputeState = "waiting" | "accepted" | "rejected";
export const disputeWords: Record<DisputeState, [Mark, string]> = {
  waiting: ["warning", "Waiting"],
  accepted: ["success", "Accepted"],
  rejected: ["danger", "Rejected"],
};
export type Dispute = {
  id: string;
  number: string;
  who: string;
  type: string;
  /** Names the rule that raised it. */
  detail?: AlertFacts["detail"] | null;
  comment: string;
  state: DisputeState;
};
type Place = { id: string; name: string };
export type AlertsPage = {
  counts: Record<AlertTab, number>;
  alerts: AlertLine[];
  disputes: Dispute[];
  open: OpenAlert | null;
  /** The places where alerts are silenced today. */
  silences: Place[];
  home: Place;
  may_decide: boolean;
};
export type MyAlert = AlertFacts & {
  id: string;
  state: AlertState;
  dispute: { comment: string; state: DisputeState } | null;
};

export const alertsAddress = (tab: AlertTab, page = 1, alert?: string) => {
  const asked = new URLSearchParams({
    ...(tab !== "new" && { tab }),
    ...(page > 1 && { page: `${page}` }),
    ...(alert && { alert }),
  });
  return asked.size ? `${alertsPage}?${asked}` : alertsPage;
};

/** The sign beside an alert, its colour and its word. */
export const signOf = (type: string): { kind: "danger" | "warning"; icon: IconName; words: string } =>
  isUrgent(type)
    ? { kind: "danger", icon: "warning", words: "Urgent" }
    : { kind: "warning", icon: "bell", words: "Attention" };

export const sentWords = (delivery: Delivery) =>
  delivery === "instant" ? "Instant email + in-app" : "In-app now, email in the 18:00 daily digest";

// Alert Rules (S72) ---------------------------------------------------------------------------------------------------

export const alertRulesPage = "/mon-alertrules";
export type AlertRule = {
  type: string;
  is_on: boolean;
  /** Minutes, tries or percent. Nothing when it is set on another page, or when there is none. */
  limit: number | null;
  lowest: number | null;
  highest: number | null;
  send_to: RoleName[];
  delivery: Delivery;
};
export type AlertRulesPage = { rules: AlertRule[]; private_limit: number; may_change: boolean };

const when: Record<string, (limit: number, words: Words) => string> = {
  late_login: () => "Shift start + the grace of the shift",
  long_idle: (limit) => `Idle more than ${limit} min`,
  unproductive_apps: (limit) => `More than ${limit} min a day`,
  failed_signins: (limit) => `${limit} in 10 min (one-person and multi-user devices)`,
  tamper: () => "Program stopped (one alert per 10 min)",
  device_silent: (limit) => `No contact for ${limit} min in work hours`,
  unmatched_account: () => "New account on a Company-owned multi-user device",
  possible_other_user: () => "Typing, clicks or hours far from last 30 days",
  over_break: () => "Break longer than policy",
  over_private: (limit) => `More than ${limit} min a day`,
  uninstall: () => "Every attempt",
  over_estimate: (limit) => `Tracked time passes estimate by ${limit}%`,
  over_budget: (limit, { project }) => `${project.One} budget used ${limit}%`,
};
export const firesWhen = ({ type, limit }: Pick<AlertRule, "type" | "limit">, privateLimit: number, words: Words) =>
  when[type]?.(limit ?? privateLimit, words) ?? "";

/** What the number box of an alert asks. */
export const limitBox = (type: string): string | undefined =>
  ({
    long_idle: "Idle for more than, in minutes",
    unproductive_apps: "More than this in a day, in minutes",
    failed_signins: "Failed sign-ins in 10 minutes",
    device_silent: "No contact for, in minutes",
    over_estimate: "Over the estimate by, in percent",
    over_budget: "Budget used, in percent",
  })[type];

/** Where the limit of the others is. */
export const limitPlace: Record<string, { href: string; label: string }> = {
  late_login: { href: "/mon-shifts", label: "Shifts and Breaks" },
  over_break: { href: "/mon-shifts", label: "Shifts and Breaks" },
  over_private: { href: "/set-company", label: "Company Defaults" },
};
