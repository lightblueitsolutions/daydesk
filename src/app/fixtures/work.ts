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

export const demoProject = made.project as Project;
export const newProject: Project = {
  ...demoProject,
  children: [],
  boards: demoProject.boards.map((board) => ({ ...board, tasks: 0 })),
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

export const demoTask = {
  ...made.task,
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
export const demoMine = made.mine as MyWork;
export const noWork: MyWork = {
  ...demoMine,
  found: 0,
  counts: { open: 0, watching: 0, favourites: 0, done: 0 },
  tasks: [],
  projects: [],
};
export const demoFound = made.search as SearchResults;
export const nothingFound: SearchResults = {
  people: { found: 0, listed: [] },
  pcs: { found: 0, listed: [] },
  tasks: { found: 0, listed: [] },
};
