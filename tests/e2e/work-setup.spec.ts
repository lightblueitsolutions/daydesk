import { expect, test, type Page } from "@playwright/test";
import { expectEasyToUse } from "./easy-to-use";
import { as, newProject, newTask, office, press, row, toast } from "./office";
import { box, sql } from "./people";

const line = (page: Page, words: string) => page.getByRole("row").filter({ hasText: words });
const dialog = (page: Page) => page.getByRole("dialog");
/** What a pop-up asks above another one. */
const question = (page: Page) => dialog(page).last();
const fact = (page: Page, name: string) =>
  page.locator(".kv dt", { hasText: name }).filter({ visible: true }).locator("xpath=following-sibling::dd[1]");

test("a project starts as a copy of a template, and later changes to the template leave it alone", async ({
  browser,
}) => {
  const { manager, employee } = await office();
  const page = await as(browser, manager, "/work-projects");
  await page.getByRole("link", { name: "From template" }).click();
  await expect(page).toHaveURL(/\/work-templates$/);
  await expect(page.locator("tbody tr")).toHaveCount(4);
  await expectEasyToUse(page, "Templates");

  await press(page, "New template");
  await box(page, "Template name").fill("Export order");
  await press(page, "Add a task");
  await press(page, "Save");
  await expect(dialog(page)).toContainText("Main, line 1: enter a title.");
  await page.getByLabel("Title, line 1 of Main", { exact: true }).fill("Book the vessel");
  await page.getByLabel("Hours, line 1 of Main").fill("1.5");
  await page.getByLabel("Due on day, line 1 of Main").fill("3");
  await press(page, "Add a task");
  await page.getByLabel("Title, line 2 of Main", { exact: true }).fill("Lock the booking number");
  await page.getByLabel("Type, line 2 of Main").selectOption("Subtask");
  await expectEasyToUse(page, "Template editor");
  await press(page, "Save");
  await toast(page, "Template saved");
  await expect(line(page, "Export order")).toContainText("TP-05");
  await expect(line(page, "Export order")).toContainText("Mira Test");

  await line(page, "Export order").getByRole("button", { name: "Use" }).click();
  await expect(box(page, "Template")).toHaveValue(/.+/);
  await expectEasyToUse(page, "New project from a template");
  await box(page, "Name").fill("Jeddah order");
  await box(page, "Start date").fill("2027-04-10");
  await box(page, "Start of first task (day offset)").fill("2");
  await press(page, "Create");
  await expect(page).toHaveURL(/\/project-P001$/);
  await expect(page.locator(".kcard")).toHaveCount(2);
  await expect(page.locator(".kcard").filter({ hasText: "Book the vessel" })).toContainText("15 Apr");

  await page.goto("/work-templates");
  await line(page, "Export order").getByRole("button", { name: "Edit" }).click();
  await page.getByLabel("Title, line 1 of Main", { exact: true }).fill("Something else");
  await press(page, "Save");
  await toast(page, "Template saved");
  await page.goto("/project-P001");
  await expect(page.locator(".kcard").filter({ hasText: "Book the vessel" })).toBeVisible();

  // The other way round: a template from what the project holds.
  await press(page, "Save as template");
  await box(page, "Template name").fill("From Jeddah");
  await press(page, "Save");
  await toast(page, "Template saved");
  await page.goto("/work-templates");
  await expect(line(page, "From Jeddah")).toContainText("TP-06");

  // An employee can look, and has no buttons to use or change them.
  const theirs = await as(browser, employee, "/work-projects");
  await theirs.getByRole("link", { name: "Templates" }).click();
  await expect(line(theirs, "From Jeddah")).toBeVisible();
  await expect(theirs.locator(".content").getByRole("button")).toHaveCount(0);
});

test("a task repeats, changes how, and stops", async ({ browser }) => {
  const { admin, employee } = await office();
  const page = await as(browser, admin, "/work-tasks");
  await newTask(page, "File the GST return", "Kiran Test");
  await page.goto("/work-recurring");
  await expect(page.getByText("Nothing here yet.")).toBeVisible();
  await press(page, "Make a task recurring");
  await box(page, "Repeats").selectOption("after_done");
  await box(page, "Days after completion").fill("0");
  await expectEasyToUse(page, "Make a task recurring");
  await press(page, "Save");
  await expect(dialog(page)).toContainText("Enter 1 to 365 days.");
  await box(page, "Days after completion").fill("10");
  await press(page, "Save");
  await toast(page, "Recurring · a new copy is made on schedule");
  await expect(line(page, "File the GST return")).toContainText("Every 10 days after completion");
  await expect(line(page, "File the GST return")).toContainText("After completion");
  // Nothing is left that could repeat.
  await expect(page.getByRole("button", { name: "Make a task recurring" })).toHaveCount(0);

  await line(page, "File the GST return").getByRole("button", { name: "Edit" }).click();
  await box(page, "Repeats").selectOption("monthly");
  await box(page, "Day of the month").fill("5");
  await press(page, "Save");
  await toast(page, "Saved");
  await expect(line(page, "File the GST return")).toContainText("Monthly, on day 5");
  await expectEasyToUse(page, "Recurring");

  const theirs = await as(browser, employee, "/task-TSK-0001");
  await expect(fact(theirs, "Recurring")).toHaveText("Monthly, on day 5");

  await line(page, "File the GST return").getByRole("button", { name: "Edit" }).click();
  await box(page, "Day of the month").fill("9");
  await press(page, "Stop repeating");
  // Whoever changes their mind finds what they typed.
  await question(page).getByRole("button", { name: "Cancel" }).click();
  await expect(box(page, "Day of the month")).toHaveValue("9");
  await press(page, "Stop repeating");
  await question(page).getByRole("button", { name: "Stop repeating" }).click();
  await toast(page, "No more copies");
  await expect(page.getByText("Nothing here yet.")).toBeVisible();
});

test("a task has a checklist, things it waits for, own fields and feedback", async ({ browser }) => {
  const { manager, admin } = await office();
  const setup = await as(browser, admin, "/work-fields");
  await expectEasyToUse(setup, "Fields");
  const add = (panel: string) =>
    setup.locator(".card").filter({ hasText: panel }).getByRole("button", { name: "Add", exact: true }).click();
  await add("Custom fields");
  await box(setup, "Name").fill("Port of loading");
  await box(setup, "Type").selectOption("choice");
  await press(setup, "Save");
  await expect(dialog(setup)).toContainText("Enter 1 to 100 different choices");
  await box(setup, "Choices").fill("Kochi\nMumbai\n");
  await press(setup, "Save");
  await toast(setup, "Custom field added");
  await expect(line(setup, "Port of loading")).toContainText("All projects");
  await add("Task types");
  await box(setup, "Name").fill("milestone");
  await press(setup, "Save");
  await expect(dialog(setup)).toContainText("This name is used already.");
  await box(setup, "Name").fill("Shipment");
  await press(setup, "Save");
  await toast(setup, "Task type added");
  await expect(row(setup, "Shipment")).toContainText("Added by");
  // The three that come with DayDesk have nothing to change.
  await expect(row(setup, "Milestone").getByRole("button")).toHaveCount(0);
  await add("Skills");
  await box(setup, "Name").fill("Tally");
  await press(setup, "Save");
  await toast(setup, "Skill added");
  await press(setup, "Edit Tally");
  await press(setup, "Remove");
  await question(setup).getByRole("button", { name: "Remove" }).click();
  await toast(setup, "Removed");
  await expect(setup.getByRole("button", { name: "Edit Tally" })).toHaveCount(0);

  const page = await as(browser, manager, "/work-projects");
  await newProject(page, "Container booking");
  await newTask(page, "Book two containers", "Kiran Test");
  await newTask(page, "Send the invoice", "Kiran Test");
  await page.goto("/task-P001-TSK-001");
  const item = page.getByLabel("New checklist item");
  await item.fill("Ask for the seal number");
  await item.press("Enter");
  await toast(page, "Item added");
  await page.getByRole("checkbox", { name: "Ask for the seal number" }).click();
  await toast(page, "Ticked");
  await expect(page.getByRole("checkbox", { name: "Ask for the seal number" })).toBeChecked();

  await press(page, "Add dependency");
  await box(page, "Blocked by").selectOption({ label: "P001-TSK-002 Send the invoice" });
  await press(page, "Save");
  await toast(page, "Dependency added");
  await expect(fact(page, "Blocked by")).toContainText("P001-TSK-002");

  await press(page, "Edit");
  await box(page, "Port of loading").selectOption("Kochi");
  await press(page, "Save");
  await toast(page, "Saved");
  await expect(fact(page, "Port of loading")).toHaveText("Kochi");

  await press(page, "Complete");
  await toast(page, "P001-TSK-001 completed");
  await press(page, "4");
  await toast(page, "Feedback saved: 4 of 5");
  await expect(page.getByRole("button", { name: "4", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expectEasyToUse(page, "One finished task");
  await page.getByRole("tab", { name: /^History/ }).click();
  for (const said of [
    'ticked "Ask for the seal number"',
    "made it wait for P001-TSK-002",
    "changed Port of loading — → Kochi",
    "gave it 4 of 5",
  ])
    await expect(row(page, said)).toBeVisible();

  await page.goto("/task-P001-TSK-002");
  await press(page, "Add dependency");
  await box(page, "Blocked by").selectOption({ label: "P001-TSK-001 Book two containers" });
  await press(page, "Save");
  await expect(dialog(page)).toContainText("This would make the task depend on itself.");

  // In use now, so it stays.
  await setup.reload();
  await press(setup, "Edit Port of loading");
  await press(setup, "Remove");
  await question(setup).getByRole("button", { name: "Remove" }).click();
  await expect(question(setup)).toContainText("This field is in use, so it can't be removed.");
});

test("what is archived comes back, and a project with logged time can't be deleted", async ({ browser }) => {
  const { customer, manager, employee, outsider } = await office();
  const page = await as(browser, manager, "/work-projects");
  await newProject(page, "Container booking");
  await newTask(page, "Book two containers", "Kiran Test");
  await press(page, "Archive");
  await dialog(page).getByRole("button", { name: "Archive" }).click();
  await toast(page, "Archived");

  await page.goto("/work-org");
  await expect(page.locator("ul.org")).toContainText("Mira Test");
  await expectEasyToUse(page, "Org chart and archive");
  // Someone outside it isn't told that it exists.
  const others = await as(browser, outsider, "/work-org");
  await expect(others.locator(".card").filter({ hasText: "Archive" })).toContainText("Nothing here yet.");
  // Someone with a task in it sees it, and can't bring it back.
  const theirs = await as(browser, employee, "/work-org");
  await expect(line(theirs, "P001 Container booking")).toBeVisible();
  await expect(theirs.getByRole("button", { name: "Restore" })).toHaveCount(0);
  await line(page, "P001 Container booking").getByRole("button", { name: "Restore" }).click();
  await toast(page, "Restored to active projects");
  await expect(line(page, "P001 Container booking")).toHaveCount(0);

  const remove = async () => {
    await page.goto("/project-P001");
    await press(page, "Archive");
    await press(page, "Delete");
    await question(page).getByRole("button", { name: "Delete" }).click();
  };
  await sql(
    `insert into public.timer_entries (entity_id, task_id, person_id, started_at, ended_at, state, stop_reason)
     select t.entity_id, t.id, t.assignee_id, now() - interval '1 hour', now(), 'stopped', 'person' from public.tasks t where t.entity_id = $1`,
    [customer.id],
  );
  await remove();
  await expect(question(page)).toContainText("This project has logged time. Archive it instead.");
  await sql("delete from public.timer_entries where entity_id = $1", [customer.id]);
  await remove();
  await toast(page, "Project deleted");
  await expect(page).toHaveURL(/\/work-projects$/);
  await expect(page.getByText("No projects yet. Create one.")).toBeVisible();
  await page.goto("/project-P001");
  await expect(page.getByRole("heading", { name: "Page not found" })).toBeVisible();
});
