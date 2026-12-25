"use client";

import { usePathname } from "next/navigation";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { deviceNumber } from "@/modules/devices/number";
import type { Bell } from "@/modules/notices/bell";
import { boardPage, idOf, summaryPage, type PlacesMenu } from "@/modules/overview/overview";
import { settingsFor, settingsHome } from "@/modules/settings/pages";
import { appPages, forgetArrival, rememberSite } from "@/modules/sign-in/addresses";
import { useTerms } from "@/modules/words/context";
import type { Words } from "@/modules/words/words";
import { importPage } from "@/modules/import/kinds";
import { aboutReports, reportNamed, reportsPage, schedulesPage, scorecardPage } from "@/modules/reports/reports";
import { insightsPage } from "@/modules/insights/insights";
import { targetsPage } from "@/modules/targets/targets";
import { projectCode, projectStatuses, taskCode, type ProjectStatus, type WorkMenu } from "@/modules/work/work";
import { peripheralsPage, locationPage, networkPage, signInsPage } from "@/modules/device-logs/logs";
import { printsPage } from "@/modules/printing/prints";
import { mayOpenUninstall, uninstallPage } from "@/modules/uninstall/uninstall";
import { timerIn, type PrivateTimes } from "@/modules/private-time/private-time";
import { TimerContext, useTimerNow } from "@/modules/work/timer-now";
import { showToast } from "@/ui/toast";
import { Frame } from "./frame";
import { RecordNameContext } from "./record-name";
import type { FrameProps, Menu } from "./types";
import { useBell } from "./use-bell";
import { usePrivateTime } from "./use-private-time";

type Place = { trail: string[]; title: string; menu: "me" | "mon" | "work" | "settings" | "module"; link?: string };

const master = (title: string): Place => ({ trail: ["Settings", "Master Settings"], title, menu: "settings" });

const placesFor = ({ project, task }: Words): Record<(typeof appPages)[number], Place> => ({
  "/me-profile": { trail: [], title: "My profile", menu: "me" },
  "/me-ai": { trail: [], title: "AI Assistant", menu: "me" },
  "/me-day": { trail: [], title: "My Day", menu: "module" },
  // The same pages from both modules.
  "/me-alerts": { trail: [], title: "My alerts and disputes", menu: "module" },
  "/search": { trail: [], title: "Search", menu: "module" },
  "/rep-list": { trail: [], title: "Standard reports", menu: "module" },
  "/rep-schedules": { trail: [], title: "Scheduled emails", menu: "module" },
  "/rep-scorecard": { trail: [], title: "Weekly scorecard", menu: "module" },
  "/mon-home": { trail: [], title: "Yesterday's summary", menu: "mon" },
  "/mon-now": { trail: [], title: "Working now", menu: "mon" },
  "/mon-alerts": { trail: [], title: "Alerts", menu: "mon" },
  "/mon-all-devices": { trail: [], title: "All Devices", menu: "mon" },
  "/mon-live": { trail: [], title: "Live view", menu: "mon" },
  "/mon-people": { trail: [], title: "People", menu: "mon" },
  "/mon-insights": { trail: [], title: "Anomalies and risk", menu: "mon" },
  "/mon-targets": { trail: [], title: "Targets", menu: "mon" },
  "/mon-input": { trail: [], title: "Typing and mouse", menu: "mon" },
  "/mon-recordings": { trail: [], title: "Recordings", menu: "mon" },
  "/mon-shots": { trail: [], title: "Screenshots", menu: "mon" },
  "/mon-ocr": { trail: [], title: "Screen text", menu: "mon" },
  "/mon-print": { trail: [], title: "Print jobs", menu: "mon" },
  "/mon-peripherals": { trail: [], title: "Scans, USB and clipboard", menu: "mon" },
  "/mon-network": { trail: [], title: "Network", menu: "mon" },
  "/mon-location": { trail: [], title: "Location snapshots", menu: "mon" }, // words-ok: menu label
  "/mon-signins": { trail: [], title: "Failed sign-ins", menu: "mon" },
  "/mon-uninstall": { trail: [], title: "Uninstall requests", menu: "mon" },
  "/set-home": { trail: [], title: "Settings", menu: "settings" },
  "/set-org": master("Organisation Profile"),
  "/set-subscription": master("Subscription"),
  "/set-locations": master("Location Master"), // words-ok: menu label
  "/set-users": master("User Master"),
  "/set-roles": master("Role Master"),
  "/set-templates": master("Template Master"),
  "/set-terms": master("Terminology Master"),
  "/set-teams": master("Teams"), // words-ok: menu label
  "/mon-profiles": {
    trail: ["Settings", "Master Settings", "Monitoring"],
    title: "Productivity Profiles",
    menu: "settings",
  },
  "/set-company": { trail: ["Settings", "Rule Settings", "General"], title: "Company Defaults", menu: "settings" },
  "/set-security": { trail: ["Settings", "Rule Settings", "General"], title: "Security and Sign-in", menu: "settings" },
  "/set-retention": { trail: ["Settings", "Rule Settings", "General"], title: "Data Retention", menu: "settings" },
  "/set-notifications": { trail: ["Settings", "Rule Settings", "General"], title: "Notifications", menu: "settings" },
  "/set-mcp": { trail: ["Settings", "Rule Settings", "General"], title: "AI Connector (MCP)", menu: "settings" },
  "/set-support": { trail: ["Settings", "Rule Settings", "General"], title: "Support Access", menu: "settings" },
  "/set-export": {
    trail: ["Settings", "Master Settings", "Organisation Profile"],
    title: "Export all data",
    menu: "settings",
  },
  "/set-handover": {
    trail: ["Settings", "Master Settings", "Organisation Profile"],
    title: "Hand over Super Admin",
    menu: "settings",
  },
  "/set-checklist": { trail: [], title: "First-login checklist", menu: "module" },
  "/set-import": { trail: [], title: "Import from spreadsheet", menu: "module" },
  "/set-audit": { trail: ["Settings", "Audit Trail"], title: "Audit Trail", menu: "settings" },
  "/mon-capture": { trail: ["Settings", "Rule Settings", "Monitoring"], title: "Capture Settings", menu: "settings" },
  "/mon-rules": { trail: ["Settings", "Rule Settings", "Monitoring"], title: "Rules", menu: "settings" },
  "/mon-alertrules": { trail: ["Settings", "Rule Settings", "Monitoring"], title: "Alert Rules", menu: "settings" },
  "/mon-shifts": { trail: ["Settings", "Rule Settings", "Monitoring"], title: "Shifts and Breaks", menu: "settings" },
  "/work-home": { trail: [], title: "Work dashboard", menu: "work" },
  "/work-my": { trail: [], title: "My Work", menu: "work" },
  "/work-projects": { trail: [], title: project.Many, menu: "work" },
  "/work-tasks": { trail: [], title: `All ${task.many}`, menu: "work" },
  "/work-recurring": { trail: [], title: "Recurring and checklists", menu: "work" },
  "/work-templates": { trail: [], title: "Templates", menu: "work" },
  "/work-timesheets": { trail: [], title: "Timesheets", menu: "work" },
  "/work-eod": { trail: [], title: "Daily report", menu: "work" },
  "/work-untagged": { trail: [], title: "Untagged time", menu: "work" },
  "/work-estimates": { trail: [], title: "Estimated vs actual", menu: "work" },
  "/work-clients": { trail: [], title: "Clients", menu: "work" },
  "/work-budgets": { trail: [], title: "Budgets", menu: "work" },
  "/work-rates": {
    trail: ["Settings", "Master Settings", "Work"],
    title: "Rates and Currencies",
    menu: "settings",
  },
  "/work-check": { trail: [], title: `${task.One} vs activity`, menu: "work" },
  "/work-org": { trail: [], title: "Org chart and archive", menu: "work" },
  "/work-fields": {
    trail: ["Settings", "Master Settings", "Work"],
    title: "Fields, Task Types and Skills", // words-ok: menu label
    menu: "settings",
  },
});

const notFound: Place = { trail: [], title: "Not found", menu: "me" };

/** Where a page is. The page of one record is named after it, and its list stays lit in the menu. */
function placeOf(path: string, words: Words): Place {
  const places = placesFor(words);
  const listed = places[path as keyof typeof places];
  if (listed) return { ...listed, link: path };
  const device = deviceNumber(/^\/device[-/](.+)$/i.exec(path)?.[1] ?? "");
  if (device) return { trail: ["All Devices"], title: device, menu: "mon", link: "/mon-all-devices" };
  if (/^\/person[-/]\d+$/i.test(path)) return { trail: ["People"], title: "Person", menu: "mon", link: "/mon-people" };
  const [, kind, id] = /^\/(loc|area)[-/](.+)$/i.exec(path) ?? [];
  if (idOf(id))
    return {
      trail: ["Places"],
      title: kind!.toLowerCase() === "loc" ? words.location.One : words.area.One,
      menu: "mon",
      link: `/${kind!.toLowerCase()}-${idOf(id)}`,
    };
  const report = reportNamed(/^\/report[-/](.+)$/i.exec(path)?.[1] ?? "");
  if (report) return { trail: ["Reports"], title: aboutReports(words)[report][0], menu: "module", link: reportsPage };
  if (/^\/rule[-/]/i.test(path))
    return { trail: ["Settings", "Rule Settings", "Rules"], title: "Rule", menu: "settings", link: "/mon-rules" };
  if (/^\/tpl[-/]/.test(path))
    return { trail: ["Settings", "Template Master"], title: "Template", menu: "settings", link: "/set-templates" };
  const project = projectCode(/^\/project[-/](.+)$/i.exec(path)?.[1] ?? "");
  if (project) return { trail: [words.project.Many], title: project, menu: "work", link: `/project-${project}` };
  const task = taskCode(/^\/task[-/](.+)$/i.exec(path)?.[1] ?? "");
  if (task) return { trail: [words.task.Many], title: task, menu: "work", link: "/work-tasks" };
  return notFound;
}

type MenuFacts = Pick<FrameProps, "home" | "modules" | "module"> & {
  /** The company's legal name. The top bar has the short one. */
  fullName: string;
  /** What the person's role may do. */
  rights: string[];
  username: string;
  userNumber: string;
  monitors: boolean;
  /** Given to people who may open the devices. */
  devicesToSettle?: Promise<number>;
  /** The locations and areas that they see. */
  places?: PlacesMenu;
  /** They have a page about their own day. */
  myDay?: boolean;
  /** Their role lets them connect an AI assistant. */
  mayHaveAi?: boolean;
  /** How many alerts are new: those that they see, and those about themselves. */
  alerts?: { new: Promise<number>; mine: Promise<number> };
  /** Given to people who may set the company up. */
  stepsLeft?: Promise<number>;
  /** Given to people who may schedule reports. */
  schedules?: Promise<number>;
  /** Given to people with a Work login. */
  work?: WorkMenu | null;
};

const myDayLinks = ({ myDay, alerts }: MenuFacts) =>
  myDay
    ? [
        { href: "/me-day", label: "My Day", icon: "clock" as const },
        { href: "/me-alerts", label: "My alerts and disputes", icon: "bell" as const, count: alerts?.mine },
      ]
    : [];

/** The pages about both modules, which stand in each. */
const reports = ({ rights, monitors, schedules }: MenuFacts) =>
  rights.includes("reports.view")
    ? [
        {
          label: "Reports",
          links: [
            { href: reportsPage, label: "Standard reports", icon: "document" as const },
            ...(schedules
              ? [{ href: schedulesPage, label: "Scheduled emails", icon: "mail" as const, count: schedules }]
              : []),
            ...(monitors ? [{ href: scorecardPage, label: "Weekly scorecard", icon: "chart" as const }] : []),
          ],
        },
      ]
    : [];

const assistantLinks = ({ mayHaveAi }: MenuFacts) =>
  mayHaveAi ? [{ href: "/me-ai", label: "AI Assistant", icon: "link" as const }] : [];

/** The pages about the person and the company, which stand in both modules. */
const account = (facts: MenuFacts) => ({
  label: "Account",
  links: [
    ...myDayLinks(facts),
    { href: "/me-profile", label: "My profile", icon: "user" as const },
    ...assistantLinks(facts),
    ...(facts.stepsLeft
      ? [{ href: "/set-checklist", label: "Set-up checklist", icon: "checkbox" as const, count: facts.stepsLeft }]
      : []),
    ...(facts.rights.includes("masters.manage")
      ? [{ href: importPage, label: "Import from spreadsheet", icon: "upload" as const }]
      : []),
  ],
});

const projectOrder: ProjectStatus[] = ["active", "completed", "on_hold"];

const menus: Record<Exclude<Place["menu"], "module">, (facts: MenuFacts, words: Words) => Menu> = {
  me: (facts) => ({
    key: "me",
    title: "Me",
    note: `${facts.username} · ${facts.userNumber}`,
    sections: [
      {
        label: "Me",
        links: [
          ...myDayLinks(facts),
          { href: "/me-profile", label: "My profile", icon: "user" },
          ...assistantLinks(facts),
        ],
      },
    ],
  }),
  settings: ({ home, fullName, modules, module, rights }) => ({
    key: "settings",
    title: "Settings",
    note: fullName,
    sections: [
      {
        label: "Settings",
        links: [
          {
            href: modules.find((one) => one.key === module)?.href ?? home,
            label: `Back to ${modules.find((one) => one.key === module)?.label ?? "DayDesk"}`,
            icon: "chevron-left",
          },
          // Someone who only takes over Super Admin sees none of the settings yet.
          ...(settingsFor(rights).length ? [{ href: settingsHome, label: "All settings", icon: "grid" as const }] : []),
        ],
      },
      ...settingsFor(rights).map(({ label, pages }) => ({ label, links: pages })),
    ],
  }),
  mon: (facts, { location, area }) => ({
    key: "mon",
    title: "Monitoring",
    note: "monitor.daydesk.in",
    sections: [
      ...(facts.monitors
        ? [
            {
              label: "Overview",
              links: [
                { href: summaryPage, label: "Yesterday's summary", icon: "home" as const },
                { href: boardPage, label: "Working now", icon: "clock" as const },
                ...(facts.rights.includes("alerts.view")
                  ? [{ href: "/mon-alerts", label: "Alerts", icon: "bell" as const, count: facts.alerts?.new }]
                  : []),
                {
                  href: "/mon-live",
                  label: "Live view",
                  icon: facts.rights.includes("live.start") ? ("grid" as const) : ("lock" as const),
                },
              ],
            },
            {
              label: "People",
              links: [
                { href: "/mon-people", label: "People", icon: "users" as const },
                { href: insightsPage, label: "Anomalies and risk", icon: "sparkle" as const },
                { href: targetsPage, label: "Targets", icon: "chart" as const },
                { href: "/mon-input", label: "Typing and mouse", icon: "sliders" as const },
              ],
            },
            {
              label: "Screens",
              links: [
                {
                  href: "/mon-shots",
                  label: "Screenshots",
                  // The page then says which right is missing.
                  icon: facts.rights.includes("screenshots.view") ? ("capture" as const) : ("lock" as const),
                },
                {
                  href: "/mon-recordings",
                  label: "Recordings",
                  icon: facts.rights.includes("recordings.view") ? ("record" as const) : ("lock" as const),
                },
                {
                  href: "/mon-ocr",
                  label: "Screen text",
                  icon: facts.rights.includes("screen_text.view") ? ("search" as const) : ("lock" as const),
                },
              ],
            },
          ]
        : []),
      ...(facts.devicesToSettle
        ? [
            {
              label: "Devices",
              links: [
                {
                  href: "/mon-all-devices",
                  label: "All Devices",
                  icon: "screen" as const,
                  count: facts.devicesToSettle,
                },
                ...(mayOpenUninstall(facts.rights)
                  ? [{ href: uninstallPage, label: "Uninstall requests", icon: "shield" as const }]
                  : []),
              ],
            },
          ]
        : []),
      ...(facts.places?.length
        ? [
            {
              label: `By ${location.one}`,
              closed: true,
              groups: facts.places.map(({ id, name, devices, areas }) => ({
                label: name,
                total: devices,
                records: [
                  { href: `/loc-${id}`, label: `All ${area.many}`, icon: "building" as const },
                  ...areas.map((one) => ({
                    href: `/area-${one.id}`,
                    label: `${one.name} (${one.devices})`,
                    mark:
                      one.devices === 0
                        ? ("offline" as const)
                        : one.some_off
                          ? ("warning" as const)
                          : ("success" as const),
                  })),
                ],
              })),
            },
          ]
        : []),
      ...(facts.monitors
        ? [
            {
              label: "Other logs",
              closed: true,
              links: [
                { href: printsPage, label: "Print jobs", icon: "document" as const },
                { href: peripheralsPage, label: "Scans, USB, clipboard", icon: "chip" as const },
                { href: networkPage, label: "Network", icon: "globe" as const },
                { href: locationPage, label: "Location snapshots", icon: "pin" as const }, // words-ok: menu label
                { href: signInsPage, label: "Failed sign-ins", icon: "key" as const },
              ],
            },
          ]
        : []),
      ...reports(facts),
      account(facts),
    ],
  }),
  work: (facts, { project, task }) => ({
    key: "work",
    title: "Work",
    note: "work.daydesk.in",
    sections: [
      {
        label: "Overview",
        links: [
          { href: "/work-home", label: "Dashboard", icon: "home" },
          { href: "/work-my", label: "My Work", icon: "checkbox", count: facts.work?.my_open_tasks },
        ],
      },
      {
        label: `${project.Many} and ${task.many}`,
        links: [
          { href: "/work-projects", label: project.Many, icon: "folder", count: facts.work?.projects },
          { href: "/work-tasks", label: `All ${task.many}`, icon: "list" },
          { href: "/work-recurring", label: "Recurring and checklists", icon: "refresh" },
        ],
      },
      ...(facts.work?.listed.length
        ? [
            {
              label: `${project.One} list`,
              groups: projectOrder.flatMap((status) => {
                const records = facts.work!.listed.filter((one) => one.status === status);
                const [label, mark] = projectStatuses[status];
                return records.length
                  ? [
                      {
                        label,
                        total: facts.work!.totals[status],
                        records: records.map(({ code, name }) => ({
                          href: `/project-${code}`,
                          label: `${code} ${name}`,
                          mark,
                        })),
                      },
                    ]
                  : [];
              }),
            },
          ]
        : []),
      {
        label: "Time",
        links: [
          {
            href: "/work-timesheets",
            label: "Timesheets",
            icon: "calendar-grid",
            count: facts.work?.sheets ?? undefined,
          },
          ...(facts.work?.reports ? [{ href: "/work-eod", label: "Daily report", icon: "document" as const }] : []),
          ...(facts.work?.untagged ? [{ href: "/work-untagged", label: "Untagged time", icon: "tag" as const }] : []),
          ...(facts.work?.flags != null
            ? [
                {
                  href: "/work-check",
                  label: `${task.One} vs activity`,
                  icon: "compare" as const,
                  count: facts.work.flags,
                },
              ]
            : []),
          { href: "/work-estimates", label: "Estimated vs actual", icon: "chart" },
        ],
      },
      ...(["clients.view", "budgets.view"].some((right) => facts.rights.includes(right))
        ? [
            {
              label: "Clients and billing",
              links: [
                ...(facts.rights.includes("clients.view")
                  ? [{ href: "/work-clients", label: "Clients", icon: "building" as const }]
                  : []),
                ...(facts.rights.includes("budgets.view")
                  ? [{ href: "/work-budgets", label: "Budgets", icon: "capacity" as const }]
                  : []),
              ],
            },
          ]
        : []),
      { label: "People", links: [{ href: "/work-org", label: "Org chart and archive", icon: "users" }] },
      ...reports(facts),
      account(facts),
    ],
  }),
};

/** The frame around the page that is open. It stays in place while the person moves between pages. */
export function AppFrame({
  username,
  userNumber,
  monitors,
  devicesToSettle,
  schedules,
  places,
  myDay,
  mayHaveAi,
  alerts,
  stepsLeft,
  work,
  bell,
  rights,
  fullName,
  arrived,
  privateTimes,
  children,
  ...frame
}: Omit<FrameProps, "menu" | "place" | "settings" | "notices" | "search" | "privateTimes" | "logsTime"> &
  MenuFacts & {
    bell: Bell | undefined;
    privateTimes: PrivateTimes | undefined;
    /** What to say once, right after the sign-in. */
    arrived?: string;
    children: ReactNode;
  }) {
  const path = usePathname();
  const [record, setRecord] = useState<{ path: string; name: string }>();
  const words = useTerms();
  const notices = useBell(bell, frame.timeZone, words);
  const privateNow = usePrivateTime(privateTimes, Boolean(myDay));
  const timerNow = useTimerNow(work?.timer);
  const timer = useMemo(() => timerIn(timerNow, privateNow), [timerNow, privateNow]);
  const here = placeOf(path, words);
  const inUse = frame.modules.find((one) => one.key === frame.module) ?? frame.modules[0];
  const menu = here.menu === "module" ? ((inUse?.key ?? "me") as "mon" | "work" | "me") : here.menu;
  const asked = { ...here, menu };
  // The page then says that it doesn't exist, and the menu around it mustn't say otherwise.
  const { link } = asked;
  const closed =
    link === "/set-audit"
      ? !rights.includes("audit.view")
      : link === "/me-ai"
        ? !mayHaveAi
        : link === reportsPage || link === scorecardPage
          ? !rights.includes("reports.view") || (link === scorecardPage && !monitors)
          : link === schedulesPage || link === importPage
            ? !rights.includes(link === importPage ? "masters.manage" : "reports.schedule")
            : link === "/set-checklist"
              ? !stepsLeft
              : asked.menu === "work"
                ? !work
                : asked.menu === "mon" &&
                  !(link === "/mon-all-devices" || /^\/(loc|area)-/.test(link ?? "") ? devicesToSettle : monitors);
  const place = closed
    ? { ...notFound, menu: "me" as const }
    : { ...asked, title: record?.path === path ? record.name : asked.title };
  // Monitor and Work share one address everywhere but on the live site, so the page itself says which one it is.
  const inModule = place.menu === "work" || place.menu === "mon" ? place.menu : frame.module;
  useEffect(() => {
    // Someone with both comes back to this one from plain daydesk.in. Reports and the like belong to neither.
    if (!closed && (here.menu === "work" || here.menu === "mon"))
      rememberSite(here.menu === "work" ? "work" : "monitor");
  }, [closed, here.menu]);
  useEffect(() => {
    if (!arrived) return;
    showToast(arrived);
    forgetArrival();
  }, [arrived]);
  return (
    <TimerContext value={timer}>
      <Frame
        {...frame}
        {...notices}
        privateTimes={privateNow}
        logsTime={Boolean(work)}
        module={inModule}
        settings={settingsFor(rights).length ? settingsHome : undefined}
        search={
          monitors
            ? { hint: ["Search people", "devices", ...(work ? [words.task.many] : [])].join(", ") }
            : work
              ? { hint: `Search ${words.task.many}` }
              : undefined
        }
        reminders={frame.reminders?.filter((reminder) => reminder.href !== place.link)}
        place={place}
        menu={menus[place.menu](
          {
            username,
            userNumber,
            monitors,
            devicesToSettle,
            schedules,
            places,
            myDay,
            mayHaveAi,
            alerts,
            stepsLeft,
            work,
            rights,
            fullName,
            ...frame,
            module: inModule,
          },
          words,
        )}
      >
        <RecordNameContext value={setRecord}>{children}</RecordNameContext>
      </Frame>
    </TimerContext>
  );
}
