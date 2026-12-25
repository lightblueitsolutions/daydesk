import type { Page } from "@playwright/test";
import { appPages } from "@/modules/sign-in/addresses";
import { fullCompany, letIn } from "./company";
import { signIn, sql } from "./people";
import { expect, test } from "./test";

// The owner, 24 Dec 2026: "whichever modules are enabled, they can just see that". Here a company with a row in every table
// has only one of the two, as after dropping the other. tests/db/modules.test.ts has what the database answers.
type Plan = "monitoring" | "work";

const reports: Record<Plan, string[]> = {
  monitoring: [
    ...["attendance", "worked", "productivity", "apps", "input", "alerts", "targets", "prints", "usb", "live"],
    ...["private", "devices"],
  ],
  work: ["tasktime", "timesheets", "estimates", "budgets", "completion"],
};
/** The pages that belong to one module, though their address doesn't begin with it. */
const own: Record<Plan, string[]> = {
  monitoring: [
    ...["/me-day", "/me-alerts", "/set-retention", "/set-support", "/rep-scorecard", "/rule-new", "/tpl-alert.raised"],
    ...["/device-", "/loc-", "/area-", "/person-", ...reports.monitoring.map((name) => `/report-${name}`)],
  ],
  work: ["/project-", "/task-", "/tpl-task.assigned", ...reports.work.map((name) => `/report-${name}`)],
};
/** What needs both. */
const both = ["/work-untagged", "/work-check", "/report-recon"];
const starts: Record<Plan, string> = { monitoring: "/mon-", work: "/work-" };
const other = { monitoring: "work", work: "monitoring" } as const;
/** The owner of the made-up company is on no device, so they have no day of their own. */
const notForOwner = ["/me-day", "/me-alerts"];

/** What is named on no page of a company without that module. */
const words: Record<Plan, RegExp> = {
  monitoring:
    /.{0,40}(\bdevices?\b(?! seats?)|monitor(?!ing$)|screenshot|recording|\bidle|capture|live view|\bshifts?\b|private time|my day).{0,40}/gi,
  work: /.{0,40}(\btasks?\b|\bprojects?\b|\btimers?\b|timesheet|\bwork (login|module|data)|\bclients?\b).{0,40}/gi,
};
/** Where a plan without the other module says so itself. */
const said = ["Without Monitoring"];
/** Where a person is signed in: that kind of device is a browser, which both modules have. */
const browsers = [
  ...["Sign out other devices", "This device", "SIGNED-IN DEVICES", "Sign out ticked devices"],
  ...["DEVICE\tBROWSER\tPLACE\tSIGNED IN\tLAST ACTIVE", "PERSON\tDEVICE\tBROWSER\tPLACE\tSIGNED IN\tLAST ACTIVE"],
  "Everyone's signed-in devices\tYes\t—\t—\t—\t—",
];

async function companyWith(plan: Plan) {
  const company = await fullCompany("Zq");
  await sql(
    `update public.subscriptions set plan = $2, device_seats = case $2 when 'work' then 0 else device_seats end,
       work_seats = case $2 when 'monitoring' then 0 else work_seats end where entity_id = $1`,
    [company.id, plan],
  );
  return company;
}

/** One of each kind of record. */
async function recordsOf(company: string) {
  const [one] = await sql<Record<string, string>>(
    `select (select number from public.devices where entity_id = $1 limit 1) as device,
       (select id from public.locations where entity_id = $1 limit 1) as loc, (select id from public.areas where entity_id = $1 limit 1) as area,
       (select user_number from public.users where entity_id = $1 limit 1) as person,
       (select code from public.projects where entity_id = $1 limit 1) as project,
       (select code from public.tasks where entity_id = $1 limit 1) as task`,
    [company],
  );
  return [
    ...Object.entries(one!).map(([kind, name]) => `/${kind}-${name}`),
    ...[...reports.monitoring, ...reports.work, "recon"].map((name) => `/report-${name}`),
    ...["/tpl-alert.raised", "/tpl-task.assigned", "/tpl-digest.alerts", "/tpl-report.scheduled", "/rule-new"],
  ];
}

const come = async (page: Page, person: { id: string }) => {
  await signIn(page, await letIn(person));
  await page.waitForURL(({ pathname }) => !["/sign-in", "/home"].includes(pathname));
  return new URL(page.url()).pathname;
};
const menuOf = (page: Page) =>
  page.locator(".side a[href^='/']").evaluateAll((all) => all.map((one) => one.getAttribute("href")!));

test.describe.configure({ mode: "parallel" });

for (const plan of ["monitoring", "work"] as const) {
  const gone = other[plan];
  const isGone = (address: string) =>
    both.includes(address) ||
    address.startsWith(starts[gone]) ||
    own[gone].some((start) => (start.endsWith("-") ? address.startsWith(start) : address === start));

  test(`with ${plan} alone, everyone starts there and has only that in the menu`, async ({ page }) => {
    test.setTimeout(120_000);
    const { people } = await companyWith(plan);
    const first = {
      monitoring: { owner: "/mon-home", admin: "/mon-home", manager: "/mon-home", employee: "/me-profile" },
      work: { owner: "/work-home", admin: "/work-home", manager: "/work-home", employee: "/work-my" },
    }[plan];
    for (const who of ["owner", "admin", "manager", "employee"] as const) {
      await page.context().clearCookies();
      expect(await come(page, people[who]), who).toBe(first[who]);
      const menu = await menuOf(page);
      expect(menu, who).toContain("/me-profile");
      expect(menu.filter(isGone), who).toEqual([]);
      // Nothing leads to the other module's side either.
      await expect(
        page.getByRole("link", { name: gone === "work" ? "Work" : "Monitor", exact: true }),
        who,
      ).toHaveCount(0);
      // An employee without Work has nothing to search, so no box.
      const hints = await page
        .getByRole("searchbox", { name: "Search", exact: true })
        .evaluateAll((all) => all.map((one) => (one as HTMLInputElement).placeholder));
      expect(hints.length, `${who} has a search box`).toBe(plan === "monitoring" && who === "employee" ? 0 : 1);
      expect(hints.join().match(words[gone]) ?? [], `${who}: what the search box offers`).toEqual([]);
    }
  });

  test(`with ${plan} alone, no page of the other module opens or is named`, async ({ page }) => {
    test.setTimeout(300_000);
    const { id, people } = await companyWith(plan);
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(`${new URL(page.url()).pathname}: ${error.message}`));
    await come(page, people.owner);
    const links = new Set<string>();
    for (const address of [...appPages, ...(await recordsOf(id))]) {
      await page.goto(address);
      const main = page.locator("main").filter({ visible: true });
      await expect(main.locator("h1").first(), address).toBeVisible();
      await page.waitForLoadState("networkidle");
      const text = await main.innerText();
      // Another of the person's pages, or none.
      const opened = new URL(page.url()).pathname === new URL(address, page.url()).pathname;
      const closed = text.includes("Page not found") || !opened;
      expect.soft(closed, `${address} is closed`).toBe(isGone(address) || notForOwner.includes(address));
      if (closed) continue;
      expect.soft(text, address).not.toMatch(/Something went wrong|Couldn't load/);
      const named = (text.match(words[gone]) ?? []).filter((line) => ![...said, ...browsers].includes(line.trim()));
      expect.soft(named, `${address} names the other module`).toEqual([]);
      for (const link of await main
        .locator("a[href^='/']")
        .evaluateAll((all) => all.map((one) => one.getAttribute("href")!)))
        links.add(link.split(/[?#]/)[0]!);
    }
    expect.soft([...links].filter(isGone), "links to the other module").toEqual([]);
    expect(errors).toEqual([]);
  });
}
