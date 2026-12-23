import { duration, shortDay } from "@/lib/formats";
import type { Words } from "@/modules/words/words";
import type { Mark } from "@/ui/marks";

/** What the pages of Work show, as the database answers it. The rules live in the database. */
export type Named = { id: string; name: string };
export type Status = "todo" | "in_progress" | "in_review" | "done";
export type Priority = "low" | "normal" | "high" | "urgent";
export type ProjectStatus = "active" | "on_hold" | "completed";

export type WorkMenu = {
  projects: number;
  my_open_tasks: number;
  totals: Record<ProjectStatus, number>;
  /** 50 of each status at most. */
  listed: { code: string; name: string; status: ProjectStatus }[];
};

export type ProjectLine = {
  code: string;
  name: string;
  parent: string | null;
  client: string | null;
  owner: string;
  team: string | null;
  boards: number;
  tasks: number;
  is_billable: boolean;
  status: ProjectStatus;
  due_on: string | null;
};
export type ProjectsPage = { found: number; may_create: boolean; projects: ProjectLine[] };

export type Board = Named & { tasks: number };
export type Project = Named & {
  code: string;
  status: ProjectStatus;
  start_on: string | null;
  due_on: string | null;
  is_billable: boolean;
  is_archived: boolean;
  client: Named | null;
  team: Named | null;
  owner: Named;
  parent: (Named & { code: string }) | null;
  children: { code: string; name: string }[];
  boards: Board[];
  may_edit: boolean;
  may_add: boolean;
};

export type TaskLine = {
  id: string;
  code: string;
  title: string;
  type: string;
  assignee: string;
  status: Status;
  priority: Priority;
  due_on: string | null;
  estimate_min: number | null;
  labels: string[];
  comments: number;
  subtasks: number;
  subtasks_done: number;
};
export type TasksPage = { found: number; today: string; tasks: TaskLine[] };

export type TaskName = { id: string; code: string; title: string };
export type Change = { field: string; was: string | null; now_is: string | null };
export type Mentionable = Named & { first: string; title: string | null };
export type Comment = { id: string; by: string; at: string; words: string; mentions: (Named & { said: string })[] };
export type TaskFile = { id: string; name: string; bytes: number; by: string; at: string };

export type Task = Omit<TaskLine, "assignee" | "subtasks" | "subtasks_done" | "comments"> & {
  description: string | null;
  start_on: string | null;
  today: string;
  is_billable: boolean;
  is_archived: boolean;
  type_id: string;
  project: (Named & { code: string }) | null;
  board: Named | null;
  parent: TaskName | null;
  assignee: Named & { title: string | null };
  watchers: Named[];
  subtasks: (TaskName & { status: Status; may_edit: boolean })[];
  comments: Comment[];
  files: TaskFile[];
  history: (Change & { at: string; by: string })[];
  may_edit: boolean;
  may_comment: boolean;
  i_watch: boolean;
  can_be_mentioned: Mentionable[];
  can_be_parent: TaskName[];
};

/** What the pop-ups offer to pick from. */
export type Choices = {
  me: string;
  today: string;
  may_create_projects: boolean;
  may_add: boolean;
  projects: (Named & { code: string; boards: Named[] })[];
  people: Named[];
  types: Named[];
  clients: Named[];
  teams: Named[];
  owners: Named[];
  next_code: string | null;
};

/** How many projects or tasks the database puts on a page. */
export const onAPage = 50;

export const statuses: Record<Status, [string, Mark]> = {
  todo: ["To do", "offline"],
  in_progress: ["In progress", "warning"],
  in_review: ["In review", "warning"],
  done: ["Done", "success"],
};
export const priorities: Record<Priority, string> = { low: "Low", normal: "Normal", high: "High", urgent: "Urgent" };
export const projectStatuses: Record<ProjectStatus, [string, Mark]> = {
  active: ["Active", "success"],
  on_hold: ["On hold", "warning"],
  completed: ["Completed", "offline"],
};

export const optionsOf = (words: Record<string, string | [string, Mark]>) =>
  Object.entries(words).map(([value, label]) => ({ value, label: Array.isArray(label) ? label[0] : label }));

export const filters = [
  ["all", "All"],
  ["mine", "Assigned to me"],
  ["week", "Due this week"],
  ["overdue", "Overdue"],
] as const;
export type Filter = (typeof filters)[number][0];
export const filterOf = (asked: unknown): Filter => filters.find(([value]) => value === asked)?.[0] ?? "all";

export const projectCode = (typed: string) => /^[A-Z0-9]{2,10}$/.exec(typed.toUpperCase())?.[0];
export const taskCode = (typed: string) => /^(?:[A-Z0-9]{2,10}-)?TSK-\d{1,9}$/.exec(typed.toUpperCase())?.[0];

/** 2027-01-05 as "05 Jan", with the year when it is more than about half a year away. */
export function nearDay(date: string | null, today: string) {
  if (!date) return "—";
  const daysAway = Math.abs(Date.parse(date) - Date.parse(today)) / 86_400_000;
  return shortDay(date, daysAway < 180 ? date : "").replace(/^\d /, "0$&");
}

export const isLate = (task: Pick<TaskLine, "due_on" | "status">, today: string) =>
  Boolean(task.due_on && task.due_on < today && task.status !== "done");
/** Today and the six days after it. */
export function isThisWeek(task: Pick<TaskLine, "due_on" | "status">, today: string) {
  if (!task.due_on || task.status === "done") return false;
  const daysAway = (Date.parse(task.due_on) - Date.parse(today)) / 86_400_000;
  return daysAway >= 0 && daysAway <= 6;
}

export const fileSizeWords = (bytes: number) =>
  bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`;

/** "1.5" as 90 minutes, and nothing typed as null. Anything else that isn't a number of hours is undefined. */
export function hoursToMinutes(typed: string) {
  if (!typed) return null;
  return /^\d{1,4}(?:[.,]\d{1,2})?$/.test(typed) ? Math.round(Number(typed.replace(",", ".")) * 60) : undefined;
}
export const minutesToHours = (minutes: number | null) => (minutes === null ? "" : `${+(minutes / 60).toFixed(2)}`);

/** One line of a task's history: what the person did, after their name. */
export function change({ field, was, now_is }: Change, { task }: Words, today: string) {
  if (field === "created") return `created the ${task.one}`;
  if (field === "file") return `attached ${now_is}`;
  if (field === "description") return "edited the description";
  if (field === "archived") return now_is === "true" ? `archived the ${task.one}` : `brought the ${task.one} back`;
  const read: Record<string, [string, (value: string) => string]> = {
    status: ["status", (value) => statuses[value as Status]?.[0] ?? value],
    priority: ["priority", (value) => priorities[value as Priority] ?? value],
    start_on: ["start date", (value) => nearDay(value, today)],
    due_on: ["due date", (value) => nearDay(value, today)],
    estimate_min: ["estimate", (value) => duration(Number(value))],
    is_billable: ["billable", (value) => (value === "true" ? "Yes" : "No")],
  };
  const [name, inWords] = read[field] ?? [field, (value: string) => value];
  const [before, after] = [was, now_is].map((value) => (value === null ? "—" : inWords(value)));
  return `changed ${name} ${before} → ${after}`;
}
