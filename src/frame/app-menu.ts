import { insightsPage } from "@/modules/insights/insights";
import { locationPage, networkPage, peripheralsPage, signInsPage } from "@/modules/device-logs/logs";
import type { Modules } from "@/modules/me/modules";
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
import type { FrameProps, Menu, MenuGroup, MenuLink } from "./types";

type Count = MenuLink["count"];

/** What decides which pages a person's menu holds. A number that isn't given belongs to a page that isn't theirs. */
export type MenuFacts = Pick<FrameProps, "modules" | "module"> & {
  /** What the company has bought. */
  has: Modules;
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

/** Which groups the bar shows. Someone with neither module only has their own pages. */
export type MenuArea = "mon" | "work" | "settings" | undefined;

/** The pages of the left menu that this person may open, in the groups that the owner chose (docs/03-screens.md 3.1). */
export function appMenu(area: MenuArea, facts: MenuFacts, words: Words): Menu {
  const { modules, module, rights, has } = facts;
  const filled = (groups: MenuGroup[]) => groups.filter(({ links }) => links.length);
  const me = { key: "me", label: "Me", icon: "user" as const, links: ownLinks(facts) };
  if (area === "settings")
    return {
      title: "Settings",
      groups: settingsFor(rights).map(({ pages, ...group }) => ({
        ...group,
        key: group.label,
        links: pages.map(({ href, label, icon, about }) => ({
          ...{ href, label, icon, about: about(words, has) },
          ...(href === "/set-checklist" && { count: facts.stepsLeft }),
        })),
      })),
      me,
      meFirst: false,
      settings: {
        back: modules.find(({ key }) => key === module) ?? modules[0],
        all: { href: settingsHome, label: "All settings", about: "Everything on one page", icon: "grid" },
      },
    };
  return {
    title: area === "mon" ? "Monitoring" : area === "work" ? "Work" : "Me",
    groups: filled(area === "mon" ? monitoring(facts, words) : area === "work" ? working(facts, words) : []),
    me,
    meFirst: !modules.some(({ key }) => key === "mon"),
  };
}

const ownLinks = ({ myDay, mayHaveAi, alerts }: MenuFacts): MenuLink[] => [
  ...(myDay
    ? [
        { href: "/me-day", label: "My Day", about: "Your own hours and activity", icon: "clock" as const },
        {
          href: "/me-alerts",
          label: "My alerts and disputes",
          about: "Alerts about you, and your answers",
          icon: "bell" as const,
          count: alerts?.mine,
        },
      ]
    : []),
  { href: "/me-profile", label: "My profile", about: "Your details and password", icon: "user" },
  ...(mayHaveAi
    ? [{ href: "/me-ai", label: "AI Assistant", about: "Connect your own assistant", icon: "link" as const }]
    : []),
  { href: supportPage, label: "Support", about: "Ask DayDesk for help", icon: "message" },
];

/** The pages about both modules, which stand in each. */
const reports = ({ rights, modules, schedules }: MenuFacts): MenuGroup => ({
  key: "reports",
  label: "Reports",
  icon: "chart",
  links: rights.includes("reports.view")
    ? [
        { href: reportsPage, label: "Standard reports", about: "Ready-made reports", icon: "document" },
        ...(schedules === undefined
          ? []
          : [
              {
                href: schedulesPage,
                label: "Scheduled emails",
                about: "Reports sent by themselves",
                icon: "mail" as const,
                count: schedules,
                total: true,
              },
            ]),
        ...(modules.some(({ key }) => key === "mon")
          ? [
              {
                href: scorecardPage,
                label: "Weekly scorecard",
                about: "The week for each person",
                icon: "chart" as const,
              },
            ]
          : []),
      ]
    : [],
});

function monitoring(facts: MenuFacts, { location, area }: Words): MenuGroup[] {
  const { rights } = facts;
  /** The page itself says which right is missing. */
  const lockedWithout = (right: string, icon: IconName) => (rights.includes(right) ? icon : "lock");
  return [
    {
      key: "overview",
      label: "Overview",
      icon: "home",
      links: [
        { href: summaryPage, label: "Yesterday's summary", about: "How the last day went", icon: "home" },
        { href: boardPage, label: "Working now", about: "Who is working at this moment", icon: "clock" },
        {
          href: "/mon-live",
          label: "Live view",
          about: "Watch a screen as it happens",
          icon: lockedWithout("live.start", "grid"),
        },
        ...(rights.includes("alerts.view")
          ? [
              {
                href: "/mon-alerts",
                label: "Alerts",
                about: "What needs your decision",
                icon: "bell" as const,
                count: facts.alerts?.new,
              },
            ]
          : []),
      ],
    },
    {
      key: "people",
      label: "People",
      icon: "users",
      links: [
        { href: "/mon-people", label: "People", about: "Everyone you can see, one by one", icon: "users" },
        { href: insightsPage, label: "Anomalies and risk", about: "Unusual days and risk scores", icon: "sparkle" },
        { href: targetsPage, label: "Targets", about: "Goals and who meets them", icon: "chart" },
        {
          href: "/mon-input",
          label: "Typing and mouse",
          about: "How much was typed and clicked",
          icon: "sliders",
        },
      ],
    },
    {
      key: "screens",
      label: "Screens",
      icon: "capture",
      links: [
        {
          href: "/mon-shots",
          label: "Screenshots",
          about: "Pictures of screens through the day",
          icon: lockedWithout("screenshots.view", "capture"),
        },
        {
          href: "/mon-recordings",
          label: "Recordings",
          about: "Clips of screens",
          icon: lockedWithout("recordings.view", "record"),
        },
        {
          href: "/mon-ocr",
          label: "Screen text",
          about: "Search the words seen on screens",
          icon: lockedWithout("screen_text.view", "search"),
        },
      ],
    },
    {
      key: "devices",
      label: "Devices",
      icon: "screen",
      links:
        facts.devicesToSettle === undefined
          ? []
          : [
              {
                href: "/mon-all-devices",
                label: "All Devices",
                about: "Every device and its state",
                icon: "screen",
                count: facts.devicesToSettle,
              },
              {
                href: placesPage,
                label: `By ${location.one}`,
                about: `Devices by ${location.one} and ${area.one}`,
                icon: "building",
              },
              ...(mayOpenUninstall(rights)
                ? [
                    {
                      href: uninstallPage,
                      label: "Uninstall requests",
                      about: "Asked to remove DayDesk",
                      icon: "shield" as const,
                    },
                  ]
                : []),
            ],
    },
    {
      key: "logs",
      label: "Logs",
      icon: "list",
      links: [
        { href: printsPage, label: "Print jobs", about: "What was printed", icon: "document" },
        {
          href: peripheralsPage,
          label: "Scans, USB, clipboard",
          about: "Scanners, USB sticks, copy and paste",
          icon: "chip",
        },
        { href: networkPage, label: "Network", about: "Networks each device used", icon: "globe" },
        { href: locationPage, label: "Location snapshots", about: "Where a device was", icon: "pin" }, // words-ok: menu label
        { href: signInsPage, label: "Failed sign-ins", about: "Wrong Windows passwords", icon: "key" },
      ],
    },
    reports(facts),
  ];
}

function working(facts: MenuFacts, { project, task }: Words): MenuGroup[] {
  const { rights, work } = facts;
  return [
    {
      key: "overview",
      label: "Overview",
      icon: "home",
      links: [
        { href: "/work-home", label: "Dashboard", about: `All ${project.many} at a glance`, icon: "home" },
        {
          href: "/work-my",
          label: "My Work",
          about: `${task.Many} given to you`,
          icon: "checkbox",
          count: work?.my_open_tasks,
        },
        {
          href: "/work-org",
          label: "Org chart and archive",
          about: "Who reports to whom, and what is archived",
          icon: "users",
        },
      ],
    },
    {
      key: "projects",
      label: project.Many,
      icon: "folder",
      links: [
        {
          href: "/work-projects",
          label: project.Many,
          about: `Every ${project.one} and its state`,
          icon: "folder",
          count: work?.projects,
          total: true,
        },
        { href: "/work-tasks", label: `All ${task.many}`, about: `Every ${task.one} in one list`, icon: "list" },
        {
          href: "/work-recurring",
          label: "Recurring and checklists",
          about: `${task.Many} that come back`,
          icon: "refresh",
        },
      ],
    },
    {
      key: "time",
      label: "Time",
      icon: "clock",
      links: [
        {
          href: "/work-timesheets",
          label: "Timesheets",
          about: "Weeks to send or approve",
          icon: "calendar-grid",
          count: work?.sheets ?? undefined,
        },
        ...(work?.reports
          ? [
              {
                href: "/work-eod",
                label: "Daily report",
                about: "What each person did today",
                icon: "document" as const,
              },
            ]
          : []),
        ...(work?.untagged
          ? [
              {
                href: "/work-untagged",
                label: "Untagged time",
                about: `Work time with no ${task.one}`,
                icon: "tag" as const,
              },
            ]
          : []),
        ...(work?.flags != null
          ? [
              {
                href: "/work-check",
                label: `${task.One} vs activity`,
                about: `Does the activity match the ${task.one}`,
                icon: "compare" as const,
                count: work.flags,
              },
            ]
          : []),
        {
          href: "/work-estimates",
          label: "Estimated vs actual",
          about: "Planned hours and real hours",
          icon: "chart",
        },
      ],
    },
    {
      key: "clients",
      label: "Clients",
      icon: "receipt",
      links: [
        ...(rights.includes("clients.view")
          ? [{ href: "/work-clients", label: "Clients", about: "Who you work for", icon: "building" as const }]
          : []),
        ...(rights.includes("budgets.view")
          ? [{ href: "/work-budgets", label: "Budgets", about: "Money and hours left", icon: "capacity" as const }]
          : []),
      ],
    },
    reports(facts),
  ];
}
