import { expect, test } from "vitest";
import { appMenu, type MenuArea, type MenuFacts } from "@/frame/app-menu";
import { placeOf } from "@/frame/places";
import type { MenuLink } from "@/frame/types";
import { settingsFor } from "@/modules/settings/pages";
import { appPages } from "@/modules/sign-in/addresses";
import { ownWords, productWords } from "@/modules/words/words";

/** Every right that opens a page of the menu, as a Super Admin has them. */
const rights = [
  ...["monitoring.view", "alerts.view", "devices.view", "devices.manage", "live.start", "screenshots.view"],
  ...["recordings.view", "screen_text.view", "profiles.view", "capture.view", "rules.view"],
  ...["work.view", "clients.view", "budgets.view"],
  ...["reports.view", "reports.schedule", "company.view", "company.manage", "subscription.view"],
  ...["subscription.manage", "masters.view", "masters.manage", "roles.view", "retention.view", "audit.view"],
];
const modules: MenuFacts["modules"] = [
  { key: "mon", label: "Monitor", icon: "screen", href: "/mon-home" },
  { key: "work", label: "Work", icon: "board", href: "/work-home" },
];
const work = { my_open_tasks: 7, projects: 9, sheets: 12, flags: 6, untagged: true, reports: true };
const everything: MenuFacts = {
  modules,
  module: "mon",
  has: { monitoring: true, work: true },
  rights,
  myDay: true,
  mayHaveAi: true,
  alerts: { new: 15, mine: 2 },
  devicesToSettle: 3,
  schedules: 4,
  stepsLeft: 1,
  work,
};
const areas: MenuArea[] = ["mon", "work", "settings"];
const menu = (area: MenuArea, facts: Partial<MenuFacts> = {}, words = productWords) =>
  appMenu(area, { ...everything, ...facts }, words);
const linksOf = (...args: Parameters<typeof menu>) => {
  const { groups, me, settings } = menu(...args);
  return [...(settings ? [settings.all] : []), ...groups.flatMap((group) => group.links), ...me.links];
};
const hrefs = (links: MenuLink[]) => links.map(({ href }) => href);
const shape = (...args: Parameters<typeof menu>) =>
  Object.fromEntries(menu(...args).groups.map(({ label, links }) => [label, links.map((link) => link.label)]));

/** Pages that another page leads to. That one stays lit. */
const under = {
  "/work-templates": "/work-projects",
  "/set-export": "/set-org",
  "/set-handover": "/set-org",
  "/search": undefined, // It opens from the box at the top.
};

test("someone who may do everything reaches every page from the menu, and nothing that doesn't exist", () => {
  const all = [...new Set(areas.flatMap((area) => hrefs(linksOf(area))))];
  expect([...all, ...Object.keys(under)].sort()).toEqual([...appPages].sort());
});

test("the groups and their pages are the ones the owner chose", () => {
  expect(shape("mon")).toEqual({
    Overview: ["Yesterday's summary", "Working now", "Live view", "Alerts"],
    People: ["People", "Anomalies and risk", "Targets", "Typing and mouse"],
    Screens: ["Screenshots", "Recordings", "Screen text"],
    Devices: ["All Devices", "By location", "Uninstall requests"],
    Logs: ["Print jobs", "Scans, USB, clipboard", "Network", "Location snapshots", "Failed sign-ins"],
    Reports: ["Standard reports", "Scheduled emails", "Weekly scorecard"],
  });
  expect(shape("work")).toEqual({
    Overview: ["Dashboard", "My Work", "Org chart and archive"],
    Projects: ["Projects", "All tasks", "Recurring and checklists"],
    Time: ["Timesheets", "Daily report", "Untagged time", "Task vs activity", "Estimated vs actual"],
    Clients: ["Clients", "Budgets"],
    Reports: ["Standard reports", "Scheduled emails", "Weekly scorecard"],
  });
  expect(shape("settings")).toEqual({
    Company: ["Organisation Profile", "Subscription", "Location Master", "Terminology Master", "Company Defaults"],
    People: ["User Master", "Teams", "Role Master", "Security and Sign-in", "Support Access"],
    Monitoring: ["Capture Settings", "Rules", "Alert Rules", "Shifts and Breaks", "Productivity Profiles"],
    Work: ["Fields, Task Types and Skills", "Rates and Currencies"],
    Messages: ["Template Master", "Notifications", "AI Connector (MCP)"],
    Data: ["Set-up checklist", "Import from spreadsheet", "Data Retention", "Audit Trail"],
  });
  expect(menu("mon").me.links.map(({ label }) => label)).toEqual([
    "My Day",
    "My alerts and disputes",
    "My profile",
    "AI Assistant",
    "Support",
  ]);
});

test("each page stands once in a menu, with a line that explains it", () => {
  for (const area of areas) {
    const links = linksOf(area);
    expect(new Set(hrefs(links)).size).toBe(links.length);
    for (const { href, label, about } of links) {
      expect(about, href).toMatch(/^[A-Z].{8,}[^.]$/);
      expect(about, href).not.toBe(label);
    }
  }
});

test("a number says whether something waits, or only how many there are", () => {
  const counted = areas.flatMap((area) => linksOf(area)).filter(({ count }) => count !== undefined);
  const numbers = Object.fromEntries(counted.map(({ href, count, total }) => [href, [count, Boolean(total)]]));
  expect(numbers).toEqual({
    "/mon-alerts": [15, false],
    "/mon-all-devices": [3, false],
    "/rep-schedules": [4, true],
    "/work-my": [7, false],
    "/work-projects": [9, true],
    "/work-timesheets": [12, false],
    "/work-check": [6, false],
    "/me-alerts": [2, false],
    "/set-checklist": [1, false],
  });
});

test("nobody is shown a page that their role doesn't open", () => {
  const employee = { rights: ["work.view"], modules: [modules[1]!], module: "work" };
  const few = {
    ...employee,
    ...{ alerts: undefined, devicesToSettle: undefined, schedules: undefined, stepsLeft: undefined },
    work: { ...work, sheets: null, flags: null, untagged: false, reports: false },
  };
  expect(shape("work", few)).toEqual({
    Overview: ["Dashboard", "My Work", "Org chart and archive"],
    Projects: ["Projects", "All tasks", "Recurring and checklists"],
    Time: ["Timesheets", "Estimated vs actual"],
  });
  const watcher = { rights: ["monitoring.view"], modules: [modules[0]!], devicesToSettle: undefined, work: null };
  expect(Object.keys(shape("mon", watcher))).toEqual(["Overview", "People", "Screens", "Logs"]);
  expect(shape("mon", watcher).Overview).toEqual(["Yesterday's summary", "Working now", "Live view"]);
  const locked = linksOf("mon", watcher).filter(({ icon }) => icon === "lock");
  expect(hrefs(locked)).toEqual(["/mon-live", "/mon-shots", "/mon-recordings", "/mon-ocr"]);
  expect(hrefs(menu("mon", { myDay: false, mayHaveAi: false }).me.links)).toEqual(["/me-profile", "/me-support"]);
});

test("without Monitoring a person's own pages come first", () => {
  expect(menu("work").meFirst).toBe(false);
  expect(menu("work", { modules: [modules[1]!] }).meFirst).toBe(true);
  expect(menu("settings", { modules: [modules[1]!] }).meFirst).toBe(false);
});

test("Settings leads back to the module that the person came from", () => {
  expect(menu("settings").settings?.back).toEqual(modules[0]);
  expect(menu("settings", { module: "work" }).settings?.back).toEqual(modules[1]);
  expect(menu("settings", { modules: [], work: null }).settings?.back).toBeUndefined();
});

test("a company with one module reads nothing about the other", () => {
  const without = (left: RegExp) => rights.filter((right) => !left.test(right));
  const onlyWork = {
    modules: [modules[1]!],
    module: "work",
    has: { monitoring: false, work: true },
    rights: without(/^(monitoring|alerts|devices|live|screen|recordings|profiles|capture|rules)/),
  };
  const texts = (links: MenuLink[]) => links.map(({ label, about }) => `${label}: ${about}`).join("\n");
  expect(texts([...linksOf("work", onlyWork), ...linksOf("settings", onlyWork)])).not.toMatch(
    /device|screenshot|capture|shift|app list/i,
  );
  const onlyMonitoring = {
    modules: [modules[0]!],
    has: { monitoring: true, work: false },
    rights: without(/^(work|clients|budgets)/),
    work: null,
  };
  expect(texts([...linksOf("mon", onlyMonitoring), ...linksOf("settings", onlyMonitoring)])).not.toMatch(
    /project|tasks?\b|timer|client/i,
  );
});

test("a company's own words stand in the menu", () => {
  const words = ownWords([
    { word: "location", singular: "Site", plural: "Sites" },
    { word: "area", singular: "Zone", plural: "Zones" },
    { word: "project", singular: "Job", plural: "Jobs" },
    { word: "task", singular: "Ticket", plural: "Tickets" },
  ]);
  expect(shape("mon", {}, words).Devices).toContain("By site");
  expect(shape("work", {}, words).Jobs).toEqual(["Jobs", "All tickets", "Recurring and checklists"]);
  const own = [...linksOf("mon", {}, words), ...linksOf("work", {}, words)];
  // "Location snapshots" is about where a laptop is, not about one of the company's locations.
  const told = own.filter(({ href }) => href !== "/mon-location").map(({ label, about }) => `${label} ${about}`);
  expect(told.join("\n")).not.toMatch(/\b(location|area|project|task)s?\b/i);
});

test("every page has its place, and lights a page of the menu", () => {
  const shown = areas.flatMap((area) => hrefs(linksOf(area)));
  for (const page of appPages) {
    const place = placeOf(page, productWords);
    expect(place.title, page).not.toBe("Not found");
    const lit = page in under ? under[page as keyof typeof under] : page;
    expect(place.link, page).toBe(lit);
    if (lit) expect(shown).toContain(lit);
  }
  const lit = (path: string) => placeOf(path, productWords).link;
  const id = "0b9b8a52-6c35-4c55-9d5c-3f3f2f0f7a11";
  expect([lit(`/loc-${id}`), lit(`/area-${id}`)]).toEqual(["/mon-places", "/mon-places"]);
  expect([lit("/project-P001"), lit("/task-P001-TSK-004")]).toEqual(["/work-projects", "/work-tasks"]);
  expect([lit("/device-DEV-031"), lit("/person-40128634")]).toEqual(["/mon-all-devices", "/mon-people"]);
  expect([lit("/rule-new"), lit("/tpl-x"), lit("/report-devices")]).toEqual([
    "/mon-rules",
    "/set-templates",
    "/rep-list",
  ]);
});

test("the words above a page of Settings are its group in the menu", () => {
  for (const { label, pages } of settingsFor(rights))
    for (const { href } of pages) {
      const { trail, menu: area } = placeOf(href, productWords);
      expect([area, ...trail], href).toEqual(["settings", "Settings", label]);
    }
  expect(placeOf("/set-export", productWords).trail).toEqual(["Settings", "Company", "Organisation Profile"]);
  expect(placeOf("/rule-new", productWords).trail).toEqual(["Settings", "Monitoring", "Rules"]);
  expect(placeOf("/tpl-x", productWords).trail).toEqual(["Settings", "Messages", "Template Master"]);
});
