import { day as dayWords, shortDay } from "@/lib/formats";
import { daysAfter, isDate } from "@/modules/activity/day";
import { idOf } from "@/modules/overview/overview";
import type { Words } from "@/modules/words/words";
import { projectCode, taskCode } from "@/modules/work/work";
import { pageOf } from "@/ui/pager";

/** The standard reports, by the names that the database and the addresses have for them. */
export const reportNames = [
  "attendance",
  "worked",
  "productivity",
  "apps",
  "input",
  "alerts",
  "tasktime",
  "recon",
  "timesheets",
  "estimates",
  "budgets",
  "targets",
  "completion",
  "prints",
  "usb",
  "live",
  "private",
  "devices",
] as const;
export type ReportName = (typeof reportNames)[number];
export const reportNamed = (asked: string) => reportNames.find((name) => name === asked.toLowerCase());

/** The title of each report and what it is about. */
export const aboutReports = ({ project, task }: Words): Record<ReportName, [title: string, about: string]> => ({
  attendance: ["Attendance", "First and last activity, late, missing"],
  worked: ["Worked and idle time", "Per person per day"],
  productivity: ["Productivity", "Productive, neutral, unproductive"],
  apps: ["Apps and websites", "Time per app and site"],
  input: ["Typing and mouse", "WPM, click rate, mouse activity"],
  alerts: ["Alerts", "By type, person, place"],
  tasktime: [`${task.One} time`, `${task.One} timers by person and ${project.one}`],
  recon: [`${task.One} vs activity`, "Flags and decisions"],
  timesheets: ["Timesheets", "Status and hours"],
  estimates: ["Estimated vs actual", `Per ${task.one} and ${project.one}`],
  budgets: ["Budget burn", "Hours and money used"],
  targets: ["Targets", "Actual vs expected"],
  completion: [`${task.One}-completion targets`, "On time, late, missed"],
  prints: ["Print jobs", "Documents and pages"],
  usb: ["USB and scans", "Devices and files"],
  live: ["Live view log", "Who watched what"],
  private: ["Private time", "Use vs daily limit"],
  devices: ["Device health and inventory", "Status, versions, hardware"],
});
/** Under its name in the database, or as it is when it isn't one of these. */
export const reportTitle = (name: string, words: Words) => aboutReports(words)[name as ReportName]?.[0] ?? name;

export const filterKeys = ["person", "team", "location", "area", "project", "task", "from", "to"] as const;
export type FilterKey = (typeof filterKeys)[number];
/** What was chosen above a report. Days are always there; the rest only when it is chosen. */
export type Filters = Partial<Record<FilterKey, string>>;

type Asked = Partial<Record<string, string | string[]>>;

/** A report covers a year at most. */
export const mostDays = 366;
export const periodFits = (from: string, to: string) => from <= to && daysAfter(from, mostDays) > to;

/** What an address asks for. Something that nothing can have is left out. */
export function filtersOf(asked: Asked): Filters {
  const { from, to } = asked;
  const days = isDate(from) && isDate(to) && periodFits(from, to);
  const text = (key: FilterKey) => (typeof asked[key] === "string" ? asked[key].trim() : "");
  const found: Record<FilterKey, string | undefined> = {
    person: /^[1-9]\d{7}$/.exec(text("person"))?.[0],
    team: idOf(text("team")),
    location: idOf(text("location")),
    area: idOf(text("area")),
    project: projectCode(text("project")),
    task: taskCode(text("task")),
    from: days ? from : undefined,
    to: days ? to : undefined,
  };
  return Object.fromEntries(Object.entries(found).filter(([, value]) => value));
}

const queryOf = (filters: Filters, more: Record<string, string> = {}) => {
  const query = new URLSearchParams();
  for (const key of filterKeys) if (filters[key]) query.set(key, filters[key]);
  for (const [name, value] of Object.entries(more)) query.set(name, value);
  return query.size ? `?${query}` : "";
};

export const reportsPage = "/rep-list";
export const scorecardPage = "/rep-scorecard";
export const schedulesPage = "/rep-schedules";
export const reportAddress = (name: ReportName, filters: Filters = {}, page = 1) =>
  `/report-${name}${queryOf(filters, page > 1 ? { page: `${page}` } : {})}`;
export const reportPageOf = (asked: Asked) => pageOf(asked.page);

export const formats = [
  { value: "xlsx", label: "Excel (.xlsx)" },
  { value: "pdf", label: "PDF" },
] as const;
export type Format = (typeof formats)[number]["value"];
export const formatOf = (asked: unknown) => formats.find(({ value }) => value === asked)?.value;

/** The lists that can be downloaded from a page of their own. None may have the name of a report. */
export const pageFiles = [
  "summary",
  "people",
  "person",
  "scorecard",
  "timesheet-week",
  "day-checks",
  "audit",
  "ai-activity",
] as const;
export type PageFile = (typeof pageFiles)[number];

/** Where a file comes from. */
export const fileAddress = (name: ReportName | PageFile, format: Format, asked: Record<string, string | undefined>) => {
  const query = new URLSearchParams({ format });
  for (const [key, value] of Object.entries(asked)) if (value) query.set(key, value);
  return `/report/${name}/download?${query}`;
};

/** Added to the address of the list when a file that was asked for isn't there. */
export const fileGone = "file=gone";
export const fileWaits = "file=wait";

export const tooLarge = "This report is large. We'll email it to you.";

/** What every report says about itself. */
export type Answer = {
  found: number;
  rows: Record<string, unknown>[];
  from: string;
  to: string;
  one_person: boolean;
  /** The names of what was chosen. */
  chosen: Partial<Record<Exclude<FilterKey, "from" | "to">, string>>;
  /** It has more rows than a page or a direct download may ask for. */
  large?: boolean;
  has_target?: boolean;
  /** Of the Targets report: whether anyone has a target for worked hours, and for productive ones. */
  has_worked?: boolean;
  has_productive?: boolean;
  over_percent?: number;
  knows_rates?: boolean;
  currency?: string;
  scans?: boolean;
};

type Named = { id: string; name: string };
export type ReportChoices = {
  reports: ReportName[];
  people: Named[];
  teams: Named[];
  places: (Named & { areas: Named[] })[];
  projects: Named[];
  /** Of the chosen project. */
  tasks: Named[];
};

/** 15–21 Dec 2026, 28 Nov – 4 Dec 2026, or 21 Dec 2026. */
export function periodWords({ from, to }: { from: string; to: string }) {
  if (from === to) return dayWords(to);
  if (from.slice(0, 7) === to.slice(0, 7)) return `${Number(from.slice(8))}–${dayWords(to)}`;
  return `${shortDay(from, to)} – ${dayWords(to)}`;
}

/** What was chosen, for the head of a file: "Team: Sales". */
export const chosenWords = ({ chosen }: Pick<Answer, "chosen">, words: Words) => {
  const names = {
    person: "Person",
    team: words.team.One,
    location: words.location.One,
    area: words.area.One,
    project: words.project.One,
    task: words.task.One,
  };
  return Object.entries(names).flatMap(([key, name]) => {
    const value = chosen[key as keyof typeof names];
    return value ? [`${name}: ${value}`] : [];
  });
};
