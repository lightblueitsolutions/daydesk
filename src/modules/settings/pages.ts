import { importPage } from "@/modules/import/kinds";
import type { Modules } from "@/modules/me/modules";
import type { Words } from "@/modules/words/words";
import type { IconName } from "@/ui/icon";

type SettingsPage = {
  href: string;
  /** The same for every customer, like the menu. */
  label: string;
  icon: IconName;
  about: (words: Words, has: Modules) => string;
  /** The right that opens the page. */
  right: string;
  /** Another one that it takes. */
  also?: string;
};
type SettingsGroup = { label: string; icon: IconName; about: string; pages: SettingsPage[] };

/** The Settings pages that exist, in the groups of the left menu (docs/03-screens.md section 13). */
export const settingsGroups: SettingsGroup[] = [
  {
    label: "Company",
    icon: "building",
    about: "Your organisation, plan, places and wording",
    pages: [
      {
        href: "/set-org",
        label: "Organisation Profile",
        icon: "building",
        about: () => "Name, Organisation ID, GSTIN, sites and handover",
        right: "company.view",
      },
      {
        href: "/set-subscription",
        label: "Subscription",
        icon: "receipt",
        about: () => "Plan, seats used, request more seats",
        right: "subscription.view",
      },
      {
        href: "/set-locations",
        label: "Location Master", // words-ok: menu label
        icon: "building",
        about: ({ location, area }) => `${location.Many} and the ${area.many} inside them`,
        right: "masters.view",
      },
      {
        href: "/set-terms",
        label: "Terminology Master",
        icon: "tag",
        // words-ok: DayDesk's own words
        about: (_, { work }) => `Rename Location, Area${work ? ", Team, Project and Task" : " and Team"} on screens`,
        right: "masters.manage",
      },
      {
        href: "/set-company",
        label: "Company Defaults",
        icon: "settings",
        about: ({ task }, has) =>
          has.monitoring && has.work
            ? `Idle, rounding, manager reach, ${task.one} timers and check, capture switches`
            : has.monitoring
              ? "Idle, rounding, manager reach, capture switches"
              : `Manager reach, ${task.one} timers`,
        right: "company.view",
      },
    ],
  },
  {
    label: "People",
    icon: "users",
    about: "Who works here, what they may do and how they sign in",
    pages: [
      {
        href: "/set-users",
        label: "User Master",
        icon: "user",
        about: () => "People, contact details, reporting manager, viewing scope",
        right: "masters.view",
      },
      {
        href: "/set-teams",
        label: "Teams", // words-ok: menu label
        icon: "users",
        about: ({ team }, has) =>
          `Managers' ${team.many}${has.monitoring ? ` and the shift each ${team.one} follows` : ""}`,
        right: "masters.view",
      },
      {
        href: "/set-roles",
        label: "Role Master",
        icon: "shield",
        about: (_, has) => `Add and change roles: rights, ${has.monitoring ? "mode, " : ""}two-factor`,
        right: "roles.view",
      },
      {
        href: "/set-security",
        label: "Security and Sign-in",
        icon: "key",
        about: () => "Two-factor per role, wrong-password emails",
        right: "company.view",
      },
      {
        href: "/set-support",
        label: "Support Access",
        icon: "shield",
        about: () => "Let DayDesk support open media for 24 hours",
        right: "subscription.manage",
        also: "monitoring.view",
      },
    ],
  },
  {
    label: "Monitoring",
    icon: "screen",
    about: "What is captured, what raises an alert, working hours",
    pages: [
      {
        href: "/mon-capture",
        label: "Capture Settings",
        icon: "capture",
        about: () => "How often screenshots are taken, at 4 levels",
        right: "capture.view",
      },
      {
        href: "/mon-rules",
        label: "Rules",
        icon: "bolt",
        about: () => "Watch for something on a device, then capture, warn or notify",
        right: "rules.view",
      },
      {
        href: "/mon-alertrules",
        label: "Alert Rules",
        icon: "bell",
        about: () => "What raises an alert and who gets it",
        right: "rules.view",
      },
      {
        href: "/mon-shifts",
        label: "Shifts and Breaks",
        icon: "clock",
        about: () => "Working hours, grace time and break limits",
        right: "rules.view",
      },
      {
        href: "/mon-profiles",
        label: "Productivity Profiles",
        icon: "sliders",
        about: ({ team }) => `Which apps and sites count as productive, per company or ${team.one}`,
        right: "profiles.view",
      },
    ],
  },
  {
    label: "Work",
    icon: "board",
    about: "Fields, skills and billing rates",
    pages: [
      {
        href: "/work-fields",
        label: "Fields, Task Types and Skills", // words-ok: menu label
        icon: "sliders",
        about: ({ task }) => `Custom fields, neutral ${task.one} types, skills`,
        right: "masters.view",
        also: "work.view",
      },
      {
        href: "/work-rates",
        label: "Rates and Currencies",
        icon: "receipt",
        about: ({ project }) => `Billing rates per person, role or ${project.one}`,
        right: "clients.view",
      },
    ],
  },
  {
    label: "Messages",
    icon: "mail",
    about: "Wording, who is told what, and AI connections",
    pages: [
      {
        href: "/set-templates",
        label: "Template Master",
        icon: "mail",
        about: ({ task, project }, has) =>
          `Push, email and SMS wording${has.work ? `; ${task.one} and ${project.one} templates` : ""}`,
        right: "masters.manage",
      },
      {
        href: "/set-notifications",
        label: "Notifications",
        icon: "bell",
        about: () => "Which alerts go out instantly or in the daily summary",
        right: "company.manage",
      },
      {
        href: "/set-mcp",
        label: "AI Connector (MCP)",
        icon: "link",
        about: () => "Let people connect their own AI assistant",
        right: "roles.view",
      },
    ],
  },
  {
    label: "Data",
    icon: "layers",
    about: "Set-up, import, how long data is kept, who changed what",
    pages: [
      {
        href: "/set-checklist",
        label: "Set-up checklist",
        icon: "checkbox",
        about: () => "What is left to set up",
        right: "masters.manage",
      },
      {
        href: importPage,
        label: "Import from spreadsheet",
        icon: "upload",
        about: ({ task }, has) =>
          has.monitoring && has.work
            ? `Users, devices, ${task.many} and app lists`
            : has.monitoring
              ? "Users, devices and app lists"
              : `Users and ${task.many}`,
        right: "masters.manage",
      },
      {
        href: "/set-retention",
        label: "Data Retention",
        icon: "history",
        about: () => "How long each kind of data is kept",
        right: "retention.view",
      },
      {
        href: "/set-audit",
        label: "Audit Trail",
        icon: "document",
        about: () => "Who changed, viewed or exported what, and when",
        right: "audit.view",
      },
    ],
  },
];

export const settingsHome = "/set-home";

/** The groups with the pages this person may open. An Employee has none. */
export const settingsFor = (rights: string[]) =>
  settingsGroups
    .map((group) => ({
      ...group,
      pages: group.pages.filter(({ right, also }) => rights.includes(right) && (!also || rights.includes(also))),
    }))
    .filter((group) => group.pages.length);
