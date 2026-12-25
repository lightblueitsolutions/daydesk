import type { Connection, Entry, OthersConnection } from "@/modules/ai/activity";
import type { Allowed } from "@/modules/ai/abilities";
import type { ActivityPage, Figures, RoleAi } from "@/modules/ai/data";
import { reportNames } from "@/modules/reports/reports";

/** Made-up assistants, at the prototype's moment. */
export const demoLink = "https://www.daydesk.in/connect-ai";
const at = (time: string) => `2026-12-22T${time}:00+05:30`;

export const demoAiRoles: RoleAi[] = [
  { id: "r1", name: "Super Admin", base: "super_admin", allowed: true },
  { id: "r2", name: "Admin", base: "admin", allowed: true },
  { id: "r3", name: "Manager", base: "manager", allowed: true },
  { id: "r4", name: "Employee", base: "employee", allowed: false },
  { id: "r5", name: "View Only", base: "view_only", allowed: false },
];
export const demoAssistants: Connection[] = [
  { id: "c1", app: "Claude", connected_at: at("09:12"), used_at: at("11:31"), actions: 34 },
  { id: "c2", app: "Desk Helper", connected_at: "2026-12-14T16:40:00+05:30", used_at: null, actions: 0 },
];
export const demoAiLinks: OthersConnection[] = [
  { ...demoAssistants[0]!, person: "Arjun Menon", role: "Super Admin" },
  { ...demoAssistants[1]!, id: "c3", person: "Rahul Varma", role: "Manager" },
  { ...demoAssistants[0]!, id: "c4", person: "Meera Pillai", role: "Admin", actions: 1 },
];

const entry = (id: number, changes: Partial<Entry>): Entry => ({
  id: String(id),
  at: at("11:31"),
  person: "Arjun Menon",
  app: "Claude",
  tool: "list_tasks",
  kind: "viewed",
  about: null,
  result: "done",
  ...changes,
});
export const demoAiActivity: ActivityPage = {
  more: true,
  rows: [
    entry(1, { tool: "run_report", about: "worked, 2026-12-15, 2026-12-21" }),
    entry(2, { at: at("11:30"), tool: "change_task", kind: "changed", about: "P001-TSK-006" }),
    entry(3, {
      at: at("11:28"),
      person: "Rahul Varma",
      app: "Desk Helper",
      tool: "read_project",
      about: "P009",
      result: "refused",
    }),
    entry(4, { at: at("11:02"), tool: "people_on_day", about: "2026-12-21", result: "failed" }),
    entry(5, { at: at("09:12"), tool: "connected", kind: "connection" }),
  ],
};
export const noAiActivity: ActivityPage = { more: false, rows: [] };

const longApp = "TheVeryLongNameOfAnAssistantThatSomebodyBuiltAtHomeAndNamedThemselves";
const longPerson = "Thiruvananthapuram Venkatanarasimharajuvaripeta Balasubramaniam";
export const oddAiLinks: OthersConnection[] = [
  { ...demoAssistants[0]!, app: longApp, person: longPerson, role: "Night Shift Quality and Dispatch Supervisor" },
];
export const oddAiActivity: ActivityPage = {
  more: false,
  rows: [entry(1, { app: longApp, person: longPerson, about: `find ${"averylongwordwithoutabreak".repeat(6)}` })],
};
export const oddAsks = {
  app: longApp,
  person: longPerson,
  role: "Night Shift Supervisor",
  company: "Demo Exports Private Limited",
};

/** Made-up use of 30 days up to 22 December, less on Sundays. */
const dayBefore = (days: number) => new Date(Date.UTC(2026, 11, 22 - days)).toISOString().slice(0, 10);
const days = Array.from({ length: 30 }, (_, place) => {
  const busy = new Date(dayBefore(29 - place)).getUTCDay() ? 1 : 0;
  return {
    day: dayBefore(29 - place),
    viewed: busy * (3 + ((place * 7) % 11)),
    changed: busy * (place % 4),
    stopped: place % 9 === 5 ? 1 : 0,
  };
});
const sum = (kind: "viewed" | "changed" | "stopped") => days.reduce((all, one) => all + one[kind], 0);
export const demoFigures: Figures = {
  viewed: sum("viewed"),
  changed: sum("changed"),
  stopped: sum("stopped"),
  people: 1,
  last_used_at: at("11:31"),
  days,
  tools: [
    { tool: "list_tasks", times: 61 },
    { tool: "people_on_day", times: 48 },
    { tool: "run_report", times: 39 },
    { tool: "change_task", times: 24 },
    { tool: "working_now", times: 21 },
    { tool: "add_task", times: 15 },
    { tool: "list_alerts", times: 9 },
  ],
  may_change: true,
  sees_others: true,
};
export const noFigures: Figures = {
  ...demoFigures,
  ...{ viewed: 0, changed: 0, stopped: 0, people: 0, last_used_at: null, tools: [] },
  days: days.map(({ day }) => ({ day, viewed: 0, changed: 0, stopped: 0 })),
};
export const demoAllowed: Allowed = {
  has: { monitoring: true, work: true },
  rights: ["monitoring.view", "alerts.view", "reports.view"],
  works: true,
  others: true,
  changes: true,
  reports: [...reportNames],
};
/** An Employee with a Work login only. */
export const littleAllowed: Allowed = { ...demoAllowed, rights: [], others: false, reports: [] };
