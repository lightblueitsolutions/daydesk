import type { Words } from "@/modules/words/words";
import type { IconName } from "@/ui/icon";

type SettingsPage = {
  href: string;
  /** The same for every customer, like the menu. */
  label: string;
  icon: IconName;
  about: (words: Words) => string;
  /** The right that opens the page. */
  right: string;
};
type SettingsGroup = { label: string; icon: IconName; about: string; pages: SettingsPage[] };

/** The Settings pages that exist, in the order of the prototype. */
const groups: SettingsGroup[] = [
  {
    label: "Master Settings",
    icon: "layers",
    about: "Your organisation, subscription, the five Masters and team lists.", // words-ok: names this group of pages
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
        href: "/set-users",
        label: "User Master",
        icon: "user",
        about: () => "People, contact details, reporting manager, viewing scope",
        right: "masters.view",
      },
      {
        href: "/set-roles",
        label: "Role Master",
        icon: "shield",
        about: () => "Add and change roles: rights, mode, two-factor",
        right: "roles.view",
      },
      {
        href: "/set-templates",
        label: "Template Master",
        icon: "mail",
        about: ({ task, project }) => `Push, email and SMS wording; ${task.one} and ${project.one} templates`,
        right: "masters.manage",
      },
      {
        href: "/set-terms",
        label: "Terminology Master",
        icon: "tag",
        about: () => "Rename Location, Area, Team, Project and Task on screens", // words-ok: DayDesk's own words
        right: "masters.manage",
      },
      {
        href: "/set-teams",
        label: "Teams", // words-ok: menu label
        icon: "users",
        about: ({ team }) => `Managers' ${team.many} and the shift each ${team.one} follows`,
        right: "masters.view",
      },
    ],
  },
  {
    label: "Master Settings · Monitoring",
    icon: "screen",
    about: "Lists used by monitoring.",
    pages: [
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
    label: "Master Settings · Work",
    icon: "board",
    about: "Lists used by the Work module.",
    pages: [
      {
        href: "/work-fields",
        label: "Fields, Task Types and Skills", // words-ok: menu label
        icon: "sliders",
        about: ({ task }) => `Custom fields, neutral ${task.one} types, skills`,
        right: "masters.view",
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
    label: "Rule Settings · General",
    icon: "settings",
    about: "Company-wide switches, limits and connections.",
    pages: [
      {
        href: "/set-company",
        label: "Company Defaults",
        icon: "settings",
        about: ({ task }) => `Idle, rounding, manager reach, ${task.one} timers and check, capture switches`,
        right: "company.view",
      },
      {
        href: "/set-security",
        label: "Security and Sign-in",
        icon: "key",
        about: () => "Two-factor per role, wrong-password emails",
        right: "company.view",
      },
      {
        href: "/set-retention",
        label: "Data Retention",
        icon: "history",
        about: () => "How long each kind of data is kept",
        right: "retention.view",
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
      {
        href: "/set-support",
        label: "Support Access",
        icon: "shield",
        about: () => "Let DayDesk support open media for 24 hours",
        right: "subscription.manage",
      },
    ],
  },
  {
    label: "Rule Settings · Monitoring",
    icon: "bolt",
    about: "What is captured and what happens when something occurs on a PC.",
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
        about: () => "Watch for something on a PC, then capture, warn or notify",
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
    ],
  },
  {
    label: "Audit Trail",
    icon: "document",
    about: "Every setting change, view and export, kept 5 years.",
    pages: [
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
  groups
    .map((group) => ({ ...group, pages: group.pages.filter((page) => rights.includes(page.right)) }))
    .filter((group) => group.pages.length);
