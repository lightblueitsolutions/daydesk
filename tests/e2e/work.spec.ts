import { expect, test, type Browser, type Page } from "@playwright/test";
import { expectEasyToUse } from "./easy-to-use";
import { box, newCustomer, openAsDemoPerson, signIn, sql } from "./people";

type Added = Awaited<ReturnType<Awaited<ReturnType<typeof newCustomer>>["add"]>>;

/** Opens a page as one person, in a window of their own. */
async function as(browser: Browser, person: Added, address: string) {
  const page = await (await browser.newContext()).newPage();
  await signIn(page, person.username);
  await page.waitForURL(/me-profile/);
  await page.goto(address);
  return page;
}

/** A small office: an Admin, a Manager with one report, someone outside the team, and a person who may only look. */
async function office() {
  const customer = await newCustomer();
  const [admin, manager, employee, outsider, viewer] = [
    await customer.add("admin", { firstName: "Arun" }),
    await customer.add("manager", { firstName: "Mira" }),
    await customer.add("employee", { firstName: "Kiran" }),
    await customer.add("employee", { firstName: "Omana" }),
    await customer.add("view_only", { firstName: "Vimal" }),
  ];
  const [team] = await sql<{ id: string }>(
    "insert into public.teams (entity_id, name, manager_id) values ($1, 'Export desk', $2) returning id",
    [customer.id, manager.id],
  );
  await sql("insert into public.team_members (entity_id, team_id, user_id) values ($1, $2, $3)", [
    customer.id,
    team!.id,
    employee.id,
  ]);
  return { customer, admin, manager, employee, outsider, viewer };
}

const toast = (page: Page, words: string | RegExp) => expect(page.locator(".toast.on")).toHaveText(words);
const press = (page: Page, name: string) => page.getByRole("button", { name, exact: true }).click();
const row = (page: Page, words: string | RegExp) => page.locator(".li").filter({ hasText: words });
// The task that was open before is still on the page, out of sight.
const fields = (page: Page) => page.locator(".kv").filter({ visible: true });
const task = (page: Page, tab: string) => page.getByRole("tab", { name: new RegExp(`^${tab}`) }).click();

async function newProject(page: Page, name: string) {
  await page.goto("/work-projects");
  await page.getByRole("button", { name: "New project" }).first().click();
  await box(page, "Name").fill(name);
  await box(page, "Team").selectOption({ label: "Export desk" });
  await press(page, "Create");
  await page.waitForURL(/\/project-/);
}

async function newTask(page: Page, title: string, person: string) {
  await page
    .getByRole("button", { name: /^(New|Add|Add a) task$/ })
    .first()
    .click();
  await box(page, "Title").fill(title);
  await box(page, "Assignee").selectOption({ label: person });
  await press(page, "Create task");
  await expect(row(page, title)).toContainText(person);
}

/** Opens a task from the list that is on the page. */
async function openTask(page: Page, title: string) {
  await page.getByRole("link", { name: title }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(title);
}

test("a manager gives work out, and the person hears of it and finishes it", async ({ browser }) => {
  const { manager, employee, outsider } = await office();
  const page = await as(browser, manager, "/work-projects");
  await expect(page.getByText("No projects yet. Create one.")).toBeVisible();
  await expectEasyToUse(page, "Projects, empty");

  await newProject(page, "Container booking");
  await expect(page).toHaveURL(/\/project-P001$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Container booking");
  await expect(page.getByText("This project has no tasks yet.")).toBeVisible();
  await newTask(page, "Book two containers", "Kiran Test");
  await toast(page, "P001-TSK-001 created · Kiran Test is notified");
  await expect(row(page, "Book two containers")).toContainText("P001-TSK-001 · Kiran Test · To do");
  // The menu knows the new project at once.
  await expect(page.locator(".tree").getByRole("link", { name: "P001 Container booking" })).toBeVisible();

  const theirs = await as(browser, employee, "/me-profile");
  await theirs.getByRole("button", { name: "Notifications, 1 new" }).click();
  await theirs.getByRole("link", { name: "Task assigned: P001-TSK-001" }).click();
  await expect(theirs).toHaveURL(/\/task-P001-TSK-001$/);
  await expect(theirs.getByRole("heading", { level: 1 })).toHaveText("Book two containers");
  await theirs.reload();
  await expect(theirs.getByRole("button", { name: "Notifications", exact: true })).toBeVisible();
  await expectEasyToUse(theirs, "One task");

  await theirs.getByLabel("Status", { exact: true }).selectOption("In progress");
  await toast(theirs, "P001-TSK-001 → In progress");
  await press(theirs, "Complete");
  await toast(theirs, "P001-TSK-001 completed");
  await expect(theirs.locator(".page-head .badge")).toHaveText("Done");
  await task(theirs, "History");
  await expect(row(theirs, "changed status To do → In progress")).toContainText("Kiran Test");
  await expect(row(theirs, "created the task")).toContainText("Mira Test");

  // Someone outside sees neither, and isn't told that they exist.
  const others = await as(browser, outsider, "/task-P001-TSK-001");
  await expect(others.getByRole("heading", { name: "Page not found" })).toBeVisible();
  await others.goto("/project-P001");
  await expect(others.getByRole("heading", { name: "Page not found" })).toBeVisible();
  await others.goto("/work-tasks");
  await expect(others.getByText("No tasks yet.")).toBeVisible();
});

test("a comment tells the person it names", async ({ browser }) => {
  const { manager, employee } = await office();
  const page = await as(browser, manager, "/work-projects");
  await newProject(page, "Container booking");
  await newTask(page, "Book two containers", "Kiran Test");
  await openTask(page, "Book two containers");
  await task(page, "Comments");
  const words = page.getByLabel("Comment", { exact: true }).and(page.locator("textarea"));
  await press(page, "Comment");
  await toast(page, "Write something first");
  await words.pressSequentially("Please check the rates, @Ki");
  await page.getByRole("option", { name: /Kiran Test/ }).click();
  await expect(words).toHaveValue("Please check the rates, @Kiran ");
  await words.pressSequentially("<b>today</b>");
  await press(page, "Comment");
  await toast(page, "Comment posted · mentioned people are notified");
  await expect(words).toHaveValue("");
  await expect(row(page, "Please check the rates, @Kiran <b>today</b>")).toContainText("Mira Test");

  const theirs = await as(browser, employee, "/work-tasks");
  await theirs.getByRole("button", { name: "Notifications, 2 new" }).click();
  await expect(row(theirs, "@mention on P001-TSK-001")).toContainText('Mira Test: "Please check the rates');
});

test("a task's fields, subtasks and parent can be changed", async ({ browser }) => {
  const { manager } = await office();
  const page = await as(browser, manager, "/work-projects");
  await newProject(page, "Container booking");
  await newTask(page, "Book two containers", "Kiran Test");
  await newTask(page, "Share the booking copy", "Kiran Test");
  await openTask(page, "Book two containers");

  await press(page, "Edit");
  await box(page, "Title").fill("");
  await press(page, "Save");
  await expect(page.getByText("Enter a title of up to 200 letters.")).toBeVisible();
  await box(page, "Title").fill("Book three containers");
  await box(page, "Description").fill("Two lines have space.");
  await box(page, "Labels").fill("export, urgent buyer");
  await box(page, "Start").fill("2027-03-10");
  await box(page, "Due").fill("2027-03-05");
  await press(page, "Save");
  await expect(page.getByText("The due date is before the start.")).toBeVisible();
  await box(page, "Due").fill("2027-03-12");
  await box(page, "Estimate (hours)").fill("1.5");
  await press(page, "Save");
  await toast(page, "Saved");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Book three containers");
  await expect(fields(page)).toContainText("urgent buyer");
  await expect(fields(page)).toContainText("12 Mar");
  await expect(page.getByText("Two lines have space.")).toBeVisible();

  await page.getByLabel("New subtask").fill("Ask the second line");
  await press(page, "Add");
  await toast(page, "Subtask added");
  await page.getByRole("checkbox", { name: "Ask the second line" }).click();
  await expect(page.getByRole("checkbox", { name: "Ask the second line" })).toBeChecked();
  await page.getByRole("link", { name: "Ask the second line" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Ask the second line");
  await expect(fields(page)).toContainText("Subtask");
  await expect(fields(page).getByRole("link", { name: "P001-TSK-001" })).toBeVisible();

  await page.goto("/task-P001-TSK-002");
  await press(page, "Set parent");
  await box(page, "Parent task").selectOption({ label: "P001-TSK-001 Book three containers" });
  await press(page, "Save");
  await toast(page, "Parent set · this task is now a subtask");
  await press(page, "Watch");
  await expect(page.getByRole("button", { name: "Unwatch" })).toBeVisible();
});

test("a file goes with a task, up to 25 MB", async ({ browser }) => {
  const { admin, outsider } = await office();
  const page = await as(browser, admin, "/work-tasks");
  await newTask(page, "Renew the internet plan", "Arun Test");
  await openTask(page, "Renew the internet plan");
  await expect(page).toHaveURL(/\/task-TSK-0001$/);
  const file = page.getByLabel("Attach a file");
  await file.setInputFiles({ name: "Offer & prices.txt", mimeType: "text/plain", buffer: Buffer.from("hello there") });
  await toast(page, "Attached Offer & prices.txt");
  await expect(row(page, "Offer & prices.txt")).toContainText("1 KB · uploaded by Arun Test");
  const arriving = page.waitForEvent("download");
  await row(page, "Offer & prices.txt").click();
  const arrived = await arriving;
  expect(arrived.suggestedFilename()).toBe("Offer & prices.txt");

  await file.evaluate((input: HTMLInputElement) => {
    const files = new DataTransfer();
    files.items.add(new File([new Uint8Array(26_214_401)], "too big.zip"));
    input.files = files.files;
    input.dispatchEvent(new Event("change", { bubbles: true }));
  });
  await toast(page, "File too large. Maximum 25 MB.");

  const others = await as(browser, outsider, "/task-TSK-0001");
  await expect(others.getByRole("heading", { name: "Page not found" })).toBeVisible();
});

test("a project is changed, archived and brought back", async ({ browser }) => {
  const { manager, viewer } = await office();
  const page = await as(browser, manager, "/work-projects");
  await newProject(page, "Container booking");
  await press(page, "Edit");
  await box(page, "Status").selectOption("On hold");
  await press(page, "Add a board");
  await page.getByLabel("Board 2", { exact: true }).fill("Main");
  await press(page, "Save");
  await expect(page.getByText("Two boards have the same name.")).toBeVisible();
  await page.getByLabel("Board 2", { exact: true }).fill("Payment");
  await press(page, "Save");
  await toast(page, "Saved");
  await page.getByRole("tab", { name: "Payment board" }).click();
  await expect(page).toHaveURL(/board=/);
  await newTask(page, "Collect the advance", "Kiran Test");
  await expect(row(page, "Collect the advance")).toBeVisible();

  await page.goto("/work-projects");
  await expect(page.locator("tbody tr")).toContainText("On hold");
  await page.locator("tbody a").first().click();
  await press(page, "Archive");
  await page.getByRole("dialog").getByRole("button", { name: "Archive" }).click();
  await toast(page, "Archived");
  await expect(page.getByText("This project is archived.")).toBeVisible();
  await page.goto("/work-projects");
  await expect(page.getByText("No projects yet. Create one.")).toBeVisible();
  await page.goto("/project-P001");
  await press(page, "Restore");
  await toast(page, "Brought back");

  // A person who may only look finds nothing to press.
  const theirs = await as(browser, viewer, "/work-tasks");
  await expect(theirs.getByRole("button", { name: /task/i })).toHaveCount(0);
});

test("the quick filters and the pages keep their place in the address", async ({ page }) => {
  await openAsDemoPerson(page, "arjun.m", "/work-tasks");
  await expect(page.locator(".li")).toHaveCount(50);
  await page.getByRole("link", { name: "Next" }).click();
  await expect(page).toHaveURL(/page=2/);
  await page.getByRole("button", { name: "Overdue" }).click();
  await expect(page).toHaveURL(/show=overdue$/);
  await page.getByRole("button", { name: "Assigned to me" }).click();
  await expect(page.getByText("No tasks match.")).toBeVisible();
  await page.goto("/project-p001");
  await expect(page.getByRole("tab", { name: "Booking board" })).toHaveAttribute("aria-selected", "true");
  await expect(page.locator(".rail a.on")).toHaveText("Work");
});

test("without a Work login there is no Work", async ({ browser }) => {
  const { customer, admin, employee } = await office();
  await sql("update public.users set has_work_login = false where id = $1", [employee.id]);
  const page = await as(browser, employee, "/work-projects");
  await expect(page.getByRole("heading", { name: "Page not found" })).toBeVisible();
  await expect(page.locator(".tree").getByRole("link", { name: "Projects" })).toHaveCount(0);
  expect(customer.id && admin.id).toBeTruthy();
});

test("a company's own words show in Work", async ({ browser }) => {
  const { customer, admin } = await office();
  await sql(
    `insert into public.terminology (entity_id, word, singular, plural)
     values ($1, 'project', 'Job', 'Jobs'), ($1, 'task', 'Step', 'Steps')`,
    [customer.id],
  );
  const page = await as(browser, admin, "/work-projects");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Jobs");
  await expect(page.getByText("No jobs yet. Create one.")).toBeVisible();
  await page.goto("/work-tasks");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("All steps");
  await expect(page.locator("body")).not.toContainText(/\btasks?\b/i);
});
