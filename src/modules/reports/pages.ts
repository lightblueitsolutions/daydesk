import { results, whatOf, type Entry } from "@/modules/ai/activity";
import type { Cell } from "@/lib/files/cell";
import { duration } from "@/lib/formats";
import {
  daysAfter,
  known,
  modeWords,
  nowWords,
  productiveShare,
  typingSpeed,
  verdictWords,
  type Figures,
  type Listed,
  type PersonDay,
} from "@/modules/activity/day";
import { statusWords, type Summary } from "@/modules/overview/overview";
import type { EntryRow } from "@/modules/audit/entry";
import type { Modules } from "@/modules/me/modules";
import type { Words } from "@/modules/words/words";
import { decisionOf, whyOf, type CheckLine } from "@/modules/work/checks";
import {
  dayInWeek,
  hourWords,
  sheetColumns,
  sheetStates,
  sumOf,
  totalWords,
  type Sheet,
  type SheetDay,
  type SheetLine,
} from "@/modules/work/reconcile";
import { clock, count, minutes, moment, personColumn, share, text, type AnyColumn, type ReportColumn } from "./columns";

/** One person's week, as the database answers it. */
export type ScoreLine = {
  number: string;
  person: string;
  title: string | null;
  days: number;
  worked: number | null;
  productive: number | null;
  late: number | null;
  /** Nothing for a reader without Work. */
  done: number | null;
  on_time: number | null;
  /** Nothing for a reader who may not see what the check found, and about themselves. */
  flags: number | null;
};
export type Scorecard = { week: string; found: number; rows: ScoreLine[] };
export const scoresOnAPage = 50;

export const scoreColumns = ({ task }: Words, has: Modules): ReportColumn<ScoreLine>[] => [
  {
    ...personColumn,
    detail: { head: "Designation", cell: ({ title }) => text(title) },
  },
  { head: "Days", number: true, cell: ({ days }) => count(days) },
  { head: "Worked", number: true, cell: ({ worked }) => minutes(worked) },
  { head: "Productive", number: true, cell: ({ worked, productive }) => share(productive, worked) },
  { head: "Late", number: true, cell: ({ late }) => count(late) },
  ...(has.work
    ? ([
        { head: `${task.Many} done`, number: true, cell: ({ done }) => count(done) },
        { head: "On time", number: true, cell: ({ done, on_time }) => share(on_time, done) },
        { head: "Flags", number: true, cell: ({ flags }) => count(flags) },
      ] satisfies ReportColumn<ScoreLine>[])
    : []),
];

const person = <Row extends { name: string; title: string | null }>(): ReportColumn<Row>[] => [
  { head: "Person", cell: (row) => text(row.name) },
  { head: "Designation", cell: (row) => text(row.title) },
];
/** A figure of a day that has any. */
const figure = (day: Figures | null, cell: (figures: Figures) => Cell) => {
  const figures = known(day);
  return figures ? cell(figures) : text(null);
};

type SummaryRow = Summary["rows"][number];
/** The list on Yesterday's summary, without the bars. */
export const summaryColumns = ({ area }: Words): AnyColumn[] =>
  [
    ...person<SummaryRow>(),
    { head: area.One, cell: (row) => text(row.area) },
    { head: "First", cell: (row) => clock(row.day?.first_at, row.time_zone) },
    { head: "Last", cell: (row) => clock(row.day?.last_at, row.time_zone) },
    { head: "Worked", number: true, cell: (row) => figure(row.day, ({ worked }) => minutes(worked)) },
    { head: "Idle", number: true, cell: (row) => figure(row.day, ({ idle }) => minutes(idle)) },
    { head: "Productive", number: true, cell: (row) => figure(row.day, (day) => share(day.productive, day.worked)) },
    { head: "Status", cell: ({ status }) => text(statusWords[status]?.[1]) },
  ] satisfies ReportColumn<SummaryRow>[];

/** The list of People. `isToday` when the day isn't over. */
export const peopleColumns = ({ location, area }: Words, isToday: boolean): AnyColumn[] =>
  [
    ...person<Listed>(),
    { head: "Mode", cell: (row) => text(modeWords[row.mode] + (row.own_mode ? " · own" : "")) },
    { head: location.One, cell: (row) => text(row.location) },
    { head: area.One, cell: (row) => text(row.area) },
    { head: "Devices", number: true, cell: ({ devices }) => count(devices) },
    {
      head: "Worked",
      number: true,
      cell: (row) =>
        figure(row.day, ({ worked, state }) => {
          const cell = minutes(worked);
          return state === "partial" && !isToday ? text(`${cell.words} so far`) : cell;
        }),
    },
    { head: "Idle", number: true, cell: (row) => figure(row.day, ({ idle }) => minutes(idle)) },
    { head: "Private", number: true, cell: (row) => figure(row.day, (day) => minutes(day.private || null)) },
    { head: "Productive", number: true, cell: (row) => figure(row.day, (day) => share(day.productive, day.worked)) },
    { head: "Typing", number: true, cell: (row) => figure(row.day, (day) => count(typingSpeed(day), " WPM")) },
    { head: "Now", cell: ({ now }) => text(nowWords[now][1]) },
  ] satisfies ReportColumn<Listed>[];

/** The last row may be the sum of what didn't fit, which is in no group. */
type AppRow = Omit<PersonDay["apps"][number], "verdict"> & { verdict: PersonDay["apps"][number]["verdict"] | null };
/** The apps and websites of one person's day. */
export const personColumns: AnyColumn[] = [
  { head: "App or website", cell: ({ name }) => text(name) },
  { head: "Group", cell: ({ verdict }) => text(verdict && verdictWords[verdict]) },
  { head: "Window / address", wrap: true, cell: ({ detail }) => text(detail) },
  { head: "Time", number: true, cell: ({ seconds }) => minutes(seconds / 60) },
] satisfies ReportColumn<AppRow>[];

/** The figures at the top of one person's day. */
export const personFacts = ({ day, location, area, teams }: PersonDay, words: Words): string[] => {
  const figures = known(day);
  return [
    `${location} › ${area} · ${words.team.Many}: ${teams.join(", ") || "—"}`,
    ...(figures
      ? [
          [
            `Worked ${duration(figures.worked)}`,
            figures.idle !== null && `idle ${duration(figures.idle)}`,
            `productive ${productiveShare(figures) ?? "—"}`,
            figures.private > 0 && `Private time ${duration(figures.private)}`,
          ]
            .filter(Boolean)
            .join(" · "),
        ]
      : ["No data for this day"]),
  ];
};

/** One person's week, day by day. */
export const sheetFileColumns = (sheet: Pick<Sheet, "with_activity">, task: string): AnyColumn[] =>
  [
    { head: "Day", cell: ({ day }) => text(dayInWeek(day)) },
    ...sheetColumns(sheet, task).map(([head, of]) => ({
      head,
      number: true,
      cell: (day: SheetDay) => minutes(of(day)),
    })),
    { head: "Note", wrap: true, cell: ({ note }) => text(note) },
  ] satisfies ReportColumn<SheetDay>[];

/** Hours that Excel shows with one decimal, as on the page. The whole value is there, so that a sum is right. */
const tenths = (words: string, of: number): Cell =>
  words === "—" ? { words } : { words, value: of / 60, format: "0.0" };
/** Everyone's timesheet of one week. */
export const sheetsColumns = (week: string): AnyColumn[] =>
  [
    { head: "Person", cell: ({ who }) => text(who) },
    ...[0, 1, 2, 3, 4, 5, 6].map((place) => ({
      head: dayInWeek(daysAfter(week, place)),
      number: true,
      cell: ({ hours }: SheetLine) => tenths(hourWords(hours[place]!), hours[place]!),
    })),
    { head: "Total", number: true, cell: ({ hours }) => tenths(totalWords(hours), sumOf(hours)) },
    { head: "Status", cell: ({ state }) => text(sheetStates[state][0]) },
    { head: "Approver", cell: ({ approver }) => text(approver) },
  ] satisfies ReportColumn<SheetLine>[];

/** What the check of tasks found. `task` is what the customer calls one. */
export const checkColumns = (task: string, timeZone: string): AnyColumn[] =>
  [
    { head: "Person", cell: ({ who }) => text(who) },
    { head: task, cell: ({ code }) => text(code) },
    { head: "Title", wrap: true, cell: ({ title }) => text(title) },
    { head: "From", cell: ({ from }) => moment(from, timeZone) },
    { head: "To", cell: ({ to }) => moment(to, timeZone) },
    {
      head: "App or website",
      cell: (line) => text([line.app, line.is_work_account && "(work account only)"].filter(Boolean).join(" ")),
    },
    { head: "Minutes", number: true, cell: (line) => count(line.minutes) },
    { head: "Why flagged", cell: (line) => text(whyOf(line)) },
    { head: "Decision", cell: (line) => text(decisionOf(line)) },
  ] satisfies ReportColumn<CheckLine>[];

/** With the names as the page says them. */
export const aiColumns = (words: Words, timeZone: string): AnyColumn[] =>
  [
    { head: "When", cell: ({ at }) => moment(at, timeZone) },
    { head: "Person", cell: ({ person }) => text(person) },
    { head: "AI app", cell: ({ app }) => text(app) },
    { head: "What", cell: (entry) => text(whatOf(entry, words)) },
    { head: "About", wrap: true, cell: ({ about }) => text(about) },
    { head: "Result", cell: ({ result }) => text(results[result]) },
  ] satisfies ReportColumn<Entry>[];

export const auditColumns = (timeZone: string): AnyColumn[] =>
  [
    { head: "When", cell: ({ at }) => moment(at, timeZone) },
    { head: "Who", cell: ({ who }) => text(who) },
    { head: "What", cell: ({ what }) => text(what) },
    { head: "Detail", wrap: true, cell: ({ detail }) => text(detail) },
  ] satisfies ReportColumn<EntryRow>[];
