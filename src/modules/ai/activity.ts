import type { Words } from "@/modules/words/words";

/** What each tool is called on the pages and in the assistant's own list. */
export const toolNames = ({ project, task }: Words) => ({
  about_me: "About me",
  my_work: "My work",
  list_projects: project.Many,
  read_project: `Read a ${project.one}`,
  list_tasks: task.Many,
  read_task: `Read a ${task.one}`,
  list_timesheets: "Timesheets",
  working_now: "Working now",
  people_on_day: "People on a day",
  person_on_day: "One person's day",
  list_alerts: "Alerts",
  run_report: "Run a report",
  add_task: `Add a ${task.one}`,
  change_task: `Change a ${task.one}`,
  add_comment: "Add a comment",
  start_timer: "Start the timer",
  stop_timer: "Stop the timer",
});
export type ToolName = keyof ReturnType<typeof toolNames>;

export type Kind = "viewed" | "changed" | "connection";
export const kinds = [
  ["all", "All"],
  ["viewed", "Viewed"],
  ["changed", "Changed"],
  ["connection", "Connections"],
] as const satisfies readonly (readonly [Kind | "all", string])[];
export type Show = (typeof kinds)[number][0];

/** One thing that an assistant did or was refused. */
export type Entry = {
  id: string;
  at: string;
  person: string;
  app: string;
  tool: string;
  kind: Kind;
  about: string | null;
  result: "done" | "refused" | "failed";
};

export const whatOf = ({ tool }: Pick<Entry, "tool">, words: Words) =>
  ({ connected: "Connected", disconnected: "Disconnected", ...toolNames(words) })[tool] ?? tool;
export const results = { done: "Done", refused: "Refused", failed: "Didn't work" };

export type Filter = { show: Show; connection?: string; from?: string; to?: string };

/** An assistant that is connected now. */
export type Connection = { id: string; app: string; connected_at: string; used_at: string | null; actions: number };
export type OthersConnection = Connection & { person: string; role: string };

export const aiSaid = (on: boolean) => `AI connector ${on ? "allowed" : "off"} for this role`;
