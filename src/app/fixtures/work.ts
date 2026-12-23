import type { Choices, Project, ProjectsPage, Task, TaskLine, TasksPage } from "@/modules/work/work";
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

const page = (tasks: unknown[], found = tasks.length): TasksPage => ({
  found,
  today: demoChoices.today,
  tasks: tasks as TaskLine[],
});
export const demoTasks = page(made.tasks, made.found);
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
