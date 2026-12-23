import { hoursToMinutes, minutesToHours, type Named, type TaskName } from "./work";

/** What the pages for repeated work and a company's own set-up show, as the database answers it. */
export type TemplateTask = {
  title: string;
  type_id: string;
  estimate_min: number | null;
  /** Days after the first one. */
  starts_after: number | null;
  due_after: number | null;
  /** The job title of whoever gets it. */
  job: string | null;
};
export type TemplateBoard = { name: string; tasks: TemplateTask[] };
export type Template = {
  id: string;
  code: string;
  name: string;
  /** Who made it. Nobody made the ones every company starts with. */
  from: string | null;
  boards: number;
  tasks: number;
  jobs: string[];
  /** Both are given to people who may change it. */
  content?: TemplateBoard[];
  changed_at?: string;
};
export type TemplatesPage = { may_edit: boolean; may_remove: boolean; may_use: boolean; templates: Template[] };

/** The boards of a template as the boxes of its editor hold them. */
export type TypedTask = {
  title: string;
  type_id: string;
  hours: string;
  starts_after: string;
  due_after: string;
  job: string;
};
export type TypedTemplateBoard<Task = TypedTask> = { name: string; tasks: Task[] };

export const taskToType = (task: TemplateTask): TypedTask => ({
  title: task.title,
  type_id: task.type_id,
  hours: minutesToHours(task.estimate_min),
  starts_after: String(task.starts_after ?? ""),
  due_after: String(task.due_after ?? ""),
  job: task.job ?? "",
});

const wrongLine = (task: TypedTask, place: number, subtask: string | undefined) => {
  const days = [task.starts_after, task.due_after].map((typed) => typed.trim());
  if (!task.title.trim()) return "enter a title.";
  if (hoursToMinutes(task.hours.trim()) === undefined) return "enter hours, such as 2 or 1.5.";
  if (days.some((typed) => !/^\d{0,4}$/.test(typed) || Number(typed) > 3650)) return "enter whole days from 0 to 3650.";
  if (days[0] && days[1] && Number(days[1]) < Number(days[0])) return "it is due before it starts.";
  if (place === 0 && task.type_id === subtask) return "a subtask needs something above it to belong to.";
  return undefined;
};

/** The boards as the database takes them, or what to fix first. */
export function boardsTyped(
  boards: TypedTemplateBoard[],
  /** The ID of the type for parts of a task. */
  subtask: string | undefined,
): { boards: TemplateBoard[]; problem?: undefined } | { boards?: undefined; problem: string } {
  const sent: TemplateBoard[] = [];
  for (const { name, tasks } of boards) {
    if (!name.trim()) return { problem: "Give each board a name of up to 60 letters." };
    for (const [place, task] of tasks.entries()) {
      const wrong = wrongLine(task, place, subtask);
      if (wrong) return { problem: `${name.trim()}, line ${place + 1}: ${wrong}` };
    }
    const days = (typed: string) => (typed.trim() ? Number(typed) : null);
    sent.push({
      name: name.trim(),
      tasks: tasks.map((task) => ({
        title: task.title.trim(),
        type_id: task.type_id,
        estimate_min: hoursToMinutes(task.hours.trim()) ?? null,
        starts_after: days(task.starts_after),
        due_after: days(task.due_after),
        job: task.job.trim() || null,
      })),
    });
  }
  return { boards: sent };
}

export const repeats = ["daily", "weekly", "monthly", "yearly", "after_done"] as const;
export type Repeats = (typeof repeats)[number];
export type Repeat = { repeats: Repeats; on_day: number | null; every_days: number | null };
export type Recurring = Repeat & { id: string; next_on: string | null; ends_on: string | null; may_edit: boolean };
export type RecurringPage = {
  today: string;
  may_add: boolean;
  found: number;
  recurring: (Recurring & { code: string; title: string })[];
  can_repeat: TaskName[];
};

export function repeatWords({ repeats, on_day, every_days }: Repeat) {
  switch (repeats) {
    case "daily":
      return "Daily";
    case "weekly":
      return "Weekly";
    case "monthly":
      return `Monthly, on day ${on_day}`;
    case "yearly":
      return "Yearly";
    case "after_done":
      return `Every ${every_days === 1 ? "day" : `${every_days} days`} after completion`;
  }
}

/** The same for a line of a task's history, which has "monthly 1". */
export function repeatFromHistory(value: string) {
  const [kind, number] = value.split(" ");
  const known = repeats.find((one) => one === kind);
  return known ? repeatWords({ repeats: known, on_day: Number(number), every_days: Number(number) }) : value;
}

export const fieldKinds = { text: "Text", number: "Number", date: "Date", choice: "Dropdown" } as const;
export type FieldKind = keyof typeof fieldKinds;
export type CustomField = Named & {
  kind: FieldKind;
  choices: string[];
  is_everywhere: boolean;
  projects: string[];
  /** Projects it is used on that this person doesn't see. */
  other_projects: number;
  /** How many tasks have it filled in. */
  tasks: number;
};
export type FieldsPage = {
  may_edit: boolean;
  company: string;
  fields: CustomField[];
  types: (Named & { is_fixed: boolean })[];
  skills: Named[];
};

export type ArchivePage = {
  today: string;
  found: number;
  items: {
    kind: "project" | "task";
    id: string;
    code: string;
    name: string;
    archived_on: string;
    may_restore: boolean;
  }[];
};
export type OrgPerson = { id: string; name: string; title: string | null; manager: string | null };
export type OrgNode = OrgPerson & { reports: OrgNode[] };

/** The people under the one they report to. Whoever reports to nobody in the list stands at the top, and so does one of
 * the people who report to each other. */
export function orgTree(people: OrgPerson[]): OrgNode[] {
  const nodes = new Map(people.map((person) => [person.id, { ...person, reports: [] as OrgNode[] }]));
  const top: OrgNode[] = [];
  const above = (node: OrgNode) => nodes.get(node.manager ?? "");
  for (const node of nodes.values()) (above(node)?.reports ?? top).push(node);

  const reached = new Set<OrgNode>();
  const reach = (node: OrgNode) => {
    reached.add(node);
    node.reports.forEach(reach);
  };
  top.forEach(reach);
  for (const node of nodes.values()) {
    if (reached.has(node)) continue;
    // Going up from here ends in a circle. It opens at the first one that comes twice.
    const passed = new Set<OrgNode>();
    let one = node;
    while (!passed.has(one)) {
      passed.add(one);
      one = above(one)!;
    }
    const manager = above(one)!;
    manager.reports = manager.reports.filter((other) => other !== one);
    top.push(one);
    reach(one);
  }
  return top;
}
