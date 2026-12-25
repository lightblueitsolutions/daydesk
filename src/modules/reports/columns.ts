import { momentOf, timeOf } from "@/lib/dates";
import type { Cell } from "@/lib/files/cell";
import { count as countWords, day as dayWords, duration, grouped, money } from "@/lib/formats";
import { clickRate, productiveShare, typingSpeed, type Input } from "@/modules/activity/day";
import { alertName } from "@/modules/alerts/alerts";
import { statusWords, type Status } from "@/modules/overview/overview";
import { eventWords, type Usb } from "@/modules/device-logs/logs";
import { hardwareWords, usedAs, type Form, type Hardware, type Device } from "@/modules/devices/device";
import { lengthWords } from "@/modules/recordings/clips";
import { goalLevel, goalStates, type Goal } from "@/modules/targets/targets";
import type { Words } from "@/modules/words/words";
import { budgetHours, budgetLook, type BudgetLine } from "@/modules/work/billing";
import { decisionOf, markOf, whyOf, type CheckLine } from "@/modules/work/checks";
import { estimateOf, sheetStates, type SheetState } from "@/modules/work/reconcile";
import { minutesToHours } from "@/modules/work/work";
import type { Mark } from "@/ui/marks";
import { periodWords, type Answer, type ReportName } from "./reports";

/** What stands in one place of a report. A mark makes it a badge on the page. */
export type ReportCell = Cell & { mark?: Mark | "neutral" };
export type ReportColumn<Row> = {
  head: string;
  number?: boolean;
  wrap?: boolean;
  /** How the page draws it: with the person's initials, or in the font of codes. */
  look?: "person" | "code";
  cell: (row: Row) => ReportCell;
  /** Small under the words on the page. A file has a column for it. */
  detail?: { head: string; cell: (row: Row) => ReportCell };
};
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- each report has rows of its own
export type AnyColumn = ReportColumn<any>;

// ------------------------------------------------------------------------------------------------ words with their numbers

const MINUTES = 24 * 60;
/** 38h 10m, and 45m under an hour. */
const long = '[<0.0416666][m]"m";[h]"h "mm"m"';
/** 1,56,544. */
const many = "[>=10000000]##\\,##\\,##\\,##0;[>=100000]##\\,##\\,##0;#,##0";

const none: ReportCell = { words: "—" };
export const text = (words: string | null | undefined, mark?: ReportCell["mark"]): ReportCell =>
  words ? { words, mark } : none;
export const count = (value: number | null | undefined, after = ""): ReportCell =>
  value == null
    ? none
    : { words: grouped(value) + after, value, format: after ? `${many.split(";").at(-1)}"${after}"` : many };
export const minutes = (value: number | null | undefined): ReportCell =>
  value == null ? none : { words: duration(value), value: Math.round(value) / MINUTES, format: long };
/** 8h and 1.5h, as an estimate is typed. */
const hours = (value: number | null | undefined): ReportCell =>
  value ? { words: `${minutesToHours(value)}h`, value: Number(minutesToHours(value)), format: 'General"h"' } : none;
export const share = (part: number | null | undefined, whole: number | null | undefined): ReportCell =>
  part == null || !whole
    ? none
    : { words: productiveShare({ productive: part, worked: whole })!, value: part / whole, format: "0%" };
const amount = (value: number | null | undefined, currency: string): ReportCell => {
  if (value == null) return none;
  const words = money(value, currency);
  const [before] = /^[^\d-]*/.exec(words)!;
  const cents = Number.isInteger(value) ? "" : ".00";
  const format = many
    .split(";")
    .map((part) => part.replace(/^(\[[^\]]+\])?/, `$1"${before}"`) + cents)
    .join(";");
  return { words, value, format };
};

/** Excel counts days from the end of 1899. */
const dayNumber = (date: string) => Date.parse(date) / 86_400_000 + 25_569;
/** "14:05", as a part of a day. */
const clockPart = (words: string) => {
  const [hour, minute] = words.split(":").map(Number);
  return (hour! * 60 + minute!) / MINUTES;
};
export const date = (value: string | null | undefined): ReportCell =>
  value ? { words: dayWords(value), value: dayNumber(value), format: "d mmm yyyy" } : none;
const month = (value: string): ReportCell => ({
  words: dayWords(value).replace(/^\d+ /, ""),
  value: dayNumber(value),
  format: "mmm yyyy",
});
export const moment = (value: string | null | undefined, zone: string): ReportCell => {
  if (!value) return none;
  // A large file has very many of these, so the clock is read once: "04 Mar 2026, 14:05".
  const words = momentOf(value, zone);
  const [day, time] = words.split(", ");
  return { words, value: dayNumber(`${day} UTC`) + clockPart(time!), format: 'dd mmm yyyy", "hh:mm' };
};
export const clock = (value: string | null | undefined, zone: string): ReportCell => {
  if (!value) return none;
  const words = timeOf(value, zone);
  return { words, value: clockPart(words), format: "hh:mm" };
};

const noData = "No data: device offline";

// ------------------------------------------------------------------------------------------------- the columns of each report

type Someone = { person: string | null; number: string | null; title?: string | null };
type At = { at: string; zone: string };

export const personColumn: ReportColumn<Someone> = {
  head: "Person",
  look: "person",
  cell: ({ person }) => text(person),
};
const titled: ReportColumn<Someone> = {
  ...personColumn,
  detail: { head: "Designation", cell: ({ title }) => text(title) },
};
const when: ReportColumn<At> = { head: "When", cell: ({ at, zone }) => moment(at, zone) };
const week: ReportColumn<{ week: string }> = {
  head: "Week",
  cell: ({ week: from }) => {
    const to = new Date(Date.parse(from) + 6 * 86_400_000).toISOString().slice(0, 10);
    return text(periodWords({ from, to }));
  },
};
const device: ReportColumn<{ device: string }> = { head: "Device", look: "code", cell: (row) => text(row.device) };
const task = (words: Words): ReportColumn<{ task: string }> => ({
  head: words.task.One,
  look: "code",
  cell: (row) => text(row.task),
});

type Target = { target: number | null };
const target: ReportColumn<Target> = { head: "Target", number: true, cell: (row) => minutes(row.target) };

/** Typed once here, so that every report below is checked against its own rows. */
const table = <Row>(...columns: (ReportColumn<Row> | false | undefined)[]) =>
  columns.filter((column) => !!column) as AnyColumn[];

type Attendance = Someone &
  Target & { location: string; days: number; silent: number; worked: number | null; productive: number | null };
type Day = At & {
  day: string;
  first: string | null;
  last: string | null;
  status: Status;
  worked: number | null;
  productive: number | null;
};
type Worked = Someone & { day: string; silent: boolean } & Partial<
    Record<"worked" | "break" | "idle" | "private", number | null>
  >;
type Productivity = Someone & Target & Record<"worked" | "productive" | "neutral" | "unproductive", number>;
type App = { name: string; kind: "app" | "site"; people: number; minutes: number; share: number | null };
type Alert = Someone & {
  type: string;
  /** The name of the rule, for an alert of a rule. */
  rule: string | null;
  location: string | null;
  area: string | null;
  times: number;
  latest: string;
  zone: string;
};
type Tracked = { task: string; title: string; person: string | null; estimate: number | null; tracked: number };
type Flag = Someone &
  Pick<CheckLine, "app" | "minutes" | "tier" | "state" | "decided_by"> & { day: string; task: string };
type SheetRow = Someone & { week: string; minutes: number; state: SheetState; approver: string | null };
type Budget = BudgetLine & { project: string; name: string; period_min: number };
type Week = Someone & { week: string } & Record<
    "worked" | "worked_target" | "productive" | "productive_target",
    number | null
  >;
type Print = At &
  Someone & {
    device: string;
    document: string | null;
    printer: string | null;
    pages: number | null;
    copies: number | null;
  };
type Plug = At &
  Someone & {
    kind: "usb" | "scan";
    device: string;
    usb_device: string | null;
    event: Usb["event"] | null;
    file: string | null;
  };
type Live = At & Someone & { viewer: string; device: string; kind: "video" | "wall"; seconds: number | null };
type Private = Someone & { day: string; private: number; limit: number };
type DeviceRow = Omit<Someone, "number"> & {
  device: string;
  windows_name: string;
  form: Form | null;
  description?: string | null;
  use: Device["use"];
  location: string | null;
  area: string | null;
  seat: Device["seat"];
  version: string;
  last_seen_at: string | null;
  zone: string;
  windows: string | null;
  make: string | null;
  model: string | null;
  processor: string | null;
  memory_mb: number | null;
  disks: Hardware["disks"];
};

const seatWords: Record<Device["seat"], [string, Mark]> = {
  ok: ["Has a seat", "success"],
  waiting: ["Waiting for seat", "warning"],
  unassigned: ["Unassigned", "offline"],
};
const viewWords = { video: "Full screen", wall: "Live wall" };
const plain = ([words, mark]: [string, ReportCell["mark"]]) => text(words, mark);

/** The hardware of a device, in the words of its own page. */
const hardware = (head: "Desktop or laptop" | "Make, model" | "CPU" | "RAM" | "Disks"): ReportColumn<DeviceRow> => ({
  head,
  cell: ({ windows, form, make, model, processor, memory_mb, disks }) =>
    text(
      hardwareWords({
        ...{ windows: windows ?? "", form, make, model, processor, disks, memoryMb: memory_mb },
        ...{ graphics: null, displays: null, uuid: null, changedAt: null },
      })[head],
    ),
});

/** The columns of a report, for the page and for its files. */
export function columnsOf(name: ReportName, answer: Answer, words: Words): AnyColumn[] {
  const { location, area, project } = words;
  const place = [
    { head: location.One, cell: (row: { location: string | null }) => text(row.location) },
    { head: area.One, cell: (row: { area: string | null }) => text(row.area) },
  ] as const;
  switch (name) {
    case "attendance":
      return answer.one_person
        ? table<Day>(
            { head: "Day", cell: ({ day }) => date(day) },
            { head: "First activity", cell: ({ first, zone }) => clock(first, zone) },
            { head: "Last activity", cell: ({ last, zone }) => clock(last, zone) },
            {
              head: "Status",
              cell: ({ status }) => {
                const said = statusWords[status];
                return said ? text(said[1], said[0]) : none;
              },
            },
            { head: "Worked", number: true, cell: ({ worked }) => minutes(worked) },
            { head: "Productive", number: true, cell: ({ worked, productive }) => share(productive, worked) },
          )
        : table<Attendance>(
            titled,
            place[0],
            {
              head: "Days worked",
              number: true,
              cell: ({ days, silent }) =>
                !days && silent
                  ? text(noData)
                  : { words: countWords(days, "day"), value: days, format: '[=1]0" day";0" days"' },
            },
            { head: "Worked", number: true, cell: ({ worked }) => minutes(worked) },
            { head: "Productive", number: true, cell: ({ worked, productive }) => share(productive, worked) },
            answer.has_target && target,
          );
    case "worked":
      return table<Worked>(
        titled,
        { head: "Day", cell: ({ day }) => date(day) },
        { head: "Worked", number: true, cell: ({ silent, worked }) => (silent ? text(noData) : minutes(worked)) },
        { head: "Idle", number: true, cell: ({ idle }) => minutes(idle) },
        { head: "Break", number: true, cell: (row) => minutes(row.break) },
        { head: "Private time", number: true, cell: (row) => minutes(row.private) },
      );
    case "productivity":
      return table<Productivity>(
        titled,
        { head: "Worked", number: true, cell: ({ worked }) => minutes(worked) },
        { head: "Productive", number: true, cell: ({ productive }) => minutes(productive) },
        { head: "Neutral", number: true, cell: ({ neutral }) => minutes(neutral) },
        { head: "Unproductive", number: true, cell: ({ unproductive }) => minutes(unproductive) },
        { head: "Productive share", number: true, cell: ({ worked, productive }) => share(productive, worked) },
        answer.has_target && target,
      );
    case "apps":
      return table<App>(
        { head: "App or website", wrap: true, cell: (row) => text(row.name) },
        { head: "Kind", cell: ({ kind }) => text(kind === "site" ? "Website" : "App") },
        { head: "People", number: true, cell: ({ people }) => count(people) },
        { head: "Time", number: true, cell: (row) => minutes(row.minutes) },
        {
          head: "Share",
          number: true,
          cell: (row) =>
            row.share === null ? none : { words: `${row.share}%`, value: row.share / 100, format: "0.0%" },
        },
      );
    case "input": {
      const figure = (value: number | null, after: string) => count(value, after);
      return table<Someone & Input>(
        titled,
        { head: "Typing speed", number: true, cell: (row) => figure(typingSpeed(row), " WPM") },
        { head: "Click rate", number: true, cell: (row) => figure(clickRate(row), " / min") },
        { head: "Mouse active", number: true, cell: ({ mouse }) => minutes(mouse) },
        { head: "Key presses", number: true, cell: ({ keys }) => count(keys) },
      );
    }
    case "alerts":
      return table<Alert>(
        { head: "Alert", cell: ({ type, rule }) => text(rule ?? alertName(type, words)) },
        personColumn,
        ...place,
        { head: "Times", number: true, cell: ({ times }) => count(times) },
        { head: "Latest", cell: ({ latest, zone }) => moment(latest, zone) },
      );
    case "tasktime":
      return table<Tracked & { project: string | null }>(
        task(words),
        {
          head: "Title",
          wrap: true,
          cell: (row) => text(row.title),
          detail: { head: project.One, cell: (row) => text(row.project) },
        },
        { head: "Person", cell: ({ person }) => text(person) },
        { head: "Estimate", number: true, cell: ({ estimate }) => hours(estimate) },
        { head: "Tracked", number: true, cell: ({ tracked }) => minutes(tracked) },
      );
    case "estimates":
      return table<Tracked>(
        task(words),
        { head: "Title", wrap: true, cell: (row) => text(row.title) },
        { head: "Person", cell: ({ person }) => text(person) },
        { head: "Estimate", number: true, cell: ({ estimate }) => hours(estimate) },
        { head: "Tracked", number: true, cell: ({ tracked }) => minutes(tracked) },
        {
          head: "Status",
          cell: ({ estimate, tracked }) => {
            const how = estimateOf(estimate, tracked, answer.over_percent ?? 10);
            return how ? text(how.words, how.mark) : text("No estimate", "neutral");
          },
        },
      );
    case "recon":
      return table<Flag>(
        { head: "Day", cell: ({ day }) => date(day) },
        personColumn,
        task(words),
        { head: "App or website", wrap: true, cell: ({ app }) => text(app) },
        { head: "Time", number: true, cell: (row) => minutes(row.minutes) },
        { head: "Why flagged", cell: (row) => text(whyOf(row), markOf(row)) },
        { head: "Decision", wrap: true, cell: (row) => text(decisionOf(row)) },
      );
    case "timesheets":
      return table<SheetRow>(
        titled,
        week,
        { head: "Hours", number: true, cell: (row) => minutes(row.minutes) },
        { head: "Status", cell: ({ state }) => plain(sheetStates[state]) },
        { head: "Approver", cell: ({ approver }) => text(approver) },
      );
    case "budgets": {
      const currency = answer.currency ?? "INR";
      return table<Budget>(
        { head: project.One, look: "code", cell: (row) => text(row.project) },
        { head: "Name", wrap: true, cell: (row) => text(row.name) },
        { head: "In these days", number: true, cell: (row) => minutes(row.period_min) },
        { head: "Hours used", number: true, cell: (row) => minutes(row.used_min) },
        {
          head: "Hours budget",
          number: true,
          cell: ({ budget_min }) =>
            budget_min
              ? { words: budgetHours(budget_min), value: +(budget_min / 60).toFixed(2), format: 'General"h"' }
              : none,
        },
        answer.knows_rates && {
          head: "Money used",
          number: true,
          cell: ({ used_amount }) => amount(used_amount, currency),
        },
        answer.knows_rates && {
          head: "Money budget",
          number: true,
          cell: ({ budget_amount }) => amount(budget_amount, currency),
        },
        {
          head: "Status",
          cell: (row) => {
            const how = budgetLook(row);
            return how ? text(how.words, how.mark) : none;
          },
        },
      );
    }
    case "targets":
      return table<Week>(
        titled,
        week,
        { head: "Worked", number: true, cell: ({ worked }) => minutes(worked) },
        answer.has_worked && { head: "Worked target", number: true, cell: (row) => minutes(row.worked_target) },
        { head: "Productive", number: true, cell: ({ productive }) => minutes(productive) },
        answer.has_productive && {
          head: "Productive target",
          number: true,
          cell: (row) => minutes(row.productive_target),
        },
      );
    case "completion":
      return table<Goal & { month: string }>(
        { head: "Who", cell: (goal) => text(goalLevel(goal)) },
        { head: "Target", wrap: true, cell: (goal) => text(goal.words) },
        { head: "Month", cell: (goal) => month(goal.month) },
        { head: "On time", number: true, cell: ({ on_time }) => count(on_time) },
        { head: "Late", number: true, cell: ({ late }) => count(late) },
        { head: "Missed", number: true, cell: ({ missed }) => count(missed) },
        { head: "Status", cell: ({ status }) => plain(goalStates[status]) },
      );
    case "prints":
      return table<Print>(
        when,
        personColumn,
        device,
        { head: "Document", wrap: true, cell: (row) => text(row.document) },
        { head: "Printer", cell: ({ printer }) => text(printer) },
        { head: "Pages", number: true, cell: ({ pages }) => count(pages) },
        { head: "Copies", number: true, cell: ({ copies }) => count(copies) },
      );
    case "usb":
      return table<Plug>(
        when,
        { head: "What", cell: ({ event }) => text(event ? eventWords[event] : "Scanned") },
        personColumn,
        device,
        { head: "USB device or scanner", cell: ({ usb_device }) => text(usb_device) },
        answer.scans && { head: "File", wrap: true, cell: ({ file }) => text(file) },
      );
    case "live":
      return table<Live>(
        when,
        { head: "Viewer", cell: ({ viewer }) => text(viewer) },
        personColumn,
        device,
        { head: "View", cell: ({ kind }) => text(viewWords[kind]) },
        {
          head: "Length",
          number: true,
          cell: ({ seconds }) =>
            seconds === null
              ? text("Still open")
              : { words: lengthWords(seconds), value: seconds / 86_400, format: '[m]"m "ss"s"' },
        },
      );
    case "private":
      return table<Private>(
        { head: "Day", cell: ({ day }) => date(day) },
        titled,
        { head: "Private time", number: true, cell: (row) => minutes(row.private) },
        { head: "Daily limit", number: true, cell: ({ limit }) => minutes(limit) },
        {
          head: "Status",
          cell: (row) =>
            row.private > row.limit ? text("Over the limit", "warning") : text("Within the limit", "success"),
        },
      );
    case "devices":
      return table<DeviceRow>(
        device,
        { head: "Windows name", cell: (row) => text(row.windows_name) },
        { head: "Used by", cell: ({ use }) => text(use && usedAs[use]) },
        { head: "Person", cell: ({ person }) => text(person) },
        ...place,
        { head: "Seat", cell: ({ seat }) => plain(seatWords[seat]) },
        { head: "Version", look: "code", cell: ({ version }) => text(version) },
        { head: "Last seen", cell: ({ last_seen_at, zone }) => moment(last_seen_at, zone) },
        { head: "Windows", cell: ({ windows }) => text(windows) },
        ...(["Desktop or laptop", "Make, model", "CPU", "RAM", "Disks"] as const).map(hardware),
        { head: "Description", cell: ({ description }) => text(description ?? null) },
      );
  }
}

/** The columns as a file has them: what stands small under the words on the page gets a column of its own. */
export const inFile = (columns: AnyColumn[]): AnyColumn[] =>
  columns.flatMap((column) => (column.detail ? [column, column.detail] : [column]));
