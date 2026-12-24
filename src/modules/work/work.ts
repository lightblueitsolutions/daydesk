import { duration, shortDay } from "@/lib/formats";
import { daysAfter } from "@/modules/activity/day";
import type { Words } from "@/modules/words/words";
import type { Mark } from "@/ui/marks";
import type { CheckLine } from "./checks";
import type { IdleChoice, StoppedTime, TimeLine, TimerNow } from "./timer";
import { repeatFromHistory, type FieldKind, type Recurring } from "./setup";

/** What the pages of Work show, as the database answers it. The rules live in the database. */
export type Named = { id: string; name: string };
export type Status = "todo" | "in_progress" | "in_review" | "done";
export type Priority = "low" | "normal" | "high" | "urgent";
export type ProjectStatus = "active" | "on_hold" | "completed";

export type WorkMenu = {
  timer: TimerNow;
  projects: number;
  my_open_tasks: number;
  /** Yesterday's open flags. Nothing for someone who may not read about them. */
  flags: number | null;
  /** Timesheets that wait for this person. Nothing for someone who approves none. */
  sheets: number | null;
  /** Whether time without a timer is theirs to see. */
  untagged: boolean;
  /** Whether the company asks for a daily report. */
  reports: boolean;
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
export type ProjectsPage = {
  found: number;
  may_create: boolean;
  /** Whether this person may read the names of clients. */
  shows_clients: boolean;
  projects: ProjectLine[];
};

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
  /** There is a parent, and this person may not see it. */
  has_hidden_parent: boolean;
  children: { code: string; name: string }[];
  boards: Board[];
  /** Nothing for someone who may not read about idle time, like what the company chose. */
  idle_pause: IdleChoice | null;
  /** Whether timers pause while the device is idle when the project doesn't say. */
  company_pauses: boolean | null;
  /** The apps and websites that go with it. Nothing for someone who may not read what the check says. */
  expected: { names: string[]; may_edit: boolean } | null;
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
  start_on: string | null;
  due_on: string | null;
  estimate_min: number | null;
  /** Nothing when this person may not read the time of whoever has the task. */
  logged_min: number | null;
  labels: string[];
  comments: number;
  subtasks: number;
  subtasks_done: number;
  /** The lines of its checklist. */
  checks: number;
  checks_done: number;
  may_edit: boolean;
};
/** A way of looking at tasks that a person kept under a name. */
export type SavedView = Named & { layout: View; show: Filter; project: string | null; board: string | null };
export type TasksPage = {
  found: number;
  /** How many there are of each status, on all pages. */
  counts: Record<Status, number>;
  today: string;
  tasks: TaskLine[];
  views: SavedView[];
};

export type TaskName = { id: string; code: string; title: string };
export type Change = { field: string; was: string | null; now_is: string | null };
export type Mentionable = Named & { first: string; title: string | null };
export type Comment = { id: string; by: string; at: string; words: string; mentions: (Named & { said: string })[] };
export type TaskFile = { id: string; name: string; bytes: number; by: string; at: string };

export type Task = Omit<TaskLine, "assignee" | "subtasks" | "subtasks_done" | "comments" | "checks" | "checks_done"> & {
  /** Whether this person may read about idle time. */
  tells_idle: boolean;
  idle_pause: IdleChoice | null;
  safety_hours: number;
  /** Nothing for someone who may not read what the check says. */
  expected: { from_project: string[]; own: string[]; may_edit: boolean } | null;
  flags: CheckLine[] | null;
  may_start: boolean;
  time: {
    /** Whether this person may correct the time of others. */
    may_edit: boolean;
    entries: TimeLine[];
    stopped: StoppedTime | null;
  };
  description: string | null;
  today: string;
  is_billable: boolean;
  is_archived: boolean;
  type_id: string;
  project: (Named & { code: string }) | null;
  board: Named | null;
  parent: TaskName | null;
  /** There is a parent, and this person may not see it. */
  has_hidden_parent: boolean;
  assignee: Named & { title: string | null };
  watchers: Named[];
  subtasks: (TaskName & { status: Status; may_edit: boolean })[];
  comments: Comment[];
  files: TaskFile[];
  history: (Change & { at: string; by: string })[];
  may_comment: boolean;
  i_watch: boolean;
  can_be_mentioned: Mentionable[];
  can_be_parent: TaskName[];
  /** 1 to 5, once it is done. */
  feedback: number | null;
  checklist: { id: string; words: string; is_done: boolean }[];
  recurring: Recurring | null;
  blocked_by: (TaskName & { status: Status })[];
  /** Tasks it waits for that this person may not see. */
  hidden_blockers: number;
  can_block: TaskName[];
  /** The company's own fields that this task has. */
  fields: OwnField[];
};
export type OwnField = Named & { kind: FieldKind; choices: string[]; value: string | null };

type Brief = { code: string; title: string; due_on: string; assignee: string };
export type WorkHome = {
  today: string;
  projects: number;
  active: number;
  completed: number;
  on_hold: number;
  /** Active ones with a task past its due date. */
  overdue_projects: number;
  tasks: number;
  done: number;
  people: number;
  due_this_week: number;
  overdue: number;
  /** 50 at most. */
  listed: {
    code: string;
    name: string;
    is_sub: boolean;
    owner: string;
    status: ProjectStatus;
    tasks: number;
    done: number;
    due_on: string | null;
  }[];
  /** 8 at most of each. */
  upcoming: Brief[];
  late: Brief[];
};

export const myTabs = [
  ["open", "Open"],
  ["watching", "Watching"],
  ["favourites", "Favourites"],
  ["done", "Done"],
] as const;
export type MyTab = (typeof myTabs)[number][0];
export const myTabOf = (asked: unknown): MyTab => myTabs.find(([key]) => key === asked)?.[0] ?? "open";

export type MyWork = {
  found: number;
  today: string;
  tells_idle: boolean;
  counts: Record<MyTab, number>;
  tasks: (Pick<TaskLine, "id" | "code" | "title" | "status" | "priority" | "due_on" | "logged_min"> & {
    project: string | null;
    is_favourite: boolean;
    may_start: boolean;
  })[];
  /** The times their timers ran today. The last one has no end while it still runs. */
  time_today: {
    id: string;
    code: string;
    title: string | null;
    started_at: string;
    ended_at: string | null;
    minutes: number;
  }[];
  projects: { code: string; name: string }[];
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

/** How many projects or tasks are on a page. A board holds more, because its columns stand side by side. */
export const onAPage = 50;
export const onABoard = 200;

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

export const views = [
  ["list", "List", "list"],
  ["board", "Board", "board"],
  ["table", "Table", "table"],
  ["gantt", "Gantt", "gantt"],
] as const;
export type View = (typeof views)[number][0];
export const viewOf = (asked: unknown): View => views.find(([value]) => value === asked)?.[0] ?? "board";

/** What a list of tasks shows, as its address keeps it. */
export type Look = { view: View; show: Filter; page?: number; board?: string };

export function tasksAddress(path: string, { view, show, page = 1, board }: Look) {
  const asked = new URLSearchParams({
    ...(board && { board }),
    ...(view !== "board" && { view }),
    ...(show !== "all" && { show }),
    ...(page > 1 && { page: `${page}` }),
  });
  return asked.size ? `${path}?${asked}` : path;
}

export const projectCode = (typed: string) => /^[A-Z0-9]{2,10}$/.exec(typed.toUpperCase())?.[0];
export const taskCode = (typed: string) => /^(?:[A-Z0-9]{2,10}-)?TSK-\d{1,9}$/.exec(typed.toUpperCase())?.[0];

/** 2027-01-05 as "05 Jan", with the year when it is more than about half a year away. */
export function nearDay(date: string | null, today: string) {
  if (!date) return "—";
  const daysAway = Math.abs(daysBetween(today, date));
  return shortDay(date, daysAway < 180 ? date : "").replace(/^\d /, "0$&");
}

const daysBetween = (one: string, other: string) => Math.round((Date.parse(other) - Date.parse(one)) / 86_400_000);

/** "22–28 Dec": a day and some days after it. */
export function dayRange(first: string, days: number) {
  const [start, end] = [first, daysAfter(first, days)].map((date) => shortDay(date, date));
  const [day, month] = start!.split(" ");
  return `${end!.endsWith(month!) ? day : start}–${end}`;
}

type Dated = Pick<TaskLine, "start_on" | "due_on" | "estimate_min">;
/** The Gantt view has 14 columns of 3 days each, from two weeks ago. */
const [ganttColumns, ganttDays] = [14, 3];
export const ganttDates = (today: string) =>
  Array.from({ length: ganttColumns }, (_, place) => daysAfter(today, place * ganttDays - 14));

/** From when to when a task goes. A start or an end that nobody set comes from the estimate, at 8 hours a day. */
function lasts({ start_on, due_on, estimate_min }: Dated) {
  const more = Math.max(1, Math.ceil((estimate_min ?? 0) / 480)) - 1;
  if (due_on) return { from: start_on ?? daysAfter(due_on, -more), to: due_on };
  return start_on ? { from: start_on, to: daysAfter(start_on, more) } : undefined;
}

/** Where the bar of a task lies. What lies before the first or after the last column stays at that edge. */
export function barOf(task: Dated, today: string) {
  const when = lasts(task);
  if (!when) return undefined;
  const [column, end] = [when.from, when.to].map((date) =>
    Math.max(0, Math.min(ganttColumns - 1, Math.floor((daysBetween(today, date) + 14) / ganttDays))),
  );
  return { ...when, column: column!, columns: end! - column! + 1 };
}

export const isLate = (task: Pick<TaskLine, "due_on" | "status">, today: string) =>
  Boolean(task.due_on && task.due_on < today && task.status !== "done");
/** Today and the six days after it. */
export function isThisWeek(task: Pick<TaskLine, "due_on" | "status">, today: string) {
  if (!task.due_on || task.status === "done") return false;
  const daysAway = daysBetween(today, task.due_on);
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

type Boxes = Record<string, unknown>;
const same = (one: unknown, other: unknown) => JSON.stringify(one) === JSON.stringify(other);

/** What the person changed in a form. The rest isn't sent, so what others changed meanwhile stays. */
export const onlyChanged = (typed: Boxes, shown: Boxes): Boxes =>
  Object.fromEntries(Object.entries(typed).filter(([box, value]) => !same(value, shown[box])));

type TypedBoard = { id: string | null; name: string };

/** The boards of a form when they changed. Those that the person took away are named, so that no other one goes. */
export function boardsAsSent(typed: TypedBoard[], shown: Named[]) {
  if (same(typed, shown)) return {};
  return {
    boards: typed,
    boards_removed: shown.filter(({ id }) => !typed.some((board) => board.id === id)).map(({ id }) => id),
  };
}

/** What the boxes of a form for a project hold before anyone types. */
export const projectBoxes = (project: Project) => ({
  name: project.name,
  status: project.status,
  parent_id: project.parent?.id ?? null,
  client_id: project.client?.id ?? null,
  team_id: project.team?.id ?? null,
  owner_id: project.owner.id,
  start_on: project.start_on,
  due_on: project.due_on,
  is_billable: project.is_billable,
  boards: project.boards.map(({ id, name }) => ({ id, name })),
});

/** The same for a task. */
export const taskBoxes = (task: Task) => ({
  title: task.title,
  description: task.description,
  board_id: task.board?.id ?? null,
  type_id: task.type_id,
  assignee_id: task.assignee.id,
  priority: task.priority,
  start_on: task.start_on,
  due_on: task.due_on,
  estimate_min: hoursToMinutes(minutesToHours(task.estimate_min)) ?? null,
  labels: task.labels,
  is_billable: task.is_billable,
  fields: Object.fromEntries(task.fields.map(({ id, value }) => [id, value])) as Record<string, string | null>,
});

const idleChoices: Record<IdleChoice, string> = { inherit: "Default", on: "Pause when idle", off: "Don't pause" };

/** One line of a task's history: what the person did, after their name. */
export function change({ field, was, now_is }: Change, { task }: Words, today: string) {
  if (field === "created") return `created the ${task.one}`;
  if (field === "file") return `attached ${now_is}`;
  if (field === "description") return "edited the description";
  if (field === "archived") return now_is === "true" ? `archived the ${task.one}` : `brought the ${task.one} back`;
  if (field === "checklist") {
    if (was === null) return `added "${now_is}" to the checklist`;
    if (now_is === null) return `removed "${was}" from the checklist`;
    return `${now_is === "done" ? "ticked" : "unticked"} "${was}"`;
  }
  if (field === "blocked_by") {
    // Empty when this person doesn't see the other one.
    const other = (code: string | null) => code || `another ${task.one}`;
    return now_is === null ? `no longer waits for ${other(was)}` : `made it wait for ${other(now_is)}`;
  }
  if (field === "feedback") return `gave it ${now_is} of 5`;
  if (field === "own_field") {
    // Both hold the name of the field and its value: "Port: Mumbai".
    const [name, before] = [was!.slice(0, was!.indexOf(": ")), was!.slice(was!.indexOf(": ") + 2)];
    return `changed ${name} ${before} → ${now_is!.slice(name.length + 2)}`;
  }
  const read: Record<string, [string, (value: string) => string]> = {
    status: ["status", (value) => statuses[value as Status]?.[0] ?? value],
    priority: ["priority", (value) => priorities[value as Priority] ?? value],
    start_on: ["start date", (value) => nearDay(value, today)],
    due_on: ["due date", (value) => nearDay(value, today)],
    estimate_min: ["estimate", (value) => duration(Number(value))],
    recurring: ["repeats", repeatFromHistory],
    idle_pause: ["timer when device is idle", (value) => idleChoices[value as IdleChoice] ?? value],
    is_billable: ["billable", (value) => (value === "true" ? "Yes" : "No")],
  };
  const [name, inWords] = read[field] ?? [field, (value: string) => value];
  const [before, after] = [was, now_is].map((value) => (value === null ? "—" : inWords(value)));
  return `changed ${name} ${before} → ${after}`;
}
