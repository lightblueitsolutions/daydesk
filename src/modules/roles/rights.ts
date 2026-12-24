import type { Words } from "@/modules/words/words";

export type Base = "super_admin" | "admin" | "manager" | "employee" | "view_only";

/** One step up in a row. It counts only with the steps before it. */
type Step = {
  says: string;
  rights: string[];
  /** Kinds of role for which the table says it another way. */ as?: Partial<Record<Base, string>>;
};
type RightRow = { name: string | ((words: Words) => string); steps: Step[] };

const yes = (right: string): Step[] => [{ says: "Yes", rights: [right] }];
const steps = (...given: [says: string, ...rights: string[]][]): Step[] =>
  given.map(([says, ...rights]) => ({ says, rights }));

/** The ordinary rights, in the order of the prototype. V is view, E is edit. A test checks that no right is missing. */
export const rightRows: RightRow[] = [
  {
    name: "Monitoring home, activity, apps (view / export)",
    steps: steps(["V", "monitoring.view"], ["V X", "monitoring.export"]),
  },
  { name: "Alerts (view / act)", steps: steps(["V", "alerts.view"], ["V A", "alerts.decide"]) },
  {
    name: ({ task }) => `${task.One}-vs-activity check (view / edit)`,
    steps: steps(["V", "checks.view"], ["V E", "checks.decide"]),
  },
  { name: "Check on/off per person", steps: yes("checks.switch") },
  { name: "Device list (view / edit)", steps: steps(["V", "devices.view"], ["V E", "devices.manage"]) },
  { name: "Download the program", steps: yes("program.download") },
  {
    name: "Rules and profiles (view / edit)",
    steps: steps(["V", "rules.view", "profiles.view"], ["V E", "rules.manage", "profiles.manage"]),
  },
  { name: "Capture settings (view / edit)", steps: steps(["V", "capture.view"], ["V E", "capture.manage"]) },
  {
    name: ({ project, task }) => `Work: ${project.many} and ${task.many}`,
    steps: [
      { says: "View", rights: ["work.view"], as: { employee: "Own" } },
      { says: "All", rights: ["work.manage"], as: { manager: "Team" } }, // words-ok: how far the right reaches
    ],
  },
  { name: "Make and change templates", steps: yes("templates.manage") },
  { name: "Approve timesheets", steps: yes("timesheets.decide") },
  { name: "Clients and rates (view / edit)", steps: steps(["V", "clients.view"], ["V E", "clients.manage"]) },
  { name: "Budgets (view / edit)", steps: steps(["V", "budgets.view"], ["V E", "budgets.manage"]) },
  { name: "Masters (view / edit)", steps: steps(["V", "masters.view"], ["V E", "masters.manage"]) },
  { name: "Organisation and rules (view / edit)", steps: steps(["V", "company.view"], ["V E", "company.manage"]) },
  { name: "Role Master (view / edit)", steps: steps(["V", "roles.view"], ["V E", "roles.manage"]) },
  { name: "Subscription and seats", steps: steps(["V", "subscription.view"], ["V E", "subscription.manage"]) },
  { name: "Audit trail (view / export)", steps: steps(["V", "audit.view"], ["V X", "audit.export"]) },
  { name: "Reports (view / schedule)", steps: steps(["V", "reports.view"], ["V S", "reports.schedule"]) },
  { name: "Export all company data", steps: yes("company.export") },
  { name: "Change data retention", steps: yes("retention.manage") },
  { name: "Everyone's signed-in devices", steps: yes("sessions.manage") },
];

/** Switched off when a company starts, except for its Super Admin. */
export const sensitiveRows = [
  { name: "Screenshots, day replay, timeline", right: "screenshots.view" },
  { name: "Live view, on-demand screenshot, record button", right: "live.start" },
  { name: "Recordings", right: "recordings.view" },
  { name: "Screen text (OCR), printed-page images, scans, clipboard log", right: "screen_text.view" },
  { name: "Export screenshots, recordings and other media", right: "media.export" },
  { name: "Retention per data type", right: "retention.view" },
  { name: "Approve an uninstall (email code)", right: "uninstall.approve" },
];

/** How many steps of a row these rights reach. */
export function stepsHeld(row: RightRow, rights: string[]) {
  const missing = row.steps.findIndex((step) => !step.rights.every((right) => rights.includes(right)));
  return missing < 0 ? row.steps.length : missing;
}

export const says = (step: Step, base: Base) => step.as?.[base] ?? step.says;
