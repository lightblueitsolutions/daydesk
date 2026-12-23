import { timeOf } from "@/lib/dates";
import { count, duration, shortDay } from "@/lib/formats";
import { daysAfter, isDate } from "@/modules/activity/day";
import type { Mark } from "@/ui/marks";
import { pageOf } from "@/ui/pager";

/** Estimated and actual time, as the database answers it. */
export type EstimateLine = {
  code: string;
  title: string;
  assignee: string | null;
  estimate_min: number | null;
  actual_min: number;
};
export type EstimatesPage = {
  over_percent: number;
  found: number;
  tasks: EstimateLine[];
  /** The sums hold only the tasks with an estimate. `without` counts the others. */
  projects: {
    code: string;
    name: string;
    tasks: number;
    without: number;
    estimate_min: number | null;
    actual_min: number | null;
  }[];
};

/** How far time is with its estimate: its share in percent, and whether that is over by what the company allows. */
export function estimateOf(estimate: number | null, actual: number | null, allowed: number) {
  if (!estimate) return undefined;
  const share = ((actual ?? 0) / estimate) * 100;
  const isOver = share >= 100 + allowed;
  const percent = Math.round(share);
  return {
    percent,
    isOver,
    mark: (isOver ? "danger" : "success") as Mark,
    words: isOver ? `+${percent - 100}% over` : `Within, ${percent}%`,
  };
}

/** Worked time without a timer. */
export type UntaggedLine = {
  person_id: string;
  who: string;
  is_mine: boolean;
  from: string;
  to: string;
  minutes: number;
  /** What was used most. Never told to an Employee. */
  apps: { name: string; detail: string | null }[] | null;
  guess: { id: string; code: string; title: string } | null;
  may_confirm: boolean;
};
export type UntaggedPage = {
  /** People, not times. */
  found: number;
  is_own: boolean;
  lines: UntaggedLine[];
};
export const peopleAtOnce = 20;

export const appWords = (apps: NonNullable<UntaggedLine["apps"]>) =>
  apps.map(({ name, detail }) => (detail ? `${name} · ${detail}` : name)).join(", ");
export const periodWords = ({ from, to }: { from: string; to: string }, timeZone: string) =>
  `${timeOf(from, timeZone)}–${timeOf(to, timeZone)}`;

export type SheetState = "draft" | "submitted" | "approved" | "returned";
export const sheetStates: Record<SheetState, [string, Mark | "neutral"]> = {
  draft: ["Draft", "neutral"],
  submitted: ["Submitted", "warning"],
  approved: ["Approved", "success"],
  returned: ["Rejected", "danger"],
};

export type SheetDay = {
  day: string;
  /** Nothing where the PC sent nothing, or for someone whose timesheet holds timers and typed time only. */
  activity_min: number | null;
  task_min: number;
  added_min: number;
  confirmed_min: number;
  note: string | null;
  is_typed: boolean;
};
export type Sheet = {
  id: string | null;
  week: string;
  who: string;
  state: SheetState;
  note: string | null;
  with_activity: boolean;
  may_change: boolean;
  may_decide: boolean;
  decided_by: string | null;
  approvers: string[];
  days: SheetDay[];
};
export type SheetLine = {
  id: string | null;
  person_id: string;
  who: string;
  state: SheetState;
  note: string | null;
  /** The confirmed minutes of each day, from Monday. */
  hours: number[];
  approver: string | null;
  may_decide: boolean;
};
export type SheetsPage = {
  found: number;
  waiting: number;
  waiting_ids: string[];
  /** The other weeks in which some wait for the reader. */
  elsewhere: { week: string; waiting: number }[];
  may_decide: boolean;
  lines: SheetLine[];
};

/** The Monday of the week that a day is in. */
export const weekOf = (date: string) => daysAfter(date, -((new Date(date).getUTCDay() + 6) % 7));
/** The week that an address asks for. Last week when it asks for none, or for one that hasn't begun. */
export const chosenWeek = (asked: unknown, today: string) =>
  isDate(asked) && asked <= today && asked > daysAfter(today, -390) ? weekOf(asked) : daysAfter(weekOf(today), -7);
/** This week and the twelve before it, and the chosen one when it is older. The newest comes last, as with days. */
export function weeksToChoose(chosen: string, today: string) {
  const weeks = Array.from({ length: 13 }, (_, ago) => daysAfter(weekOf(today), (ago - 12) * 7));
  return chosen < weeks[0]! ? [chosen, ...weeks] : weeks;
}
/** "14–20 Dec", or "28 Dec – 3 Jan 2027". */
export function weekWords(week: string, today: string) {
  const last = daysAfter(week, 6);
  return week.slice(0, 7) === last.slice(0, 7)
    ? `${Number(week.slice(8))}–${shortDay(last, today)}`
    : `${shortDay(week, today)} – ${shortDay(last, today)}`;
}
/** The last working day of a week. A week can be sent from then on. */
export const lastWorkingDay = (week: string) => daysAfter(week, 4);
/** "Mon 14". */
export const dayInWeek = (date: string) =>
  `${["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][new Date(date).getUTCDay()]} ${Number(date.slice(8))}`;

export type SheetTab = "mine" | "approve";
export type SheetLook = { week: string; today: string; tab: SheetTab; page: number; who?: string };

type AskedSheets = Partial<Record<"week" | "tab" | "page" | "who", unknown>>;
/** What an address asks for. */
export function sheetLook(asked: AskedSheets, today: string): SheetLook {
  const { who } = asked;
  return {
    week: chosenWeek(asked.week, today),
    today,
    tab: asked.tab === "mine" ? "mine" : "approve",
    page: pageOf(asked.page),
    who: typeof who === "string" && isUuid(who) ? who : undefined,
  };
}
const isUuid = (typed: string) => /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(typed);

export function sheetsAddress(look: { week: string; tab?: SheetTab; page?: number; who?: string }) {
  const { week, tab, page = 1, who } = look;
  const asked = new URLSearchParams({
    week,
    ...(tab && { tab }),
    ...(who && { who }),
    ...(page > 1 && { page: `${page}` }),
  });
  return `/work-timesheets?${asked}`;
}

/** Hours with one decimal, as in the list of timesheets. */
export const hourWords = (minutes: number) => (minutes ? (minutes / 60).toFixed(1) : "—");
export const minuteWords = (minutes: number | null) => (minutes ? duration(minutes) : "—");
const sumOf = (minutes: number[]) => minutes.reduce((sum, one) => sum + one, 0);
export const totalWords = (hours: number[]) => (sumOf(hours) / 60).toFixed(1);

type SheetColumn = [head: string, cell: (day: SheetDay) => string];
/** The columns of one timesheet, for the page and for its file. `task` is the company's own word. */
export const sheetColumns = ({ with_activity }: Pick<Sheet, "with_activity">, task: string): SheetColumn[] => [
  ...(with_activity ? [["From activity", (day) => minuteWords(day.activity_min)] satisfies SheetColumn] : []),
  [`${task} time`, (day) => minuteWords(day.task_min)],
  ...(with_activity ? [] : [["Added by hand", (day) => minuteWords(day.added_min)] satisfies SheetColumn]),
  ["Confirmed", (day) => (day.confirmed_min || day.is_typed ? duration(day.confirmed_min) : "—")],
];

export const sheetRows = (sheet: Sheet, task: string): string[][] => {
  const columns = sheetColumns(sheet, task);
  return [
    ["Day", ...columns.map(([head]) => head), "Note"],
    ...sheet.days.map((day) => [dayInWeek(day.day), ...columns.map(([, cell]) => cell(day)), day.note ?? ""]),
  ];
};
export const listRows = (lines: SheetLine[], week: string): string[][] => [
  ["Person", ...[0, 1, 2, 3, 4, 5, 6].map((day) => dayInWeek(daysAfter(week, day))), "Total", "Status", "Approver"],
  ...lines.map(({ who, hours, state, approver }) => [
    who,
    ...hours.map(hourWords),
    totalWords(hours),
    sheetStates[state][0],
    approver ?? "",
  ]),
];
export const emptyDays = (days: number) =>
  `Couldn't submit. ${count(days, "day")} ${days === 1 ? "has" : "have"} no entries.`;

export type Report = { day: string; at: string; finished: string | null; blocked: string | null; plan: string | null };
export type ReportsPage = {
  /** Which of the two reports the company asks for. */
  self: boolean;
  day: boolean;
  today: string;
  may_write: boolean;
  has_manager: boolean;
  mine: Report | null;
  past: Report[];
  found: number;
  /** Nothing for an Employee. Those who wrote none have only a name. */
  team: ({ id: string; who: string } & Partial<Report>)[] | null;
};
export const reportTitle = ({ self, day }: Pick<ReportsPage, "self" | "day">) =>
  self && day ? "Daily self-report and end-of-day report" : self ? "Daily self-report" : "End-of-day report";
