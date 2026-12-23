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

export const demoTask = made.task as Task;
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
