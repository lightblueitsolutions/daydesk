import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import { expectEasyToUse } from "./easy-to-use";
import { at, newPc } from "./made-up-pc";
import { as, newProject, newTask, office, press, toast, type Added } from "./office";
import { box, sql } from "./people";

const line = (page: Page, words: string | RegExp) => page.locator("main tr").filter({ visible: true, hasText: words });
const panel = (page: Page, title: string) =>
  page.locator("section", { has: page.getByRole("heading", { name: title, exact: true }) }).filter({ visible: true });
const show = (page: Page, what: string) =>
  page.getByRole("group", { name: "Show" }).getByRole("button", { name: what });
const after = (time: string, minutes: number) => new Date(Date.parse(at(time)) + minutes * 60_000).toISOString();

/** Yesterday the person used these for so many minutes, one after the other, from ten o'clock on. */
async function used(
  customer: { id: string },
  person: Added,
  pc: { id: string },
  what: [name: string, lasts: number][],
) {
  let begins = 0;
  for (const [name, lasts] of what) {
    const isSite = name.includes(".");
    const when = [after("10:00", begins), after("10:00", (begins += lasts))];
    await sql(
      `insert into public.activity_minutes (entity_id, pc_id, person_id, location_id, area_id, minute_at, state, keys)
       select p.entity_id, p.id, $2, p.location_id, p.area_id, m, 'active', 20 from public.pcs p,
         generate_series($3::timestamptz, $4::timestamptz - interval '1 minute', '1 minute') m where p.id = $1`,
      [pc.id, person.id, ...when],
    );
    await sql(
      `insert into public.app_usage (entity_id, pc_id, person_id, location_id, area_id, started_at, ended_at, id, app_name, site_host)
       select p.entity_id, p.id, $2, p.location_id, p.area_id, $3, $4, gen_random_uuid(), $5, $6 from public.pcs p where p.id = $1`,
      [pc.id, person.id, ...when, isSite ? "Google Chrome" : name, isSite ? name : null],
    );
  }
}

/** Yesterday the person's timer ran on the task from ten o'clock on. */
async function timed(code: string, person: Added, minutes: number, reason = "person") {
  await sql(
    `with entry as (
       insert into public.timer_entries (entity_id, task_id, person_id, started_at, ended_at, state, stop_reason, safety_hours)
         select t.entity_id, t.id, $2, $3, $4, 'stopped', $5::text, case $5::text when 'safety' then 10 end from public.tasks t
         where t.code = $1 and t.entity_id = (select entity_id from public.users where id = $2)
         returning *)
     insert into public.timer_segments (entity_id, timer_entry_id, from_at, to_at, kind)
       select entity_id, id, started_at, ended_at, 'work' from entry`,
    [code, person.id, at("10:00"), after("10:00", minutes), reason],
  );
}

test("a Manager says what is expected, and decides about what was flagged", async ({ browser }) => {
  const { customer, admin, manager, employee } = await office();
  const page = await as(browser, manager, "/work-projects");
  await newProject(page, "Container booking");
  await expect(panel(page, "Expected apps and websites")).toContainText("No expected list");
  await press(page, "Edit Expected apps and websites");
  await box(page, "One per line").fill("Tally Prime\n\nhttps://www.gst.gov.in/login\nTally Prime");
  await press(page, "Save");
  await toast(page, "Expected list saved");
  await expect(panel(page, "Expected apps and websites").locator(".tag")).toHaveText(["Tally Prime", "gst.gov.in"]);
  await newTask(page, "Book two containers", "Kiran Test");
  await newTask(page, "Check the rates", "Kiran Test");

  await page.goto("/task-P001-TSK-001");
  const onTask = panel(page, "Expected apps and websites");
  await expect(onTask).toContainText("This task adds: —");
  await press(page, "Add to Expected apps and websites");
  await box(page, "App or website").fill("Paint");
  await press(page, "Save");
  await toast(page, "Added to this task's expected list");
  await expect(onTask.locator(".tag.accent")).toHaveText(["Paint"]);
  await press(page, "Remove Paint");
  await toast(page, "Paint removed");
  await expect(onTask.locator(".tag.accent")).toHaveCount(0);

  await page.goto("/work-check");
  await expect(page.getByText("Check not available: no PC assigned.")).toBeVisible();
  const pc = await newPc(customer, employee);
  await page.reload();
  await expect(page.getByText("No flags. Everything matched the expected lists.")).toBeVisible();
  await expectEasyToUse(page, "Task vs activity without flags");

  await timed("P001-TSK-002", employee, 1);
  await sql("delete from public.expected_apps where entity_id = $1", [customer.id]);
  await page.reload();
  await expect(page.getByText("No expected list: 1 task timed on this day had none")).toBeVisible();
  await sql("delete from public.timer_segments where entity_id = $1", [customer.id]);
  await sql("delete from public.timer_entries where entity_id = $1", [customer.id]);
  await page.goto("/project-P001");
  await press(page, "Edit Expected apps and websites");
  await box(page, "One per line").fill("Tally Prime");
  await press(page, "Save");
  await toast(page, "Expected list saved");
  await page.goto("/work-check");

  await used(customer, employee, pc, [
    ["chess.example", 5],
    ["Tally Prime", 30],
    ["shop.example", 4],
  ]);
  await timed("P001-TSK-001", employee, 39);
  await timed("P001-TSK-002", employee, 600, "safety");
  await sql("select app.job_task_checks()");
  await page.reload();
  const menu = page.locator(".tree").getByRole("link", { name: "Task vs activity" });
  await expect(menu).toContainText("5");
  await expect(page.locator(".kpi").filter({ visible: true }).first()).toContainText("5");
  await expect(line(page, "P001-TSK-001")).toHaveCount(2);
  await expect(line(page, /P001-TSK-001.*chess/)).toContainText("10:00–10:39");
  await expect(line(page, /P001-TSK-001.*chess/)).toContainText("Not on any allowed list");
  await expectEasyToUse(page, "Task vs activity");

  await page.getByRole("button", { name: "Accept once: chess.example, Kiran Test" }).first().click();
  await toast(page, "Accepted for this time only · only this flag clears");
  await expect(line(page, /P001-TSK-001.*chess/)).toHaveCount(0);
  await expect(menu).toContainText("4");
  await page.getByRole("button", { name: "Add to expected list: shop.example, Kiran Test" }).first().click();
  await toast(page, "shop.example added to P001-TSK-001's expected list");
  await line(page, "Stopped automatically").getByRole("button", { name: "Edit time with reason" }).click();
  await box(page, "Correct time").fill("39m");
  await box(page, "Reason (logged)").fill("Forgot to stop it");
  await press(page, "Save");
  await toast(page, "Time corrected · reason logged");
  await expect(line(page, "Stopped automatically")).toHaveCount(0);

  await show(page, "Accepted").click();
  await expect(page).toHaveURL(/day=\d{4}-\d\d-\d\d&show=accepted$/);
  await expect(line(page, "chess.example")).toContainText("accepted");
  await show(page, "All").click();
  await expect(line(page, "Tally Prime").first()).toContainText("On the expected list");
  const [file] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("link", { name: "Download" }).filter({ visible: true }).click(),
  ]);
  expect(file.suggestedFilename()).toMatch(/^task-vs-activity-\d{4}-\d\d-\d\d\.csv$/);
  const rows = await readFile(await file.path(), "utf8");
  expect(rows).toContain("Accepted once by Mira Test");
  expect(rows).toContain("Tally Prime");

  // A Manager sets limits for tasks, an Admin also for teams and people.
  await press(page, "Change limits");
  await expect(box(page, "For a")).toHaveCount(0);
  await box(page, "Task").selectOption({ label: "P001-TSK-002 Check the rates" });
  await box(page, "Short limit, in minutes").fill("20");
  await press(page, "Save");
  await toast(page, "Limits saved for P001-TSK-002 Check the rates");
  await sql(
    "delete from app.checked_timers where timer_id in (select id from public.timer_entries where person_id = $1)",
    [employee.id],
  );
  await sql("select app.job_task_checks()");
  await page.goto("/work-check");
  await expect(page.getByText("No open flags.")).toBeVisible();

  await page.goto("/task-P001-TSK-001");
  await expect(panel(page, "Expected apps and websites").locator(".tag.accent")).toHaveText(["shop.example"]);
  await page.getByRole("tab", { name: "Time" }).click();
  await expect(
    panel(page, "Task-vs-activity flags").locator(".li", { hasText: "chess.example · 5 min" }),
  ).toContainText("on no allowed list");

  const theirs = await as(browser, admin, "/work-check");
  await press(theirs, "Change limits");
  await box(theirs, "For a").selectOption({ label: "Person" });
  await box(theirs, "Person").selectOption({ label: "Kiran Test" });
  await box(theirs, "Long limit, in minutes").fill("0");
  // The browser itself would refuse it first.
  await theirs.locator(".ov.on form").evaluate((form: HTMLFormElement) => (form.noValidate = true));
  await press(theirs, "Save");
  await expect(theirs.getByText("Enter 1 to 120 minutes, or nothing.")).toBeVisible();
  await box(theirs, "Long limit, in minutes").fill("25");
  await press(theirs, "Save");
  await toast(theirs, "Limits saved for Kiran Test");
});

test("an Employee sees nothing of the check, and someone who may only look changes nothing", async ({ browser }) => {
  const { manager, employee, viewer } = await office();
  const page = await as(browser, manager, "/work-projects");
  await newProject(page, "Container booking");
  await newTask(page, "Book two containers", "Kiran Test");
  await timed("P001-TSK-001", employee, 600, "safety");

  const theirs = await as(browser, employee, "/work-check");
  await expect(theirs.getByText("Employees never see monitoring-based check results.")).toBeVisible();
  await expect(theirs.locator(".tree")).not.toContainText("Task vs activity");
  expect((await theirs.request.get("/work-check/download")).status()).toBe(404);
  await theirs.goto("/task-P001-TSK-001");
  await expect(theirs.getByRole("heading", { name: "Book two containers" })).toBeVisible();
  await expect(theirs.getByRole("heading", { name: "Expected apps and websites" })).toHaveCount(0);
  await theirs.goto("/project-P001");
  await expect(theirs.getByRole("heading", { name: "Expected apps and websites" })).toHaveCount(0);

  await sql(
    `with scope as (insert into public.scope_sets (entity_id) select entity_id from public.users where id = $1 returning *),
       everyone as (insert into public.scope_items (entity_id, scope_set_id, side, kind) select entity_id, id, 'include', 'all' from scope)
     update public.users set scope_set_id = (select id from scope) where id = $1`,
    [viewer.id],
  );
  const reads = await as(browser, viewer, "/work-check");
  await expect(line(reads, "Stopped automatically")).toContainText("open");
  await expect(line(reads, "Stopped automatically").getByRole("button")).toHaveCount(0);
  await expect(reads.getByRole("button", { name: "Change limits" })).toHaveCount(0);
  await reads.goto("/project-P001");
  await expect(panel(reads, "Expected apps and websites")).toBeVisible();
  await expect(reads.getByRole("button", { name: "Edit Expected apps and websites" })).toHaveCount(0);
});
