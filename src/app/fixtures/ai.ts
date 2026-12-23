import type { Connection, Entry, OthersConnection } from "@/modules/ai/activity";
import type { ActivityPage, RoleAi } from "@/modules/ai/data";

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
