import type { Scorecard } from "@/modules/reports/pages";
import type { Step } from "@/modules/import/import";
import { aboutKinds, importedWords } from "@/modules/import/kinds";
import type { SchedulesPage } from "@/modules/reports/schedules";
import { reportNames, type Answer, type ReportChoices } from "@/modules/reports/reports";
import type { TargetsPage } from "@/modules/targets/targets";
import { ownWords } from "@/modules/words/words";
import taken from "./reports.json";

/** The week of the prototype's reports, and what it works out for its own people. */
export const demoFilters = { from: "2026-12-15", to: "2026-12-21" };

type Row = [string, string, string, string, number, number | null, number | null];
const everyone = taken.rows as Row[];
const named = new Map(everyone.map(([number, name, title]) => [number, { name, title }]));

const attendance = everyone.map(([number, person, title, location, days, worked, percent]) => ({
  ...{ number, person, title, location, days, silent: 0, worked, target: null },
  productive: worked === null || percent === null ? null : (worked * percent) / 100,
}));
const answer = (rows: Record<string, unknown>[], more: Partial<Answer> = {}): Answer => ({
  ...{ found: rows.length, rows, one_person: false, chosen: {}, large: false, has_target: false, ...demoFilters },
  ...more,
});

export const demoReport = answer(attendance);
export const emptyReport = answer([]);
export const largeReport = answer(attendance, { found: 124_310, large: true });
/** With targets, a long name, and someone whose device sent nothing. */
export const oddReport = answer(
  [
    {
      ...attendance[0],
      person: "Venkatanarasimharajuvaripeta Lakshminarayanan",
      title: "Senior Documentation Executive, night shift",
      target: 2700,
    },
    { ...attendance[1], days: 0, silent: 4, worked: null, productive: null },
    { ...attendance[2], days: 1, target: 540 },
  ],
  { has_target: true },
);

const listed = (names: string[]) => names.map((name) => ({ id: name.toLowerCase(), name }));
export const demoReportChoices: ReportChoices = {
  reports: [...reportNames],
  people: everyone.map(([id, name]) => ({ id, name })),
  teams: listed(taken.teams),
  places: Object.entries(taken.places).map(([name, areas]) => ({
    ...{ id: name.toLowerCase(), name },
    areas: areas.map((area) => ({ id: `${name} ${area}`.toLowerCase(), name: area })),
  })),
  projects: taken.projects.map((name) => ({ id: name.slice(0, 4), name: name.slice(5) })),
  tasks: [],
};

const percentOf = new Map(everyone.map(([number, , , , , , percent]) => [number, percent]));
export const demoScorecard: Scorecard = {
  week: "2026-12-14",
  found: taken.scores.length,
  rows: (taken.scores as [string, number, number | null, number, number, number][]).map(
    ([number, days, worked, late, done, flags]) => ({
      ...{ number, person: named.get(number)!.name, title: named.get(number)!.title, days, worked, late, done, flags },
      // The prototype has no figure here.
      on_time: null,
      productive: worked === null ? null : (worked * (percentOf.get(number) ?? 0)) / 100,
    }),
  ),
};
export const emptyScorecard: Scorecard = { ...demoScorecard, found: 0, rows: [] };

const goal = (
  level: "person" | "team" | "role",
  who: string,
  words: string,
  [on_time, late, missed]: [number, number, number],
  status: "on_track" | "behind" | "at_risk",
) => ({ id: `${level} ${who}`, level, who, words, on_time, late, missed, status });

const hours: TargetsPage["hours"] = (taken.hours as [string, number, number][]).map(([number, worked, productive]) => ({
  ...{ number, ...named.get(number)!, worked, productive, worked_target: 2700, productive_target: 1920 },
}));
export const demoTargets: TargetsPage = {
  ...{ may_edit: true, week: "2026-12-14", month: "2026-12-01", found: hours.length, goals_found: 4 },
  ...{ worked_target: 2700, productive_target: 1920, hours },
  goals: [
    goal("team", "Sales team", "20 tasks a month", [12, 3, 1], "behind"),
    goal("team", "Accounts team", "GST tasks by the 11th", [4, 0, 0], "on_track"),
    goal("role", "Documentation Executive", "15 tasks a month", [9, 2, 0], "on_track"),
    goal("person", "Aditya Rao", "8 design tasks a month", [3, 1, 2], "at_risk"),
  ],
  choices: {
    person: demoReportChoices.people,
    team: demoReportChoices.teams,
    role: listed(["Accountant", "Documentation Executive"]),
  },
  now: [{ for: "team", who: "sales", worked_hours: 45, productive_hours: 32, tasks: "20 tasks a month" }],
};
export const noTargets: TargetsPage = {
  ...demoTargets,
  ...{ found: 0, goals_found: 0, worked_target: null, productive_target: null, hours: [], goals: [], now: [] },
};
/** Everyone with a target of their own, one of them without any hours. */
export const oddTargets: TargetsPage = {
  ...demoTargets,
  ...{ may_edit: false, worked_target: null, productive_target: null, choices: null, goals_found: 0, goals: [] },
  found: 2,
  hours: [
    { ...hours[0]!, worked_target: 2250, productive_target: null },
    { ...hours[1]!, worked: null, productive: null, worked_target: 600 },
  ],
};

export const demoSchedules: SchedulesPage = {
  reports: [...reportNames],
  me: { id: "arjun", name: "Arjun Menon", email: "arjun.m@demoexports.example" },
  schedules: [
    {
      ...{ id: "1", report: "attendance", repeats: "daily", format: "xlsx", owner: null },
      to: ["Rahul Varma", "Sneha Kurian", "Thomas Mathew"],
    },
    { id: "2", report: "worked", repeats: "weekly", format: "pdf", owner: null, to: ["All managers"] },
    { id: "3", report: "budgets", repeats: "monthly", format: "xlsx", owner: null, to: ["Arjun Menon"] },
  ],
};

const users = [
  [4, "Arun Pillai", "arun.p", "Head Office", "arun.p@demoexports.example", "duplicate: username"],
  [9, "Sita Ram", "sita.r", "Kollam", "sita.r@demoexports.example", "unknown: location"],
  [14, "Jose K", "jose.k", "Head Office", "jose.k", "invalid: email"],
  [15, "Mini Joy", "mini.j", "Head Office", "mini.j@demoexports.example", ""],
] as const;
/** As in the prototype: four rows to see, of a hundred. */
export const demoPreview = {
  at: "preview",
  kind: "users",
  rows: users.map(([row, name, username, location, email]) => ({ row, name, username, location, email })),
  preview: {
    ...{ id: "1", found: 4, good: 1 },
    problems: users.flatMap(([row, , , , , why]) => (why ? [{ row, why }] : [])),
  },
} satisfies Step;
export const demoImported: Step = {
  at: "done",
  kind: "users",
  words: importedWords("users", 1, 3, aboutKinds(ownWords([])).users),
  skipped: demoPreview.rows.filter(({ row }) => demoPreview.preview.problems.some((one) => one.row === row)),
  problems: demoPreview.preview.problems,
};
/** Every row is good, and more than fit at once. A name is long. */
export const goodPreview: Step = {
  at: "preview",
  kind: "tasks",
  rows: Array.from({ length: 64 }, (_, n) => ({
    row: n + 2,
    project: "P001",
    title: n ? `Count shelf ${n}` : "Reconcile the shipping bills of the December quarter with the bank's advice notes",
  })),
  preview: { id: "2", found: 64, good: 64, problems: [] },
};
