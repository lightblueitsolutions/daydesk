import { insightsPage } from "@/modules/insights/insights";
import { locationPage, networkPage, peripheralsPage, signInsPage } from "@/modules/device-logs/logs";
import { boardPage, placesPage, summaryPage } from "@/modules/overview/overview";
import { printsPage } from "@/modules/printing/prints";
import { reportsPage, schedulesPage, scorecardPage } from "@/modules/reports/reports";
import { settingsFor, settingsHome } from "@/modules/settings/pages";
import { supportPage } from "@/modules/support/request";
import { targetsPage } from "@/modules/targets/targets";
import { mayOpenUninstall, uninstallPage } from "@/modules/uninstall/uninstall";
import type { Words } from "@/modules/words/words";
import type { WorkMenu } from "@/modules/work/work";
import type { IconName } from "@/ui/icon";
import type { FrameProps, Menu, MenuArea, MenuGroup, MenuLink } from "./types";

type Count = MenuLink["count"];

/** What decides which pages a person's menu holds. A number that isn't given belongs to a page that isn't theirs. */
export type MenuFacts = Pick<FrameProps, "modules"> & {
  /** What the person's role may do. */
  rights: string[];
  /** They have a page about their own day. */
  myDay?: boolean;
  /** Their role lets them connect an AI assistant. */
  mayHaveAi?: boolean;
  /** How many alerts are new: those that they see, and those about themselves. */
  alerts?: { new: Count; mine: Count };
  /** Given to people who may open the devices. */
  devicesToSettle?: Count;
  /** Given to people who may schedule reports. */
  schedules?: Count;
  /** Given to people who may set the company up. */
  stepsLeft?: Count;
  /** Given to people with a Work login. */
  work?: Pick<WorkMenu, "my_open_tasks" | "projects" | "sheets" | "flags" | "untagged" | "reports"> | null;
};

/** The pages of the left menu that this person may open, in the groups that the owner chose (docs/03-screens.md 3.2). */
export function appMenu(area: MenuArea, facts: MenuFacts, words: Words): Menu {
  const me = ownLinks(facts);
  const groups = {
    mon: () => monitoring(facts, words),
    work: () => working(facts, words),
    settings: () => settings(facts),
    me: () => [{ label: "Me", links: me }],
  }[area]();
  return { area, groups: groups.filter(({ links }) => links.length), me };
}

const settings = ({ rights, stepsLeft }: MenuFacts): MenuGroup[] => [
  { links: [{ href: settingsHome, label: "All settings", icon: "grid" }] },
  ...settingsFor(rights).map(({ label, pages }) => ({
    label,
    links: pages.map(({ href, label, icon }) => ({
      ...{ href, label, icon },
      ...(href === "/set-checklist" && { count: stepsLeft }),
    })),
  })),
];

const ownLinks = ({ myDay, mayHaveAi, alerts }: MenuFacts): MenuLink[] => [
  ...(myDay
    ? [
        { href: "/me-day", label: "My Day", icon: "clock" as const },
        { href: "/me-alerts", label: "My alerts and disputes", icon: "bell" as const, count: alerts?.mine },
      ]
    : []),
  { href: "/me-profile", label: "My profile", icon: "user" },
  ...(mayHaveAi ? [{ href: "/me-ai", label: "AI Assistant", icon: "link" as const }] : []),
  { href: supportPage, label: "Support", icon: "message" },
];

/** The pages about both modules, which stand in each. */
const reports = ({ rights, modules, schedules }: MenuFacts): MenuGroup => ({
  label: "Reports",
  links: rights.includes("reports.view")
    ? [
        { href: reportsPage, label: "Standard reports", icon: "document" },
        ...(schedules === undefined
          ? []
          : [{ href: schedulesPage, label: "Scheduled emails", icon: "mail" as const, count: schedules, total: true }]),
        ...(modules.some(({ key }) => key === "mon")
          ? [{ href: scorecardPage, label: "Weekly scorecard", icon: "chart" as const }]
          : []),
      ]
    : [],
});

function monitoring(facts: MenuFacts, { location }: Words): MenuGroup[] {
  const { rights } = facts;
  /** The page itself says which right is missing. */
  const lockedWithout = (right: string, icon: IconName) => (rights.includes(right) ? icon : "lock");
  return [
    {
      label: "Overview",
      links: [
        { href: summaryPage, label: "Yesterday's summary", icon: "home" },
        { href: boardPage, label: "Working now", icon: "clock" },
        { href: "/mon-live", label: "Live view", icon: lockedWithout("live.start", "grid") },
        ...(rights.includes("alerts.view")
          ? [{ href: "/mon-alerts", label: "Alerts", icon: "bell" as const, count: facts.alerts?.new }]
          : []),
      ],
    },
    {
      label: "People",
      links: [
        { href: "/mon-people", label: "People", icon: "users" },
        { href: insightsPage, label: "Anomalies and risk", icon: "sparkle" },
        { href: targetsPage, label: "Targets", icon: "chart" },
        { href: "/mon-input", label: "Typing and mouse", icon: "sliders" },
      ],
    },
    {
      label: "Screens",
      links: [
        { href: "/mon-shots", label: "Screenshots", icon: lockedWithout("screenshots.view", "capture") },
        { href: "/mon-recordings", label: "Recordings", icon: lockedWithout("recordings.view", "record") },
        { href: "/mon-ocr", label: "Screen text", icon: lockedWithout("screen_text.view", "search") },
      ],
    },
    {
      label: "Devices",
      links:
        facts.devicesToSettle === undefined
          ? []
          : [
              { href: "/mon-all-devices", label: "All Devices", icon: "screen", count: facts.devicesToSettle },
              { href: placesPage, label: `By ${location.one}`, icon: "building" },
              ...(mayOpenUninstall(rights)
                ? [{ href: uninstallPage, label: "Uninstall requests", icon: "shield" as const }]
                : []),
            ],
    },
    {
      label: "Logs",
      links: [
        { href: printsPage, label: "Print jobs", icon: "document" },
        { href: peripheralsPage, label: "Scans, USB, clipboard", icon: "chip" },
        { href: networkPage, label: "Network", icon: "globe" },
        { href: locationPage, label: "Location snapshots", icon: "pin" }, // words-ok: menu label
        { href: signInsPage, label: "Failed sign-ins", icon: "key" },
      ],
    },
    reports(facts),
  ];
}

function working(facts: MenuFacts, { project, task }: Words): MenuGroup[] {
  const { rights, work } = facts;
  return [
    {
      label: "Overview",
      links: [
        { href: "/work-home", label: "Dashboard", icon: "home" },
        { href: "/work-my", label: "My Work", icon: "checkbox", count: work?.my_open_tasks },
        { href: "/work-org", label: "Org chart and archive", icon: "users" },
      ],
    },
    {
      label: project.Many,
      links: [
        { href: "/work-projects", label: project.Many, icon: "folder", count: work?.projects, total: true },
        { href: "/work-tasks", label: `All ${task.many}`, icon: "list" },
        { href: "/work-recurring", label: "Recurring and checklists", icon: "refresh" },
      ],
    },
    {
      label: "Time",
      links: [
        { href: "/work-timesheets", label: "Timesheets", icon: "calendar-grid", count: work?.sheets ?? undefined },
        ...(work?.reports ? [{ href: "/work-eod", label: "Daily report", icon: "document" as const }] : []),
        ...(work?.untagged ? [{ href: "/work-untagged", label: "Untagged time", icon: "tag" as const }] : []),
        ...(work?.flags != null
          ? [{ href: "/work-check", label: `${task.One} vs activity`, icon: "compare" as const, count: work.flags }]
          : []),
        { href: "/work-estimates", label: "Estimated vs actual", icon: "chart" },
      ],
    },
    {
      label: "Clients",
      links: [
        ...(rights.includes("clients.view")
          ? [{ href: "/work-clients", label: "Clients", icon: "building" as const }]
          : []),
        ...(rights.includes("budgets.view")
          ? [{ href: "/work-budgets", label: "Budgets", icon: "capacity" as const }]
          : []),
      ],
    },
    reports(facts),
  ];
}
