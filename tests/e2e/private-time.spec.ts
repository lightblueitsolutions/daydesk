import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "./test";
import { expectEasyToUse } from "./easy-to-use";
import { hash, newDevice, tell } from "./made-up-device";
import { as, newProject, newTask, office, toast } from "./office";
import { sql } from "./people";

const notice = (page: Page) => page.getByRole("status").filter({ hasText: "Private time is on." });
const bar = (page: Page) => page.locator(".runbar").filter({ visible: true });
const line = (page: Page, title: string) => page.locator("main tr").filter({ visible: true, hasText: title });
/** The person comes back to the page from another window of their device. */
const comeBack = (page: Page) => page.evaluate(() => window.dispatchEvent(new Event("focus")));

/** An employee in Interactive mode with a device and two tasks. The device says when Private time begins and ends. */
async function withDevice(browser: Parameters<typeof as>[0]) {
  const all = await office();
  const { customer, employee, manager } = all;
  await sql("update public.users set is_monitored = true, mode_override = 'interactive' where id = $1", [employee.id]);
  const device = await newDevice(customer, employee);
  const theirs = await as(browser, manager, "/work-projects");
  await newProject(theirs, "Container booking");
  await newTask(theirs, "Book two containers", "Kiran Test");
  await newTask(theirs, "Check the rates", "Kiran Test");
  const checkIn = () =>
    tell(device, "check-in", { settingsVersion: null, programVersion: "0.3.0", pcClock: new Date().toISOString() });
  await checkIn();
  const time = { id: randomUUID(), account: hash("someone"), from: "" };
  const say = (more: object) =>
    tell(device, "upload-batch", { batchId: randomUUID(), events: [], privateTimes: [{ ...time, ...more }] });
  const begin = () => say({ from: (time.from = new Date(Date.now() - 1000).toISOString()) });
  const end = () => say({ to: new Date().toISOString() });
  return { ...all, theirs, begin, end };
}

test("while Private time is on, every page says so and no task time is logged", async ({ browser, request }) => {
  const { employee, theirs, begin, end } = await withDevice(browser);
  const page = await as(browser, employee, "/work-my");
  await expect(notice(page)).toHaveCount(0);
  await line(page, "Book two containers").getByRole("button", { name: "Start" }).click();
  await toast(page, "Timer started on P001-TSK-001");
  await expect(bar(page)).toContainText("Book two containers");

  // They begin it on the device, and come back to the page that was open.
  await begin();
  await comeBack(page);
  await expect(notice(page)).toContainText(
    "Private time is on. Nothing is captured on DEV-001: no screenshots, apps, typing or live view.",
  );
  await expect(notice(page)).toContainText(/On since \d\d:\d\d\. No time can be logged on a task until it ends\./);
  await expect(notice(page)).toContainText("then Private time, then End private time.");
  await expect(notice(page).getByRole("button")).toHaveCount(0);
  await expect(bar(page)).toContainText("paused, because Private time is on");
  await expectEasyToUse(page, "My Work in Private time");

  const why = "Private time is on, so no time can be logged. End it on your computer first.";
  await line(page, "Check the rates").getByRole("button", { name: "Start" }).click();
  await toast(page, why);
  await sql("select app.job_work_timers()");
  await page.reload();
  await expect(bar(page)).toContainText("paused, because Private time is on");
  await bar(page).getByRole("button", { name: "Resume" }).click();
  await toast(page, why);

  // It stays in sight when the page moves, and is there on every page. Nobody else's page has it.
  await page.setViewportSize({ width: 1280, height: 300 });
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await expect(notice(page)).toBeInViewport({ ratio: 1 });
  await page.setViewportSize({ width: 1280, height: 800 });
  for (const address of ["/me-profile", "/me-day", "/work-tasks"]) {
    await page.goto(address);
    await expect(notice(page)).toBeVisible();
  }
  await theirs.goto("/work-my");
  await expect(theirs.getByRole("heading", { name: "My Work" }).first()).toBeVisible();
  await expect(notice(theirs)).toHaveCount(0);

  // The page looks by itself while it is on.
  await end();
  await expect(notice(page)).toHaveCount(0, { timeout: 25_000 });
  await sql("select app.job_work_timers()");
  await page.goto("/work-my");
  await expect(bar(page)).toContainText("Book two containers");
  await expect(bar(page)).not.toContainText("Private time");
  await line(page, "Check the rates").getByRole("button", { name: "Start" }).click();
  await toast(page, "Stopped P001-TSK-001 and started P001-TSK-002");
  await bar(page).getByRole("button", { name: "Stop", exact: true }).click();
  expect((await request.get("/api/private-time")).status()).toBe(401);
});

test("the notice goes when nobody knows any more whether Private time is on", async ({ browser }) => {
  const { employee, begin } = await withDevice(browser);
  await begin();
  const page = await as(browser, employee, "/me-profile");
  await expect(notice(page)).toBeVisible();
  // The device hasn't been heard of for some minutes: it may record again.
  await sql("update public.devices set last_seen_at = now() - interval '3 minutes' where person_id = $1", [
    employee.id,
  ]);
  await comeBack(page);
  await expect(notice(page)).toHaveCount(0);
  await sql("update public.devices set last_seen_at = now() where person_id = $1", [employee.id]);
  await comeBack(page);
  await expect(notice(page)).toBeVisible();
});

test("a slow old answer doesn't bring the notice back", async ({ browser }) => {
  const { employee, begin, end } = await withDevice(browser);
  await begin();
  const page = await as(browser, employee, "/me-profile");
  await expect(notice(page)).toBeVisible();
  // The first question is answered while it is on, and that answer arrives only after the next one.
  let arrive = () => {};
  const late = new Promise<void>((resolve) => (arrive = resolve));
  let asked = 0;
  await page.route("**/api/private-time", async (route) => {
    asked++;
    if (asked > 1) return route.continue();
    const old = await route.fetch();
    await late;
    await route.fulfill({ response: old });
  });
  const first = page.waitForRequest("**/api/private-time");
  await comeBack(page);
  await first;
  await expect.poll(() => asked).toBeGreaterThan(0);
  await page.waitForTimeout(1_000);
  await end();
  await comeBack(page);
  await expect(notice(page)).toHaveCount(0);
  const old = page.waitForResponse("**/api/private-time");
  arrive();
  await old;
  await page.waitForTimeout(500);
  await expect(notice(page)).toHaveCount(0);
});
