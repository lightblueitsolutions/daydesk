import { expect, test, type Page } from "./test";
import { expectEasyToUse } from "./easy-to-use";
import { as, newProject, newTask, office, press, toast, type Added } from "./office";
import { box, sql } from "./people";

const bar = (page: Page) => page.locator(".runbar").filter({ visible: true });
const line = (page: Page, title: string) => page.locator("main tr").filter({ visible: true, hasText: title });
const danger = (page: Page) => page.locator(".ban.danger").filter({ visible: true });

/** As if the timer had been started some minutes earlier. */
async function longAgo(person: Added, minutes: number) {
  await sql(
    `with entry as (
       update public.timer_entries set started_at = started_at - $2 * interval '1 minute', checked_at = null
       where person_id = $1 and state <> 'stopped' returning id)
     update public.timer_segments s set from_at = from_at - $2 * interval '1 minute' from entry
     where s.timer_entry_id = entry.id`,
    [person.id, minutes],
  );
}

/** An office where the employee has two tasks. */
async function withTasks(browser: Parameters<typeof as>[0]) {
  const all = await office();
  const page = await as(browser, all.manager, "/work-projects");
  await newProject(page, "Container booking");
  await newTask(page, "Book two containers", "Kiran Test");
  await newTask(page, "Check the rates", "Kiran Test");
  return { ...all, page };
}

test("a person times one task at a time, on every page and in every tab", async ({ browser }) => {
  const { employee } = await withTasks(browser);
  const page = await as(browser, employee, "/work-my");
  await expect(bar(page)).toHaveCount(0);
  await expect(page.getByText("No task time today.")).toBeVisible();

  await line(page, "Book two containers").getByRole("button", { name: "Start" }).click();
  await toast(page, "Timer started on P001-TSK-001");
  await expect(bar(page)).toContainText("P001-TSK-001 Book two containers · Container booking");
  await expect(bar(page)).toContainText("safety stop after 10h");
  await expect(bar(page).locator(".tm")).toHaveText(/^00:00:0[1-9]$/);
  await expect(line(page, "Book two containers")).toContainText("In progress");
  await expectEasyToUse(page, "My Work with a timer");

  // It goes on without this page, and is right again on any other.
  await longAgo(employee, 93);
  await page.goto("/work-projects");
  await expect(bar(page).locator(".tm")).toHaveText(/^01:33:/);
  // Moving on inside the site doesn't set the clock back.
  await expect(bar(page).locator(".tm")).toHaveText(/^01:33:(0[4-9]|[1-5]\d)$/);
  await page.locator(".tree").getByRole("link", { name: "All tasks" }).click();
  await page.waitForURL("**/work-tasks");
  const clocks = () =>
    page.evaluate(() => {
      const seconds = (time: Element) => time.textContent!.split(":").reduce((sum, part) => sum * 60 + Number(part), 0);
      const [bar] = [...document.querySelectorAll(".runbar .tm")].filter((one) => one.checkVisibility());
      return bar ? Math.abs(seconds(bar) - seconds(document.querySelector(".tmr > span")!)) : 99;
    });
  await expect.poll(clocks, { intervals: [50] }).toBeLessThan(2);
  for (let look = 0; look < 5; look++) expect(await clocks()).toBeLessThan(2);
  await page.goto("/me-profile");
  await expect(bar(page)).toHaveCount(0);
  await expect(page.locator(".topbar .tmr")).toContainText("01:33:");

  // The other task takes over.
  await page.goto("/task-P001-TSK-002");
  await press(page, "Start");
  await toast(page, "Stopped P001-TSK-001 and started P001-TSK-002");
  await expect(bar(page)).toContainText("Check the rates");
  await expect(
    page.locator(".page-head").filter({ visible: true }).getByRole("button", { name: "Pause" }),
  ).toBeVisible();
  await page.goto("/work-my");
  await expect(line(page, "Book two containers").first()).toContainText("1h 33m");
  const today = page.locator(".card").filter({ visible: true, hasText: "Today's task time" });
  // Before 1:33 at night a part of it was yesterday, and today's list begins at midnight.
  const [hour, minute] = new Date().toLocaleTimeString("en-GB", { timeZone: "Asia/Kolkata" }).split(":").map(Number);
  await expect(today).toContainText(hour! * 60 + minute! > 93 ? "1h 33m" : /00:00\S*P001-TSK-001/);

  // Pausing in another tab shows here when the person comes back.
  const other = await page.context().newPage();
  await other.goto("/work-tasks");
  // Once the clock moves, the page listens to clicks.
  const first = await bar(other).locator(".tm").textContent();
  await expect(bar(other).locator(".tm")).not.toHaveText(first!);
  await bar(other).getByRole("button", { name: "Pause" }).click();
  await toast(other, /^Timer paused\./);
  const asked = page.waitForResponse("**/api/timer");
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await asked;
  await expect(bar(page).getByRole("button", { name: "Resume" })).toBeVisible();
  await longAgo(employee, 30);
  await page.reload();
  await page.locator(".topbar .tmr").click();
  await toast(page, "Timer resumed");
  await bar(page).getByRole("button", { name: "Stop" }).click();
  await toast(page, /^Timer stopped · \d+m added to P001-TSK-002$/);
  await expect(bar(page)).toHaveCount(0);
  await expect(page.locator(".topbar .tmr")).toHaveCount(0);

  // Finishing a task ends its timer too.
  await page.goto("/task-P001-TSK-002");
  await press(page, "Start");
  await expect(bar(page)).toBeVisible();
  await press(page, "Complete");
  await toast(page, "P001-TSK-002 completed");
  await expect(bar(page)).toHaveCount(0);
});

test("without the internet it says why the timer didn't start", async ({ browser }) => {
  const { employee } = await withTasks(browser);
  const page = await as(browser, employee, "/work-my");
  await page.context().setOffline(true);
  await line(page, "Book two containers").getByRole("button", { name: "Start" }).click();
  await toast(page, "Couldn't start the timer. Check your connection.");
  await page.context().setOffline(false);
  await expect(bar(page)).toHaveCount(0);
});

test("a forgotten timer stops by itself, and the manager puts the time right", async ({ browser, request }) => {
  const { employee, page: theirs } = await withTasks(browser);
  const page = await as(browser, employee, "/work-my");
  await line(page, "Book two containers").getByRole("button", { name: "Start" }).click();
  await toast(page, "Timer started on P001-TSK-001");
  await longAgo(employee, 12 * 60);
  await sql("select app.job_work_timers()");
  await page.goto("/work-my");
  const words = "Your timer on P001-TSK-001 stopped automatically after 10 hours.";
  await expect(danger(page)).toContainText(words);
  await expect(bar(page)).toHaveCount(0);
  await expectEasyToUse(page, "My Work after a safety stop");
  await press(page, "Got it");
  await expect(danger(page)).toHaveCount(0);
  await page.reload();
  await expect(line(page, "Book two containers").first()).toContainText("10h 00m");
  await expect(danger(page)).toHaveCount(0);

  // On the task it still stands. The person can't change their own time.
  await page.goto("/task-P001-TSK-001");
  await expect(danger(page)).toContainText(words);
  await expect(page.getByRole("button", { name: "Edit time with reason" })).toHaveCount(0);
  await page.getByRole("tab", { name: "Time" }).click();
  await expect(line(page, "Kiran Test").getByRole("button")).toHaveCount(0);

  await theirs.goto("/task-P001-TSK-001");
  await expect(danger(theirs)).toContainText("Stopped automatically after 10 hours on");
  await theirs.getByRole("tab", { name: "Time" }).click();
  await expect(line(theirs, "Kiran Test")).toContainText("Stopped automatically");
  await press(theirs, "Edit time with reason");
  await expectEasyToUse(theirs, "Edit tracked time");
  const typed = box(theirs, "Correct time");
  await expect(typed).toHaveValue("10h 00m");
  await typed.fill("a while");
  await press(theirs, "Save");
  await expect(theirs.getByText("Enter a time such as 7h 30m.")).toBeVisible();
  await typed.fill("7h 30m");
  await press(theirs, "Save");
  await expect(theirs.getByText("A reason is required.")).toBeVisible();
  await box(theirs, "Reason (logged)").fill("Went home at five");
  await press(theirs, "Save");
  await toast(theirs, "Time corrected · reason logged");
  await expect(danger(theirs)).toHaveCount(0);
  await expect(line(theirs, "Kiran Test")).toContainText("7h 30m");
  await expect(line(theirs, "Kiran Test")).toContainText("Went home at five");
  // A mistake in that can be put right from the list.
  await line(theirs, "Kiran Test").getByRole("button", { name: /^Edit/ }).click();
  await expect(box(theirs, "Correct time")).toHaveValue("7h 30m");
  await box(theirs, "Correct time").fill("7h 15m");
  await box(theirs, "Reason (logged)").fill("Went home at a quarter to five");
  await press(theirs, "Save");
  await expect(line(theirs, "Kiran Test")).toContainText("7h 15m");
  expect((await request.get("/api/timer")).status()).toBe(401);
});

test("a manager says whether timers pause while the device is idle, and Background mode never reads of it", async ({
  browser,
}) => {
  const { employee, page } = await withTasks(browser);
  await sql("update public.users set is_monitored = true, mode_override = 'background' where id = $1", [employee.id]);
  await page.goto("/project-P001");
  const choice = (name: string) => page.locator(".seg").filter({ visible: true }).getByRole("button", { name });
  await expect(choice("Company default")).toHaveAttribute("aria-pressed", "true");
  await choice("Don't pause").click();
  await toast(page, "Idle rule saved for P001");
  await expect(choice("Don't pause")).toHaveAttribute("aria-pressed", "true");
  await page.goto("/task-P001-TSK-001");
  await expect(choice("From project")).toHaveAttribute("aria-pressed", "true");
  await choice("Pause when idle").click();
  await toast(page, "Saved for this task");

  const theirs = await as(browser, employee, "/work-my");
  await line(theirs, "Book two containers").getByRole("button", { name: "Start" }).click();
  await expect(bar(theirs)).toContainText("safety stop after 10h");
  await bar(theirs).getByRole("button", { name: "Pause" }).click();
  await toast(theirs, "Timer paused");
  await expect(theirs.locator("body")).not.toContainText(/idle|monitoring|productivity|tracked/i);
  for (const address of ["/task-P001-TSK-001", "/project-P001"]) {
    await theirs.goto(address);
    await expect(bar(theirs)).toBeVisible();
    if (address.startsWith("/task"))
      for (const tab of ["Time", "History"]) await theirs.getByRole("tab", { name: new RegExp(`^${tab}`) }).click();
    await expect(theirs.locator("body")).not.toContainText(/idle|monitoring|productivity|tracked/i);
  }
});
