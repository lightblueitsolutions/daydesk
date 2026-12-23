import { expect, test } from "../e2e/test";
import { signIn } from "../e2e/people";
import { largeCompany } from "./fill";

// 06-build-plan.md, M30, test 3: with millions of activity rows, the main pages are there within half a second for 95%
// of the times that they are opened. Measured in a browser, from the request until everything of the page has arrived.
const goal = 500;
const times = 12;
const tell = (words: string) => process.stdout.write(`${words}\n`);

test("the main pages open within half a second with millions of rows", async ({ browser }) => {
  test.setTimeout(900_000);
  const began = Date.now();
  const large = await largeCompany();
  tell(`${large.rows.toLocaleString("en-IN")} rows in ${Math.round((Date.now() - began) / 1000)} s`);
  expect(large.rows).toBeGreaterThan(5_000_000);

  const watching = [
    "/mon-home",
    "/mon-now",
    "/mon-people",
    "/mon-alerts",
    "/mon-pcs",
    "/mon-insights",
    "/mon-shots",
    `/mon-shots?who=${large.person}`,
    "/mon-ocr?q=invoice",
    "/mon-print",
    "/mon-devices",
    "/mon-input",
    `/person-${large.person}`,
    `/pc-${large.pc}`,
    "/work-home",
    "/work-tasks",
    "/work-timesheets",
    `/project-${large.project}`,
    `/task-${large.task}`,
    "/report-worked",
    "/report-attendance",
    "/report-apps",
    "/rep-scorecard",
  ];
  const pages: Record<string, string[]> = {
    [large.admin]: [...watching, "/set-users", "/set-audit", "/work-projects", `/loc-${large.place}`],
    [large.manager]: watching,
    [large.employee]: ["/work-my", "/work-timesheets", `/task-${large.task}`],
  };
  const all: number[] = [];
  const slow: string[] = [];
  for (const [username, addresses] of Object.entries(pages)) {
    const page = await (await browser.newContext()).newPage();
    await signIn(page, username);
    await page.waitForURL(({ pathname }) => pathname !== "/sign-in");
    for (const address of addresses) {
      const took: number[] = [];
      for (let time = 0; time <= times; time++) {
        await page.goto(address);
        const ms = await page.evaluate(
          () => (performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming).domContentLoadedEventEnd,
        );
        // The first one also starts what the server hasn't used yet.
        if (time) took.push(ms);
      }
      await expect(page.locator("main h1").filter({ visible: true }).first(), address).toBeVisible();
      await expect(page.getByText(/Couldn't load|Page not found/), address).toHaveCount(0);
      took.sort((a, b) => a - b);
      const middle = took[Math.floor(times / 2)]!;
      const line = `${Object.keys(pages).indexOf(username) + 1} ${address.split("?")[0]}: ${Math.round(middle)} ms, at most ${Math.round(took.at(-1)!)} ms`;
      tell(line);
      if (middle > goal) slow.push(line);
      all.push(...took);
    }
    await page.context().close();
  }
  all.sort((a, b) => a - b);
  const most = all[Math.floor(all.length * 0.95)]!;
  tell(`95% of ${all.length} opened within ${Math.round(most)} ms`);
  expect(slow).toEqual([]);
  expect(most).toBeLessThan(goal);
});
