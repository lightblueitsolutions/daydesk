import { deviceNumber } from "@/modules/devices/number";
import { idOf, placesPage } from "@/modules/overview/overview";
import { aboutReports, reportNamed, reportsPage } from "@/modules/reports/reports";
import { settingsGroups } from "@/modules/settings/pages";
import type { appPages } from "@/modules/sign-in/addresses";
import type { Words } from "@/modules/words/words";
import { projectCode, taskCode } from "@/modules/work/work";
import type { MenuArea } from "./types";

/** "module" stands for the module that the person came from. */
type Place = { trail: string[]; title: string; menu: MenuArea | "module"; link?: string };

/** A page of Settings, below the words of its group in the menu. */
const settingsPlaces: Record<string, Place> = Object.fromEntries(
  settingsGroups.flatMap((group) =>
    group.pages.map(({ href, label }) => [href, { trail: ["Settings", group.label], title: label, menu: "settings" }]),
  ),
);
/** A page that is reached from a page of Settings. */
const below = (href: string, title: string): Place => {
  const { trail, title: from } = settingsPlaces[href]!;
  return { trail: [...trail, from], title, menu: "settings", link: href };
};

const placesFor = ({ location, project, task }: Words): Partial<Record<(typeof appPages)[number], Place>> => ({
  "/me-profile": { trail: [], title: "My profile", menu: "me" },
  "/me-ai": { trail: [], title: "AI Assistant", menu: "me" },
  "/me-support": { trail: [], title: "Support", menu: "me" },
  "/me-day": { trail: [], title: "My Day", menu: "me" },
  "/me-alerts": { trail: [], title: "My alerts and disputes", menu: "me" },
  // The same pages from both modules.
  "/search": { trail: [], title: "Search", menu: "module", link: undefined },
  "/rep-list": { trail: [], title: "Standard reports", menu: "module" },
  "/rep-schedules": { trail: [], title: "Scheduled emails", menu: "module" },
  "/rep-scorecard": { trail: [], title: "Weekly scorecard", menu: "module" },
  "/mon-home": { trail: [], title: "Yesterday's summary", menu: "mon" },
  "/mon-now": { trail: [], title: "Working now", menu: "mon" },
  "/mon-alerts": { trail: [], title: "Alerts", menu: "mon" },
  "/mon-all-devices": { trail: [], title: "All Devices", menu: "mon" },
  "/mon-places": { trail: [], title: `By ${location.one}`, menu: "mon" },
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
  "/set-export": below("/set-org", "Export all data"),
  "/set-handover": below("/set-org", "Hand over Super Admin"),
  "/set-checklist": { ...settingsPlaces["/set-checklist"]!, title: "First-login checklist" },
  "/work-home": { trail: [], title: "Work dashboard", menu: "work" },
  "/work-my": { trail: [], title: "My Work", menu: "work" },
  "/work-projects": { trail: [], title: project.Many, menu: "work" },
  "/work-tasks": { trail: [], title: `All ${task.many}`, menu: "work" },
  "/work-recurring": { trail: [], title: "Recurring and checklists", menu: "work" },
  "/work-templates": { trail: [], title: "Templates", menu: "work", link: "/work-projects" },
  "/work-timesheets": { trail: [], title: "Timesheets", menu: "work" },
  "/work-eod": { trail: [], title: "Daily report", menu: "work" },
  "/work-untagged": { trail: [], title: "Untagged time", menu: "work" },
  "/work-estimates": { trail: [], title: "Estimated vs actual", menu: "work" },
  "/work-clients": { trail: [], title: "Clients", menu: "work" },
  "/work-budgets": { trail: [], title: "Budgets", menu: "work" },
  "/work-check": { trail: [], title: `${task.One} vs activity`, menu: "work" },
  "/work-org": { trail: [], title: "Org chart and archive", menu: "work" },
});

export const notFound: Place = { trail: [], title: "Not found", menu: "module" };

/** Where a page is. The page of one record is named after it, and its list stays lit in the menu. */
export function placeOf(path: string, words: Words): Place {
  const listed = placesFor(words)[path as (typeof appPages)[number]] ?? settingsPlaces[path];
  if (listed) return { link: path, ...listed };
  const device = deviceNumber(/^\/device[-/](.+)$/i.exec(path)?.[1] ?? "");
  if (device) return { trail: ["All Devices"], title: device, menu: "mon", link: "/mon-all-devices" };
  if (/^\/person[-/]\d+$/i.test(path)) return { trail: ["People"], title: "Person", menu: "mon", link: "/mon-people" };
  const [, kind, id] = /^\/(loc|area)[-/](.+)$/i.exec(path) ?? [];
  if (idOf(id))
    return {
      trail: ["Places"],
      title: kind!.toLowerCase() === "loc" ? words.location.One : words.area.One,
      menu: "mon",
      link: placesPage,
    };
  const report = reportNamed(/^\/report[-/](.+)$/i.exec(path)?.[1] ?? "");
  if (report) return { trail: ["Reports"], title: aboutReports(words)[report][0], menu: "module", link: reportsPage };
  if (/^\/rule[-/]/i.test(path)) return below("/mon-rules", "Rule");
  if (/^\/profile[-/]/i.test(path)) return below("/mon-profiles", "Profile");
  if (/^\/tpl[-/]/.test(path)) return below("/set-templates", "Template");
  const project = projectCode(/^\/project[-/](.+)$/i.exec(path)?.[1] ?? "");
  if (project) return { trail: [words.project.Many], title: project, menu: "work", link: "/work-projects" };
  const task = taskCode(/^\/task[-/](.+)$/i.exec(path)?.[1] ?? "");
  if (task) return { trail: [words.task.Many], title: task, menu: "work", link: "/work-tasks" };
  return notFound;
}
