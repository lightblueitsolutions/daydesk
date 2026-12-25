import { expect, test, type Page } from "./test";
import readExcelFile from "read-excel-file/node";
import { fetched } from "./downloads";
import { expectEasyToUse } from "./easy-to-use";
import { newDevice } from "./made-up-device";
import { as, newProject, newTask, office, press, toast } from "./office";
import { box, sql } from "./people";
import { timed, used } from "./worked";
import { menuGroup, menuLink } from "./menu";

const line = (page: Page, words: string | RegExp) => page.locator("main tr").filter({ visible: true, hasText: words });
const panel = (page: Page, title: string) =>
  page.locator("section", { has: page.getByRole("heading", { name: title, exact: true }) }).filter({ visible: true });
const show = (page: Page, what: string) =>
  page.getByRole("group", { name: "Show" }).getByRole("button", { name: what });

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
  await expect(page.getByText("Check not available: no device assigned.")).toBeVisible();
  const device = await newDevice(customer, employee);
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

  await used(customer, employee, device, [
    ["chess.example", 5],
    ["Tally Prime", 30],
    ["shop.example", 4],
  ]);
  await timed("P001-TSK-001", employee, 39);
  await timed("P001-TSK-002", employee, 600, "safety");
  await sql("select app.job_task_checks()");
  await page.reload();
  await expect(menuLink(page, "Task vs activity").locator(".m-count")).toHaveText("5");
  await expect(page.locator(".kpi").filter({ visible: true }).first()).toContainText("5");
  await expect(line(page, "P001-TSK-001")).toHaveCount(2);
  await expect(line(page, /P001-TSK-001.*chess/)).toContainText("10:00–10:39");
  await expect(line(page, /P001-TSK-001.*chess/)).toContainText("Not on any allowed list");
  await expectEasyToUse(page, "Task vs activity");

  await page.getByRole("button", { name: "Accept once: chess.example, P001-TSK-001, Kiran Test" }).click();
  await toast(page, "Accepted for this time only · only this flag clears");
  await expect(line(page, /P001-TSK-001.*chess/)).toHaveCount(0);
  await expect(menuLink(page, "Task vs activity")).toContainText("4");
  await page.getByRole("button", { name: "Add to expected list: shop.example, P001-TSK-001, Kiran Test" }).click();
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
  const { name, file } = await fetched(page, "Download");
  expect(name).toMatch(/^task-vs-activity-\d{4}-\d\d-\d\d\.xlsx$/);
  const [{ data: rows } = { data: [] }] = await readExcelFile(file);
  const minutes = rows[0]!.indexOf("Minutes");
  expect(rows.slice(1).every((row) => typeof row[minutes] === "number")).toBe(true);
  expect(rows.flat()).toEqual(expect.arrayContaining(["Accepted once by Mira Test", "Tally Prime"]));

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
  await expect(theirs).toHaveURL(/work-my$/);
  await menuGroup(theirs, "Time").click();
  await expect(menuLink(theirs, "Timesheets")).toBeVisible();
  await expect(menuLink(theirs, "Task vs activity")).toHaveCount(0);
  expect((await theirs.request.get("/report/day-checks/download?format=xlsx")).status()).toBe(404);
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
