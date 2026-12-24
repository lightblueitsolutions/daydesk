export type Site = "monitor" | "work";

/** Every page behind the sign-in. A test compares this list with the pages themselves. */
export const appPages = [
  "/me-profile",
  "/me-day",
  "/me-alerts",
  "/me-ai",
  "/mon-home",
  "/mon-now",
  "/mon-alerts",
  "/mon-pcs",
  "/mon-live",
  "/mon-people",
  "/mon-insights",
  "/mon-targets",
  "/mon-input",
  "/mon-recordings",
  "/mon-shots",
  "/mon-ocr",
  "/mon-print",
  "/mon-devices",
  "/mon-network",
  "/mon-location",
  "/mon-signins",
  "/mon-uninstall",
  "/set-home",
  "/set-org",
  "/set-subscription",
  "/set-locations",
  "/set-users",
  "/set-roles",
  "/set-templates",
  "/set-terms",
  "/set-teams",
  "/mon-profiles",
  "/set-company",
  "/set-security",
  "/set-retention",
  "/set-notifications",
  "/set-mcp",
  "/set-support",
  "/set-handover",
  "/set-export",
  "/set-checklist",
  "/set-import",
  "/set-audit",
  "/mon-capture",
  "/mon-rules",
  "/mon-alertrules",
  "/mon-shifts",
  "/work-home",
  "/work-my",
  "/work-projects",
  "/work-tasks",
  "/work-recurring",
  "/work-templates",
  "/work-timesheets",
  "/work-eod",
  "/work-untagged",
  "/work-check",
  "/work-estimates",
  "/work-clients",
  "/work-rates",
  "/work-budgets",
  "/work-org",
  "/work-fields",
  "/rep-list",
  "/rep-schedules",
  "/rep-scorecard",
  "/search",
] as const;

/** Pages for one record. The prototype's address, such as /pc-PC-001, leads to a page in a folder of its own. */
export const recordPages = {
  "/pc-": "/pc/",
  "/loc-": "/loc/",
  "/area-": "/area/",
  "/person-": "/person/",
  "/project-": "/project/",
  "/task-": "/task/",
  "/report-": "/report/",
  "/rep-file-": "/rep-file/",
  "/tpl-": "/tpl/",
  "/rule-": "/rule/",
} as const;

/** Says how the sign-in went, until the next page has shown it. */
export const arrivedCookie = "arrived";

/** Where a person lands. It leads each one to the page they start on. */
export const firstPage = "/home";

/** Where a person lets their AI assistant in. An app sends them there, so it has to survive the sign-in. */
export const allowPage = "/connect-ai/allow";

export const isAppPage = (path: string) =>
  path === firstPage ||
  path === allowPage ||
  appPages.some((page) => path === page || path.startsWith(`${page}/`)) ||
  Object.entries(recordPages)
    .flat()
    .some((start) => path.toLowerCase().startsWith(start));

/** The page a person wanted before they were asked to sign in. Anything that isn't one of ours becomes the first page. */
export function safeNext(asked: string | null | undefined) {
  const here = "https://daydesk.invalid";
  if (!asked?.startsWith("/") || !URL.canParse(asked, here)) return "/";
  // Checked as a browser reads it: ".." and "\\" can turn one of our pages into another website.
  const { origin, pathname, search, hash } = new URL(asked, here);
  return origin === here && isAppPage(pathname) ? pathname + search + hash : "/";
}

/** Where a sign-in leads. */
export const landing = (next: string | null | undefined) => {
  const page = safeNext(next);
  return page === "/" ? firstPage : page;
};

/** Monitor and Work have their own addresses on the live site only. Everywhere else they share one. */
export const siteAddress = (site: Site, host: string) =>
  /(^|\.)daydesk\.in$/.test(host) ? `https://${site}.daydesk.in` : "";

/** The module whose address a page has. My profile, Reports and most of Settings have none of their own. */
export const siteOf = (page: string): Site | undefined =>
  /^\/(work|task|project)-/i.test(page) ? "work" : /^\/(mon|pc|loc|area|person)-/i.test(page) ? "monitor" : undefined;

/** Remembers in this browser which module was open last. */
export const lastSiteCookie = "last-module";

/** The module of the address in use. Plain daydesk.in is the address of neither: there it is the one used last. */
export const siteAt = (host: string, last: string | undefined): Site =>
  host.startsWith("work.") || (last === "work" && !host.startsWith("monitor.")) ? "work" : "monitor";

/**
 * The page a person starts on: in the module of the address they used, or else in the one that they have. `ask` runs a
 * database function as this person.
 */
export async function startsAt(
  ask: (name: "starts_at" | "work_menu") => Promise<unknown>,
  host: string,
  last: string | undefined,
) {
  const starts = await ask("starts_at");
  if (starts === "monitor")
    return siteAt(host, last) === "work" && (await ask("work_menu"))
      ? `${siteAddress("work", host)}/work-home`
      : `${siteAddress("monitor", host)}/mon-home`;
  // In a company without Monitoring the dashboard is for those who look after others.
  const first = { dashboard: "/work-home", work: "/work-my" }[String(starts)];
  return first ? `${siteAddress("work", host)}${first}` : "/me-profile";
}

export function signInPage(from: { next?: string; say?: "ended" | "password-changed" }) {
  const next = safeNext(from.next);
  const details = new URLSearchParams({ ...(from.say && { say: from.say }), ...(next !== "/" && { next }) });
  return details.size ? `/sign-in?${details}` : "/sign-in";
}

/** The pages that a person may still owe after their password, in the order they come. */
export const steps = { newPassword: "/change-password", code: "/two-factor", setUp: "/two-factor/set-up" } as const;
export const isStep = (path: string) => Object.values<string>(steps).includes(path);

/** One of those pages, or a page that asks for a fresh code first. It remembers where the person was going. */
export function stepPage(step: string, going: { next?: string; by?: string; then?: string } = {}) {
  const next = safeNext(going.next);
  const details = new URLSearchParams({
    ...(going.by && { by: going.by }),
    ...(going.then === "set-up" && { then: going.then }),
    ...(next !== "/" && { next }),
  });
  return details.size ? `${step}?${details}` : step;
}

/** For what the pages themselves keep in the browser, at all of DayDesk's addresses. Nothing secret goes in here. */
const keep = (name: string, value: string, seconds: number) => {
  const everywhere = siteAddress("work", location.hostname) && "; Domain=daydesk.in";
  document.cookie = `${name}=${value}; Path=/; Max-Age=${seconds}; SameSite=Lax${everywhere}`;
};
export const forgetArrival = () => keep(arrivedCookie, "", 0);
export const rememberSite = (site: Site) => keep(lastSiteCookie, site, 365 * 24 * 60 * 60);
