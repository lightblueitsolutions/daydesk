import { expect, test, type Page } from "@playwright/test";
import { expectEasyToUse } from "./easy-to-use";
import { as, newProject, newTask, office, press, row, toast } from "./office";
import { box, flip, signIn, sql } from "./people";

const column = (page: Page, name: string) => page.getByRole("region", { name, exact: true });
const card = (page: Page, title: string) => page.locator(".kcard").filter({ hasText: title });
const view = (page: Page, name: string) =>
  page.getByRole("group", { name: "View" }).getByRole("button", { name }).click();
const statusOf = async (customer: string, code: string) =>
  (
    await sql<{ status: string }>("select status from public.tasks where entity_id = $1 and code = $2", [
      customer,
      code,
    ])
  )[0]!.status;

test("a card that is dragged to Done is done for everyone else", async ({ browser }) => {
  const { customer, manager, employee } = await office();
  const page = await as(browser, manager, "/work-projects");
  await newProject(page, "Container booking");
  await newTask(page, "Book two containers", "Kiran Test");
  await expect(column(page, "To do")).toContainText("Book two containers");
  await card(page, "Book two containers").dragTo(column(page, "Done"));
  await toast(page, "P001-TSK-001 → Done");
  await expect(column(page, "Done")).toContainText("Book two containers");
  await expect(column(page, "Done").locator(".kh .ts")).toHaveText("1");
  await expect(column(page, "To do").locator(".kh .ts")).toHaveText("0");
  // On its own column it stays, and nothing is saved.
  await card(page, "Book two containers").dragTo(column(page, "Done"));

  const theirs = await as(browser, employee, "/work-tasks");
  await expect(column(theirs, "Done")).toContainText("Book two containers");
  await theirs.setViewportSize({ width: 360, height: 740 });
  // On a phone the card has a list instead.
  await theirs.getByLabel("Status of P001-TSK-001").selectOption("In review");
  await toast(theirs, "P001-TSK-001 → In review");
  await expect(column(theirs, "In review")).toContainText("Book two containers");
  await page.reload();
  await expect(column(page, "In review")).toContainText("Book two containers");
  const [said] = await sql(
    "select count(*)::int as changes from public.task_history where entity_id = $1 and field = 'status'",
    [customer.id],
  );
  expect(said).toEqual({ changes: 2 });
});

test("a card moves with the keyboard, and goes back when the move is refused", async ({ browser }) => {
  const { customer, admin, employee } = await office();
  await newTask(await as(browser, admin, "/work-tasks"), "Renew the internet plan", "Kiran Test");
  const page = await as(browser, employee, "/work-tasks");
  const status = page.getByLabel("Status of TSK-0001");
  await card(page, "Renew").getByRole("link").focus();
  await page.keyboard.press("Tab");
  await expect(status).toBeFocused();
  expect((await status.boundingBox())!.height).toBeGreaterThan(20);
  await page.keyboard.press("ArrowDown");
  await toast(page, "TSK-0001 → In progress");
  // The answer also brings the page as it is now. It has to be complete before the task goes to someone else.
  // The page itself says when it is: the browser lists an answer only once all of it has come.
  await expect
    .poll(() => page.evaluate(() => performance.getEntriesByName(`${location.origin}/work-tasks`, "resource").length))
    .toBe(1);
  await expect(column(page, "In progress")).toContainText("Renew the internet plan");

  // Someone gives the task to another person while this page is open.
  await sql("update public.tasks set assignee_id = $2 where entity_id = $1", [customer.id, admin.id]);
  await card(page, "Renew").dragTo(column(page, "Done"));
  await toast(page, "Someone else has removed this. Reload the page.");
  await expect(column(page, "Done").locator(".kcard")).toHaveCount(0);
  expect(await statusOf(customer.id, "TSK-0001")).toBe("in_progress");
});

test("a page past the end says so and leads back", async ({ browser }) => {
  const { admin } = await office();
  const page = await as(browser, admin, "/work-tasks");
  await newTask(page, "Renew the internet plan", "Kiran Test");
  await page.goto("/work-tasks?view=list&page=3");
  await expect(page.getByText("No tasks on this page.")).toBeVisible();
  await page.getByRole("navigation", { name: "Pages" }).getByRole("link", { name: "Previous" }).click();
  await expect(row(page, "Renew the internet plan")).toBeVisible();
});

test("someone who may only look can't move a card", async ({ browser }) => {
  const { customer, admin, viewer } = await office();
  const page = await as(browser, admin, "/work-tasks");
  await newTask(page, "Renew the internet plan", "Arun Test");
  const [scope] = await sql("insert into public.scope_sets (entity_id) values ($1) returning id", [customer.id]);
  await sql("update public.users set scope_set_id = $1 where id = $2", [scope!.id, viewer.id]);
  await sql("insert into public.scope_items (entity_id, scope_set_id, side, kind) values ($1, $2, 'include', 'all')", [
    customer.id,
    scope!.id,
  ]);
  const theirs = await as(browser, viewer, "/work-tasks");
  await expect(column(theirs, "To do")).toContainText("Renew the internet plan");
  await expect(card(theirs, "Renew")).toHaveAttribute("draggable", "false");
  await expect(theirs.getByRole("button", { name: "Add card" })).toHaveCount(0);
  await card(theirs, "Renew").dragTo(column(theirs, "Done"));
  await expect(column(theirs, "To do")).toContainText("Renew the internet plan");
  expect(await statusOf(customer.id, "TSK-0001")).toBe("todo");
  await theirs.setViewportSize({ width: 360, height: 740 });
  await expect(theirs.getByLabel("Status of TSK-0001")).toHaveCount(0);
});

test("the four views show the same tasks, and one can be kept under a name", async ({ browser }) => {
  const { customer, manager, employee } = await office();
  const page = await as(browser, manager, "/work-projects");
  await newProject(page, "Container booking");
  for (const [title, person] of [
    ["Book two containers", "Kiran Test"],
    ["Share the booking copy", "Kiran Test"],
    ["Call the shipping line", "Mira Test"],
  ])
    await newTask(page, title!, person!);
  await column(page, "In review").getByRole("button", { name: "Add card" }).click();
  await box(page, "Title").fill("Check the rates");
  await press(page, "Create task");
  await expect(column(page, "In review")).toContainText("Check the rates");
  await sql(
    `update public.tasks set due_on = (now() at time zone 'Asia/Kolkata')::date - 2
     where entity_id = $1 and code in ('P001-TSK-002', 'P001-TSK-003')`,
    [customer.id],
  );

  await page.goto("/work-tasks");
  await page.getByRole("button", { name: "Overdue" }).click();
  await expect(page.locator(".kcard .id")).toHaveText(["P001-TSK-002", "P001-TSK-003"]);
  for (const name of ["List", "Table", "Gantt", "Board"]) {
    await view(page, name);
    await expect(page).toHaveURL(
      name === "Board" ? /tasks\?show=overdue$/ : new RegExp(`view=${name.toLowerCase()}&show=overdue$`),
    );
    const codes = page.locator("main .mono, main .kcard .id").filter({ hasText: /^P001-TSK-/ });
    await expect(codes, name).toHaveText(["P001-TSK-002", "P001-TSK-003"]);
    await expectEasyToUse(page, name);
  }

  await view(page, "Gantt");
  await press(page, "Save view");
  await press(page, "Save");
  await expect(page.getByText("Enter a name of up to 60 letters.")).toBeVisible();
  await box(page, "Name").fill("Late ones");
  await press(page, "Save");
  await toast(page, "View saved · find it under Saved views");
  const kept = page.getByRole("navigation", { name: "Saved views" }).getByRole("link", { name: "Late ones" });
  await expect(kept).toHaveAttribute("aria-current", "true");
  await page.goto("/work-tasks");
  await expect(kept).not.toHaveAttribute("aria-current", "true");
  await kept.click();
  await expect(page).toHaveURL(/view=gantt&show=overdue$/);
  await expect(page.locator(".gantt a")).toHaveCount(2);

  // A project's own view comes back to its board.
  await page.goto("/project-P001?view=table");
  await press(page, "Save view");
  await box(page, "Name").fill("Booking table");
  await press(page, "Save");
  await page.goto("/work-tasks");
  await page.getByRole("link", { name: "Booking table" }).click();
  await expect(page).toHaveURL(/\/project-P001\?board=.+&view=table$/);
  await expect(page.getByRole("link", { name: "Late ones" }).filter({ visible: true })).toHaveCount(0);
  await press(page, "Remove view");
  await toast(page, "View removed");
  await expect(page.getByRole("link", { name: "Booking table" }).filter({ visible: true })).toHaveCount(0);

  const theirs = await as(browser, employee, "/work-tasks");
  await expect(theirs.locator(".kcard")).toHaveCount(2);
  await expect(theirs.getByText("Saved views")).toHaveCount(0);
});

test("the dashboard counts the projects that the person sees", async ({ browser }) => {
  const { customer, admin, manager } = await office();
  await sql(
    `with project as (
       insert into public.projects (entity_id, code, name, team_id, owner_id, last_task)
       select $1, 'P' || lpad(n::text, 3, '0'), 'Shipment ' || n,
         case when n <= 10 then (select id from public.teams where entity_id = $1) end, $2, 1
       from generate_series(1, 11) n returning *),
     board as (
       insert into public.boards (entity_id, project_id, name, place) select $1, id, 'Main', 1 from project returning *)
     insert into public.tasks (entity_id, project_id, board_id, sequence, code, type_id, title, assignee_id, due_on)
     select $1, b.project_id, b.id, 1, p.code || '-TSK-001',
       (select id from public.task_types where entity_id = $1 and name = 'Task'), 'Paperwork', $2,
       (now() at time zone 'Asia/Kolkata')::date + case when p.code in ('P001', 'P002', 'P003', 'P011') then -1 else 2 end
     from board b join project p on p.id = b.project_id`,
    [customer.id, admin.id],
  );
  const page = await as(browser, manager, "/work-home");
  const figure = (name: string) => page.locator(".kpi").filter({ hasText: name }).locator(".metric");
  await expect(figure("Total projects")).toHaveText("10");
  await expect(figure("Overdue projects")).toHaveText("3");
  await expect(figure("Due this week")).toHaveText("7");
  await expect(figure("Completion rate")).toHaveText("0%");
  await expect(page.locator("main")).not.toContainText("P011");
  await expect(page.locator(".rail").getByRole("link", { name: "Work" })).toHaveAttribute("href", /\/work-home$/);
  await row(page, "P002-TSK-001").getByRole("link").click();
  await expect(page).toHaveURL(/task-P002-TSK-001$/);
});

test("an Employee starts on My Work, and marks what matters", async ({ browser }) => {
  const { admin, employee } = await office();
  const page = await as(browser, admin, "/work-tasks");
  await newTask(page, "Renew the internet plan", "Kiran Test");
  const theirs = await (await browser.newContext()).newPage();
  await signIn(theirs, employee.username);
  await expect(theirs).toHaveURL(/\/work-my$/);
  await expect(theirs.getByRole("heading", { level: 1 })).toHaveText("My Work");
  await expect(theirs.locator(".tree").getByRole("link", { name: "My Work" })).toContainText("1");
  await expectEasyToUse(theirs, "My Work");
  await theirs.getByRole("button", { name: "Favourite: Renew the internet plan" }).click();
  await toast(theirs, "Added to favourites");
  await theirs.getByRole("tab", { name: "Favourites 1" }).click();
  await expect(theirs).toHaveURL(/tab=favourites$/);
  await expect(theirs.getByRole("link", { name: "Renew the internet plan" })).toBeVisible();
  await theirs.getByRole("link", { name: "Renew the internet plan" }).click();
  // The list has a Start button as well.
  await expect(theirs.getByRole("heading", { level: 1 }).filter({ visible: true })).toHaveText(
    "Renew the internet plan",
  );
  await theirs.getByRole("button", { name: "Start", exact: true }).filter({ visible: true }).click();
  // Starting the timer also moves the task on.
  await toast(theirs, "Timer started on TSK-0001");
  await expect(theirs.getByLabel("Status").filter({ visible: true })).toHaveValue("in_progress");
  await expect(theirs.getByRole("button", { name: "Start" }).filter({ visible: true })).toHaveCount(0);
  await press(theirs, "Complete");
  await toast(theirs, "TSK-0001 completed");
  await theirs.goto("/work-my");
  await expect(theirs.getByText("Nothing here.")).toBeVisible();
  await theirs.getByRole("tab", { name: "Done 1" }).click();
  await expect(theirs.getByRole("tabpanel").locator("tbody tr")).toContainText("Renew the internet plan");
  await theirs.goto("/");
  await expect(theirs).toHaveURL(/\/work-my$/);
});

test("search finds what the person sees, and says nothing of the rest", async ({ browser }) => {
  const { admin, employee, outsider } = await office();
  const page = await as(browser, admin, "/work-tasks");
  await newTask(page, "Renew the internet plan", "Kiran Test");
  const find = async (by: Page, words: string) => {
    await by.keyboard.press("Control+k");
    await by.getByRole("searchbox").fill(words);
    await by.keyboard.press("Enter");
    await expect(by.getByRole("heading", { level: 1 }).filter({ visible: true })).toHaveText(`Search: "${words}"`);
  };
  await find(page, "internet");
  await expect(page.getByText("1 result you have access to")).toBeVisible();
  await expect(page.locator("main h2")).toHaveText(["People", "PCs", "Tasks"]);
  await expectEasyToUse(page, "Search");
  await find(page, "kiran");
  await expect(row(page, "Kiran Test").filter({ visible: true })).toHaveCount(1);

  const theirs = await as(browser, employee, "/work-my");
  await expect(theirs.getByPlaceholder("Search tasks")).toBeVisible();
  await find(theirs, "internet");
  await expect(theirs.locator("main h2").filter({ visible: true })).toHaveText(["Tasks"]);
  await row(theirs, "Renew the internet plan").getByRole("link").click();
  await expect(theirs).toHaveURL(/task-TSK-0001$/);

  const others = await as(browser, outsider, "/work-my");
  for (const words of ["internet", "TSK-0001", "no such thing"]) {
    await find(others, words);
    await expect(others.locator("main .page-head, main .card").filter({ visible: true })).toHaveText([
      `Search: "${words}"0 results you have access to`,
      "TasksNo tasks.",
    ]);
  }
});

test("a new task shows as a browser notification once it is allowed", async ({ browser }) => {
  const { admin, employee } = await office();
  const page = await as(browser, admin, "/work-tasks");
  await newTask(page, "Before it was allowed", "Kiran Test");
  const context = await browser.newContext();
  // The browser of the tests shows no messages of its own, so this one notes them.
  await context.addInitScript(() => {
    const shown: string[] = [];
    let allowed = localStorage.getItem("allowed") ?? "default";
    class Message {
      static get permission() {
        return allowed;
      }
      static async requestPermission() {
        localStorage.setItem("allowed", (allowed = "granted"));
        return allowed;
      }
      constructor(title: string, { body }: { body: string }) {
        shown.push(`${title}: ${body}`);
      }
    }
    Object.assign(window, { Notification: Message, shown });
  });
  const theirs = await context.newPage();
  const shown = () => theirs.evaluate(() => (window as unknown as { shown: string[] }).shown);
  const look = async () => {
    const answered = theirs.waitForResponse("**/api/bell");
    await theirs.evaluate(() => void document.dispatchEvent(new Event("visibilitychange")));
    await answered;
  };
  // The clock of this PC is wrong. That mustn't cost anyone a message.
  await theirs.clock.setFixedTime(Date.now() + 10 * 60_000);
  await signIn(theirs, employee.username);
  await expect(theirs).toHaveURL(/work-my/);
  await theirs.goto("/me-profile");
  const choice = theirs.getByRole("switch", { name: "Browser notifications" });
  await expect(choice).not.toBeChecked();
  await flip(choice);
  await toast(theirs, "Browser notifications on");
  await expect(choice).toBeChecked();

  await newTask(page, "Renew the internet plan", "Kiran Test");
  await look();
  await expect.poll(shown).toHaveLength(1);
  expect((await shown())[0]).toMatch(/^Task assigned: TSK-0002: Renew the internet plan · due /);
  await look();
  expect(await shown()).toHaveLength(1);
  // What came while the page was closed is told when it opens, and only once.
  await newTask(page, "Order new boxes", "Kiran Test");
  await theirs.reload();
  await expect.poll(shown).toHaveLength(1);
  await theirs.reload();
  await expect(choice).toBeChecked();
  expect(await shown()).toEqual([]);

  await flip(choice);
  await toast(theirs, "Browser notifications off");
  await newTask(page, "Water the plants", "Kiran Test");
  await look();
  expect(await shown()).toEqual([]);
  await expect(theirs.getByRole("button", { name: "Notifications, 4 new" })).toBeVisible();
});
