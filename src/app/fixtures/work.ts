import type { SearchResults } from "@/modules/search/search";
import {
  statuses,
  type Choices,
  type MyWork,
  type Project,
  type ProjectsPage,
  type Status,
  type Task,
  type TaskLine,
  type TasksPage,
  type WorkHome,
} from "@/modules/work/work";
import type {
  ArchivePage,
  CustomField,
  FieldsPage,
  OrgPerson,
  RecurringPage,
  Template,
  TemplatesPage,
} from "@/modules/work/setup";
import type { CheckLine, ChecksPage } from "@/modules/work/checks";
import type {
  EstimatesPage,
  ReportsPage,
  Sheet,
  SheetLine,
  SheetsPage,
  UntaggedLine,
  UntaggedPage,
} from "@/modules/work/reconcile";
import type { TimeLine, TimerNow } from "@/modules/work/timer";
import { daysAfter } from "@/modules/activity/day";
import made from "./work.json";

/** The prototype's own projects and tasks, in the form in which the database answers. */
export const demoChoices = made.choices satisfies Choices;
export const demoProjects = {
  found: made.projects.length,
  may_create: true,
  shows_clients: true,
  projects: made.projects as ProjectsPage["projects"],
} satisfies ProjectsPage;
export const noProjects: ProjectsPage = { found: 0, may_create: true, shows_clients: true, projects: [] };

export const demoProject = {
  ...made.project,
  idle_pause: "inherit",
  company_pauses: true,
  expected: {
    names: ["Microsoft Outlook", "Microsoft Excel", "Microsoft Word", "mail.demoexports.example"],
    may_edit: true,
  },
} as Project;
export const newProject: Project = {
  ...demoProject,
  children: [],
  boards: demoProject.boards.map((board) => ({ ...board, tasks: 0 })),
  expected: { names: [], may_edit: true },
};

const page = (all: unknown[], size = all.length): TasksPage => {
  const tasks = all as TaskLine[];
  const counts = Object.keys(statuses).map((status) => [status, tasks.filter((one) => one.status === status).length]);
  return {
    found: tasks.length,
    counts: Object.fromEntries(counts) as Record<Status, number>,
    today: demoChoices.today,
    tasks: tasks.slice(0, size),
    views: [],
  };
};
/** The board has them all on one page. */
export const allDemoTasks = page(made.tasks);
export const demoTasks = page(made.tasks, 50);
/**
 * The prototype's Gantt view shows 30. Its tasks have no start: each bar has a column of 3 days for every 4 hours of the
 * estimate, so the start that fits is worked out here.
 */
export const ganttTasks = page(
  made.tasks.map((task) => {
    const [first, last] = [daysAfter(demoChoices.today, -14), daysAfter(demoChoices.today, 25)];
    const end = Math.floor((Date.parse(task.due_on < last ? task.due_on : last) - Date.parse(first)) / 86_400_000 / 3);
    const start = Math.max(0, end - Math.max(1, Math.ceil(task.estimate_min / 240)) + 1);
    return { ...task, start_on: daysAfter(first, start * 3) };
  }),
  30,
);
/** What the prototype doesn't have: views that were kept, a card that rests, and tasks without dates. */
export const oddTasks: TasksPage = {
  ...page(
    made.tasks.slice(0, 6).map((one, place) => ({ ...one, may_edit: place > 1, due_on: place ? one.due_on : null })),
  ),
  views: [
    { id: "v1", name: "All of them", layout: "board", show: "all", project: null, board: null },
    { id: "v2", name: "Late at Dubai", layout: "gantt", show: "overdue", project: "P001", board: null },
  ],
};
export const demoBoard = page(made.board);
export const noTasks = page([]);

/** One time on a task, on 21 December in India. */
const ran = (from: string, to: string, minutes: number, more: Partial<TimeLine> = {}): TimeLine => ({
  id: from,
  who: "Karthik Iyer",
  started_at: `2026-12-21T${from}:00+05:30`,
  ended_at: `2026-12-21T${to}:00+05:30`,
  minutes,
  stop_reason: "stopped",
  edit_reason: null,
  edited_by: null,
  confirmed_by: null,
  may_edit: true,
  ...more,
});

/** What the check found in one timer, on 21 December in India. */
const flag = (
  who: string,
  code: string,
  [from, to]: [string, string],
  app: string | null,
  minutes: number,
  tier: CheckLine["tier"],
  more: Partial<CheckLine> = {},
): CheckLine => ({
  id: `${code} ${app}`,
  who,
  code,
  title: made.tasks.find((one) => one.code === code)?.title ?? "",
  from: `2026-12-21T${from}:00+05:30`,
  to: `2026-12-21T${to}:00+05:30`,
  app,
  minutes,
  tier,
  state: "open",
  is_work_account: false,
  decided_by: null,
  may_add: true,
  ...more,
});
const openFlags = [
  flag("Karthik Iyer", "P001-TSK-004", ["14:05", "15:40"], "youtube.com", 6, "not_allowed"),
  flag("Karthik Iyer", "P001-TSK-004", ["14:05", "15:40"], "web.whatsapp.com", 14, "allowed_not_expected"),
  flag("Reshma Krishnan", "P003-TSK-001", ["10:10", "12:55"], "Google Chrome", 18, "allowed_not_expected"),
  flag("Anjali Thomas", "P009-TSK-003", ["15:00", "16:20"], "instagram.com", 3, "not_allowed"),
  flag("Sanjay Patil", "P003-TSK-004", ["11:30", "13:10"], "shopping.example", 4, "not_allowed", {
    is_work_account: true,
  }),
  flag("Aditya Rao", "P004-TSK-019", ["09:42", "19:42"], null, 600, "stopped"),
];
const checks = (lines: CheckLine[], more: Partial<ChecksPage> = {}): ChecksPage => ({
  open: openFlags.length,
  found: lines.length,
  any: true,
  long: 10,
  short: 2,
  is_on: true,
  off_for: 1,
  has_devices: true,
  no_list: 0,
  may_decide: true,
  may_edit_time: true,
  lines,
  ...more,
});
export const demoChecks = checks(openFlags);
/** Every kind of result, as someone sees them who may only look. */
export const allChecks = checks(
  [
    ...openFlags.slice(2),
    flag("Meera Pillai", "P001-TSK-003", ["09:40", "11:15"], "Microsoft Teams", 12, "allowed_not_expected", {
      state: "accepted_once",
      decided_by: "Rahul Varma",
    }),
    flag("Meera Pillai", "P001-TSK-003", ["09:40", "11:15"], "Microsoft Excel", 41, "expected", { state: "fine" }),
    flag("Meera Pillai", "P001-TSK-003", ["09:40", "11:15"], "Private time", 15, "private", { state: "fine" }),
  ],
  { may_decide: false, may_edit_time: false, found: 120, no_list: 3 },
);
export const noChecks = checks([], { open: 0, any: false });
/** Nobody has said yet what is expected. */
export const noLists: ChecksPage = { ...noChecks, no_list: 4 };

export const demoTask = {
  ...made.task,
  idle_pause: "inherit",
  tells_idle: true,
  safety_hours: 10,
  expected: {
    from_project: ["icegate.gov.in", "dgft.gov.in", "Adobe Acrobat", "Microsoft Word"],
    own: ["Adobe Acrobat"],
    may_edit: true,
  },
  flags: openFlags.slice(0, 2),
  may_start: true,
  time: { may_edit: true, entries: [ran("09:42", "11:15", 93), ran("14:05", "15:40", 95)], stopped: null },
  feedback: null,
  checklist: [],
  recurring: null,
  blocked_by: [],
  hidden_blockers: 0,
  can_block: made.tasks.slice(0, 12).map(({ id, code, title }) => ({ id, code, title })),
  fields: [
    { id: "f1", name: "Container no.", kind: "text", choices: [], value: "TGHU 884213 7" },
    { id: "f2", name: "Buyer PO no.", kind: "text", choices: [], value: null },
  ],
} as unknown as Task;
/** A timer that was forgotten, and one whose time was put right. */
export const stoppedTask: Task = {
  ...demoTask,
  time: {
    may_edit: true,
    entries: [
      ran("08:00", "08:45", 45, {
        stop_reason: "safety",
        edit_reason: "Left at a quarter to nine",
        edited_by: "Rahul Varma",
      }),
      ran("09:42", "19:42", 600, { stop_reason: "safety" }),
    ],
    stopped: {
      id: "09:42",
      who: "Karthik Iyer",
      at: "2026-12-21T19:42:00+05:30",
      hours: 10,
      minutes: 600,
      is_mine: false,
    },
  },
};
/** What the prototype has only in parts: a checklist, a repeat, and things it waits for. */
export const fullTask: Task = {
  ...demoTask,
  status: "done",
  feedback: 4,
  checklist: [
    { id: "k1", words: "Check the freight terms with the buyer", is_done: true },
    { id: "k2", words: "Attach the signed copy", is_done: false },
  ],
  recurring: {
    id: "r1",
    repeats: "monthly",
    on_day: 3,
    every_days: null,
    next_on: "2027-01-03",
    ends_on: null,
    may_edit: true,
  },
  blocked_by: made.tasks
    .slice(0, 2)
    .map(({ id, code, title }) => ({ id, code, title, status: "in_progress" as const })),
  hidden_blockers: 1,
  fields: [
    ...demoTask.fields,
    { id: "f3", name: "Port of loading", kind: "choice", choices: ["Kochi", "Mumbai"], value: "Kochi" },
    { id: "f4", name: "Sailing date", kind: "date", choices: [], value: "2027-01-08" },
  ],
};
/** What the prototype doesn't have: a finished task with parts, seen by someone who may only look. */
export const doneTask: Task = {
  ...demoTask,
  status: "done",
  description: null,
  comments: [],
  files: [],
  history: [],
  may_edit: false,
  may_start: false,
  logged_min: null,
  time: { may_edit: false, entries: [], stopped: null },
  expected: null,
  flags: null,
  may_comment: false,
  can_be_mentioned: [],
  can_be_parent: [],
  subtasks: (["done", "todo"] as const).map((status, place) => ({
    id: `s${place}`,
    code: `P001-TSK-01${place}`,
    title: ["Check the prices", "Send it to the buyer"][place]!,
    status,
    may_edit: false,
  })),
};

const repeating = (code: string, on_day: number) => ({
  id: code,
  code,
  title: made.tasks.find((task) => task.code === code)!.title,
  repeats: "monthly" as const,
  on_day,
  every_days: null,
  next_on: "2027-01-01",
  ends_on: null,
  may_edit: true,
});
export const demoRecurring: RecurringPage = {
  today: demoChoices.today,
  may_add: true,
  found: 2,
  recurring: [repeating("P003-TSK-001", 1), repeating("P003-TSK-006", 3)],
  can_repeat: demoTask.can_block,
};
export const noRecurring: RecurringPage = { ...demoRecurring, found: 0, recurring: [] };

const template = (code: string, name: string, from: string | null, jobs: string[], boards: number[]): Template => ({
  id: code,
  code,
  name,
  from,
  boards: boards.length,
  tasks: boards.reduce((sum, tasks) => sum + tasks),
  jobs,
  content: boards.map((tasks, board) => ({
    name: ["Main", "Papers", "Payment"][board]!,
    tasks: Array.from({ length: tasks }, (_, place) => ({
      title: ["Agree the plan", "Collect the papers", "Send the first draft", "Check and close"][place % 4]!,
      type_id: "Task",
      estimate_min: 120,
      starts_after: place,
      due_after: place + 2,
      job: jobs[place % (jobs.length || 1)] ?? null,
    })),
  })),
});
export const demoTemplates: TemplatesPage = {
  may_edit: true,
  may_remove: true,
  may_use: true,
  templates: [
    template("TP-01", "Export order — sea freight", null, ["Sales Executive", "Documentation Executive"], [6, 4, 4]),
    template("TP-02", "Monthly GST filing", "Thomas Mathew", ["Accounts Executive"], [6]),
    template("TP-03", "New supplier onboarding", "Sneha Kurian", ["Purchase Executive"], [7]),
    template("TP-04", "Event or trade fair", null, ["Content Executive", "Graphic Designer"], [6, 6]),
    template("TP-05", "Simple project (4 stages)", null, [], [4]), // words-ok: the prototype's own template
  ],
};
export const noTemplates: TemplatesPage = { ...demoTemplates, templates: [] };

const field = (name: string, kind: CustomField["kind"], projects: string[]): CustomField => ({
  id: name,
  name,
  kind,
  choices: kind === "choice" ? ["Kochi", "Mumbai"] : [],
  is_everywhere: !projects.length,
  projects,
  other_projects: 0,
  tasks: 0,
});
const named = (name: string) => ({ id: name, name });
export const demoFields: FieldsPage = {
  may_edit: true,
  company: "Demo Exports",
  fields: [
    field("Container no.", "text", ["P001", "P005"]),
    field("Buyer PO no.", "text", []),
    field("Port of loading", "choice", ["P001", "P005", "P009"]),
  ],
  // words-ok: the types of the prototype
  types: ["Task", "Subtask", "Milestone", "Shipment", "Document"].map((name, place) => ({
    ...named(name),
    is_fixed: place < 3,
  })),
  skills: ["Export documentation", "Tally", "GST", "Photoshop", "Negotiation", "Arabic"].map(named),
};
export const noFields: FieldsPage = { ...demoFields, fields: [], types: demoFields.types.slice(0, 3), skills: [] };

export const demoOrg = made.org as OrgPerson[];
export const demoArchive: ArchivePage = {
  today: demoChoices.today,
  found: 2,
  items: [
    {
      kind: "project",
      id: "P007",
      code: "P007",
      name: "Warehouse stock audit — Q3",
      archived_on: "2026-11-30",
      may_restore: true,
    },
    {
      kind: "task",
      id: "TSK-0018",
      code: "TSK-0018",
      name: "Collect Diwali bonus vouchers list",
      archived_on: "2026-11-12",
      may_restore: true,
    },
  ],
};
export const noArchive: ArchivePage = { ...demoArchive, found: 0, items: [] };

export const demoHome = made.home as WorkHome;
export const emptyHome: WorkHome = { ...demoHome, projects: 0, tasks: 0, listed: [], upcoming: [], late: [] };
/** As Work looks to someone with one task of their own. */
export const quietHome: WorkHome = {
  ...emptyHome,
  tasks: 1,
  done: 0,
  people: 1,
  active: 0,
  completed: 0,
  on_hold: 0,
  overdue_projects: 0,
  due_this_week: 0,
  overdue: 0,
};
/** The prototype has the same time twice. */
const today = (id: string, from: string, to: string) => ({
  id,
  code: "P004-TSK-003",
  title: null,
  started_at: `2026-12-22T${from}:00+05:30`,
  ended_at: `2026-12-22T${to}:00+05:30`,
  minutes: 93,
});
export const demoMine = {
  ...made.mine,
  tells_idle: true,
  time_today: [today("e1", "09:42", "11:15"), today("e2", "11:20", "12:05")],
} as MyWork;
export const demoTimer = {
  safety_hours: 10,
  tells_idle: true,
  timer: {
    id: "e3",
    code: "P004-TSK-003",
    title: "Write product descriptions",
    project: "Trade fair catalogue 2027",
    state: "paused",
    seconds: 2885,
    pauses: true,
  },
  stopped: null,
} satisfies TimerNow;
export const forgotten: TimerNow = {
  ...demoTimer,
  timer: null,
  stopped: { id: "e0", code: "P004-TSK-019", hours: 10 },
};
export const noWork: MyWork = {
  ...demoMine,
  found: 0,
  counts: { open: 0, watching: 0, favourites: 0, done: 0 },
  tasks: [],
  time_today: [],
  projects: [],
};
export const demoFound = made.search as SearchResults;
export const nothingFound: SearchResults = {
  people: { found: 0, listed: [] },
  devices: { found: 0, listed: [] },
  tasks: { found: 0, listed: [] },
};

const share = (one: { logged_min: number; estimate_min: number }) => one.logged_min / one.estimate_min;
const compared = made.tasks
  .filter((one) => one.logged_min > 0)
  .sort((one, other) => share(other) - share(one))
  .map(({ code, title, assignee, estimate_min, logged_min }) => ({
    code,
    title,
    assignee,
    estimate_min,
    actual_min: logged_min,
  }));
export const demoEstimates: EstimatesPage = {
  over_percent: 10,
  found: compared.length,
  tasks: compared,
  projects: [],
};
export const noEstimates: EstimatesPage = { over_percent: 10, found: 0, tasks: [], projects: [] };
/** What the prototype doesn't have: tasks without an estimate, and the sums of projects. */
export const oddEstimates: EstimatesPage = {
  over_percent: 10,
  found: 120,
  tasks: [
    ...compared.slice(0, 3),
    { ...compared[4]!, estimate_min: 90, actual_min: 97 },
    { ...compared[5]!, estimate_min: null, assignee: null },
  ],
  projects: [
    {
      code: "P001",
      name: "Container booking — Dubai order",
      tasks: 6,
      without: 2,
      estimate_min: 1800,
      actual_min: 2100,
    },
    { code: "P004", name: "Trade fair catalogue 2027", tasks: 9, without: 0, estimate_min: 4200, actual_min: 1995 },
    { code: "P006", name: "Mumbai key accounts — Q1 plan", tasks: 0, without: 3, estimate_min: null, actual_min: null },
  ],
};

/** Worked time without a timer, on 21 December in India. */
const worked = (
  who: string,
  [from, to]: [string, string],
  minutes: number,
  app: [string, string | null],
  code: string,
): UntaggedLine => ({
  person_id: who,
  who,
  is_mine: false,
  from: `2026-12-21T${from}:00+05:30`,
  to: `2026-12-21T${to}:00+05:30`,
  minutes,
  apps: [{ name: app[0], detail: app[1] }],
  guess: { id: code, code, title: made.tasks.find((one) => one.code === code)!.title },
  may_confirm: true,
});
const untagged = [
  worked("Karthik Iyer", ["12:10", "12:48"], 38, ["Microsoft Excel", "Price list Jan 2027.xlsx"], "P001-TSK-004"),
  worked(
    "Meera Pillai",
    ["16:30", "17:05"],
    35,
    ["Microsoft Outlook", "Enquiry from Gulf Harbour Foods"],
    "P001-TSK-007",
  ),
  worked("Reshma Krishnan", ["15:15", "15:40"], 25, ["gst.gov.in", null], "P003-TSK-003"),
];
export const demoUntagged: UntaggedPage = { found: 3, is_own: false, lines: untagged };
export const noUntagged: UntaggedPage = { found: 0, is_own: false, lines: [] };
/** As an Employee sees their own: no apps, and one time that no task fits. */
export const myUntagged: UntaggedPage = {
  found: 1,
  is_own: true,
  lines: untagged.slice(0, 2).map((line, place) => ({
    ...line,
    who: "Karthik Iyer",
    is_mine: true,
    apps: null,
    guess: place ? null : line.guess,
  })),
};

const demoWeek = "2026-12-14";
const sheetLines = made.sheets.map((sheet) => ({
  ...sheet,
  id: sheet.who,
  person_id: sheet.who,
  note: null,
  may_decide: sheet.state === "submitted",
})) as SheetLine[];
const waiting = sheetLines.filter((line) => line.may_decide).map((line) => line.id!);
export const demoSheets: SheetsPage = {
  found: sheetLines.length,
  waiting: waiting.length,
  waiting_ids: waiting,
  elsewhere: [],
  may_decide: true,
  lines: sheetLines,
};
export const noSheets: SheetsPage = {
  found: 0,
  waiting: 0,
  waiting_ids: [],
  elsewhere: [],
  may_decide: true,
  lines: [],
};
/** As someone sees them who may only look. */
export const seenSheets: SheetsPage = {
  ...demoSheets,
  waiting: 0,
  waiting_ids: [],
  elsewhere: [],
  may_decide: false,
  lines: sheetLines.slice(0, 8).map((line, place) => ({
    ...line,
    may_decide: false,
    ...(place === 2 && { state: "returned", note: "Saturday hours missing task notes" }), // words-ok: made-up note
    ...(place === 4 && { approver: null }),
  })),
};
const mySheet = (minutes: number[], more: Partial<Sheet> = {}): Sheet => ({
  id: "mine",
  week: demoWeek,
  who: "Neha Bhat",
  state: "submitted",
  note: null,
  with_activity: true,
  may_change: false,
  may_decide: false,
  decided_by: null,
  approvers: ["Rahul Varma"],
  days: minutes.map((confirmed, place) => ({
    day: daysAfter(demoWeek, place),
    activity_min: confirmed ? confirmed + 20 : null,
    task_min: confirmed && confirmed - 35,
    added_min: 0,
    confirmed_min: confirmed,
    note: null,
    is_typed: false,
  })),
  ...more,
});
const usualWeek = [480, 396, 432, 492, 306, 0, 0];
export const demoSheet = mySheet(usualWeek);
/** Someone whose time comes from timers and from what they add. */
export const handSheet = mySheet(usualWeek, {
  id: null,
  state: "draft",
  with_activity: false,
  may_change: true,
  days: demoSheet.days.map((day, place) => ({
    ...day,
    activity_min: null,
    added_min: day.confirmed_min && 35,
    is_typed: place < 6,
    note: place === 5 ? "Leave: a wedding in the family, agreed with Rahul on Monday" : null,
  })),
});
export const returnedSheet = mySheet(usualWeek, {
  state: "returned",
  note: "Saturday hours missing task notes", // words-ok: made-up note
  may_change: true,
  approvers: ["Rahul Varma", "Divya Nair"],
});
export const sheetToDecide = { ...demoSheet, may_decide: true };

const reportsPage = (more: Partial<ReportsPage>): ReportsPage => ({
  self: true,
  day: true,
  today: demoChoices.today,
  may_write: true,
  has_manager: true,
  mine: {
    day: demoChoices.today,
    at: `${demoChoices.today}T10:00:00+05:30`,
    finished: "Booked 2 reefer containers; PI-2291 sent for review.",
    blocked: null,
    plan: "Confirm stuffing date with the warehouse.",
  },
  past: [],
  found: 0,
  team: null,
  ...more,
});
const reportOf = (who: string, minute: number) => ({
  id: who,
  who,
  day: "2026-12-21",
  at: `2026-12-21T18:${minute}:00+05:30`,
  finished: "Finished 3 tasks · no blockers", // words-ok: what someone wrote
  blocked: null,
  plan: null,
});
const teamReports = [
  reportOf("Divya Nair", 28),
  reportOf("Rahul Varma", 25),
  reportOf("Sneha Kurian", 22),
  reportOf("Thomas Mathew", 29),
  reportOf("Faizal Rahman", 26),
  reportOf("Priya Deshpande", 23),
];
export const demoReports = reportsPage({ found: teamReports.length, team: teamReports });
export const myReports = reportsPage({
  past: [{ day: "2026-12-21", at: "2026-12-21T18:24:00+05:30", finished: null, blocked: null, plan: null }],
});
/** Everything a report can hold, and people who sent none. */
export const fullReports = reportsPage({
  day: false,
  found: 120,
  past: [
    {
      day: "2026-12-21",
      at: "2026-12-21T18:24:00+05:30",
      finished: "Sent the price list.\nCalled the forwarder twice.",
      blocked: "The forwarder doesn't answer.",
      plan: "Go there in person.",
    },
  ],
  team: [
    { ...teamReports[0]!, blocked: "Waiting for the bank's letter of credit", plan: "Call the bank at 10" },
    { id: "none", who: "Sneha Kurian" },
  ],
});
export const noReports = reportsPage({ mine: null, team: [] });
