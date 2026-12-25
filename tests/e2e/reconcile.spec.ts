import { expect, test, type Page } from "./test";
import readExcelFile from "read-excel-file/node";
import { fetched } from "./downloads";
import { expectEasyToUse } from "./easy-to-use";
import { newDevice } from "./made-up-device";
import { as, newProject, newTask, office, press, row, toast } from "./office";
import { box, flip, sql } from "./people";
import { timed, used } from "./worked";
import { menuGroup, menuLink } from "./menu";

const line = (page: Page, words: string | RegExp) => page.locator("main tr").filter({ visible: true, hasText: words });
const menu = (page: Page) => page.locator(".m-pages");

async function officeWithWork(browser: Parameters<typeof as>[0]) {
  const people = await office();
  const page = await as(browser, people.manager, "/work-projects");
  await newProject(page, "Container booking");
  await newTask(page, "Book two containers", "Kiran Test");
  await newTask(page, "Check the rates", "Kiran Test");
  return { ...people, page };
}

/** A day with time added by hand. */
async function add(page: Page, day: string | RegExp, time: string, note = "") {
  await page.getByRole("button", { name: day }).click();
  await box(page, "Added by hand").fill(time);
  await box(page, "Note").fill(note);
  await press(page, "Save");
  await toast(page, "Saved");
}

test("a week is filled in, sent, rejected with a reason, sent again and approved", async ({ browser }) => {
  const { customer, manager, employee } = await office();
  await sql("update public.users set mode_override = 'background' where id = $1", [employee.id]);
  const page = await as(browser, employee, "/work-timesheets");
  await expect(page.locator(".page-head").filter({ visible: true })).toContainText(
    "Filled from your task timers and time you add by hand.",
  );
  await expect(page.locator("main thead")).toHaveText("DayTask timeAdded by handConfirmedActions");
  await expect(page.locator("main")).not.toContainText(/activity|monitor/i);
  await expectEasyToUse(page, "Timesheets");
  await press(page, "Confirm and submit");
  await toast(page, "Couldn't submit. 5 days have no entries.");

  await page.getByRole("button", { name: /^Edit Mon/ }).click();
  await box(page, "Added by hand").fill("a lot");
  await press(page, "Save");
  await expect(page.getByText("Enter a time such as 7h 30m, or 0.")).toBeVisible();
  await box(page, "Added by hand").fill("7h 30m");
  await press(page, "Save");
  await toast(page, "Saved");
  await expect(line(page, "Mon")).toContainText("7h 30m");
  for (const day of [/^Edit Tue/, /^Edit Wed/]) await add(page, day, "8h");
  await press(page, "Confirm and submit");
  await toast(page, "Couldn't submit. 2 days have no entries.");
  await add(page, /^Edit Thu/, "0", "Leave");
  await expect(line(page, "Thu")).toContainText("Leave");
  await page.getByRole("button", { name: /^Edit Wed/ }).click();
  await press(page, "Take back");
  await toast(page, "Taken back");
  await expect(line(page, "Wed")).not.toContainText("8h");
  await add(page, /^Edit Wed/, "6h 15m");
  await press(page, "Confirm and submit");
  await toast(page, "No approver is set for this role. Ask your admin.");
  await sql("update public.users set reporting_manager_id = $2 where id = $1", [employee.id, manager.id]);
  await page.reload();
  await press(page, "Confirm and submit");
  await toast(page, "Submitted · Mira Test is notified");
  await expect(page.getByText("Approver: Mira Test")).toBeVisible();
  await expect(page.getByRole("button", { name: /^Edit/ })).toHaveCount(0);

  const theirs = await as(browser, manager, "/work-timesheets");
  await expect(menuLink(theirs, "Timesheets").locator(".m-count")).toContainText("1");
  await expect(theirs.getByRole("tab", { name: "To approve" })).toHaveAttribute("aria-selected", "true");
  await expect(line(theirs, "Kiran Test")).toContainText("21.8");
  await expectEasyToUse(theirs, "Timesheets to approve");
  await press(theirs, "Reject: Kiran Test");
  await press(theirs, "Reject");
  await expect(theirs.getByText("Say why, in up to 500 letters.")).toBeVisible();
  await box(theirs, "Why").fill("Friday is missing");
  await press(theirs, "Reject");
  await toast(theirs, "Kiran Test's timesheet rejected");
  await expect(line(theirs, "Kiran Test")).toContainText("Rejected");

  await page.reload();
  await expect(page.getByText('Rejected: "Friday is missing"')).toBeVisible();
  await add(page, /^Edit Fri/, "8h");
  await press(page, "Confirm and submit");
  await toast(page, "Submitted · Mira Test is notified");

  await theirs.reload();
  await line(theirs, "Kiran Test").getByRole("link").click();
  await expect(theirs.getByRole("heading", { name: /^Kiran Test · week .* · Submitted$/ })).toBeVisible();
  await expect(line(theirs, "Thu")).toContainText("Leave");
  await theirs.getByRole("link", { name: "All timesheets of the week" }).click();
  await press(theirs, "Approve all submitted");
  await toast(theirs, "1 timesheet approved");
  await expect(line(theirs, "Kiran Test")).toContainText("Approved");
  await expect(menuLink(theirs, "Timesheets")).toBeVisible();
  await expect(menuLink(theirs, "Timesheets").locator(".m-count")).toHaveCount(0);

  const { name, file: excel } = await fetched(theirs, "Download");
  expect(name).toMatch(/^timesheets-\d{4}-\d\d-\d\d-to-\d{4}-\d\d-\d\d\.xlsx$/);
  // The file says what the page shows, except the initials and the column of buttons.
  const file = (await readExcelFile(excel))[0]!.data;
  const heads = await theirs.locator("main th").filter({ visible: true }).allTextContents();
  expect(file[0]).toEqual(heads.slice(0, -1));
  const shown = await line(theirs, "Kiran Test").locator("td").allTextContents();
  const saved = file.find(([who]) => who === "Kiran Test")!;
  expect(saved.some((cell) => typeof cell === "number")).toBe(true);
  // Excel writes the hours with one decimal, as the page does.
  const written = saved.map((cell) => (typeof cell === "number" ? cell.toFixed(1) : cell));
  expect(written.slice(1)).toEqual(shown.slice(1, -1));

  // A week that waits is named wherever the page opens.
  await sql(
    `with older as (
       insert into public.timesheets (entity_id, person_id, week_start, state, submitted_at)
         select entity_id, person_id, week_start - 35, 'submitted', now() from public.timesheets where person_id = $1
         returning *)
     insert into public.timesheet_lines (entity_id, timesheet_id, day, task_min, confirmed_min)
       select entity_id, id, week_start + n, 480, 480 from older, generate_series(0, 6) n`,
    [employee.id],
  );
  await theirs.goto("/work-timesheets");
  await expect(menuLink(theirs, "Timesheets").locator(".m-count")).toContainText("1");
  await theirs.getByText("Also waiting:").getByRole("link").click();
  await expect(line(theirs, "Kiran Test")).toContainText("Submitted");
  await expect(theirs.getByText("Also waiting:")).toHaveCount(0);
  const said = await sql<{ action: string }>(
    "select action from public.audit_log where entity_id = $1 and action like 'Timesheet %' and action <> 'Timesheet changed' order by created_at",
    [customer.id],
  );
  expect(said.map(({ action }) => action)).toEqual([
    "Timesheet submitted",
    "Timesheet rejected",
    "Timesheet submitted",
    "Timesheet approved",
  ]);
});

test("a Manager has a timesheet too, and one Employee can't open another's", async ({ browser }) => {
  const { manager, employee, outsider, viewer } = await office();
  const page = await as(browser, manager, "/work-timesheets");
  await page.getByRole("tab", { name: "My timesheet" }).click();
  await expect(page).toHaveURL(/tab=mine/);
  await expect(page.getByRole("button", { name: "Confirm and submit" })).toBeVisible();
  const theirs = await as(browser, employee, `/work-timesheets?who=${outsider.id}`);
  await expect(theirs.getByRole("heading", { name: "Page not found" })).toBeVisible();
  expect((await theirs.request.get(`/report/timesheet-week/download?format=xlsx&who=${outsider.id}`)).status()).toBe(
    404,
  );
  const own = await theirs.request.get("/report/timesheet-week/download?format=xlsx&tab=mine");
  expect(own.status()).toBe(200);
  expect((await readExcelFile(await own.body()))[0]!.data[0]).toContain("Confirmed");
  expect((await theirs.request.get("/report/timesheet-week/download?format=xlsx&tab=approve")).status()).toBe(404);
  const looks = await as(browser, viewer, "/work-timesheets");
  await expect(looks.getByRole("heading", { name: "Timesheets", exact: true })).toBeVisible();
  await expect(looks.getByRole("button", { name: /Approve|Reject|submit/ })).toHaveCount(0);

  // This week, before its Friday.
  const [now] = await sql<{ today: string }>(
    "select to_char(now() at time zone 'Asia/Kolkata', 'YYYY-MM-DD') as today",
  );
  await page.goto(`/work-timesheets?week=${now!.today}&tab=mine`);
  const isOver = [0, 5, 6].includes(new Date(now!.today).getUTCDay());
  await expect(page.getByText(/^Can be sent from Fri \d+$/)).toHaveCount(isOver ? 0 : 1);
  await expect(page.getByRole("button", { name: "Confirm and submit" })).toHaveCount(isOver ? 1 : 0);
});

test("worked time without a timer gets the task that it belongs to", async ({ browser }) => {
  const { customer, employee, page } = await officeWithWork(browser);
  const device = await newDevice(customer, employee);
  await page.goto("/task-P001-TSK-002");
  await press(page, "Add to Expected apps and websites");
  await box(page, "App or website").fill("Tally Prime");
  await press(page, "Save");
  await toast(page, "Added to this task's expected list");
  await used(customer, employee, device, [["Tally Prime", 38]]);
  // What the upload of a device and the job after it do.
  await sql(
    `insert into app.days_to_sum (entity_id, person_id, day)
     values ($1, $2, (now() at time zone 'Asia/Kolkata')::date - 1) on conflict do nothing`,
    [customer.id, employee.id],
  );
  await sql("select app.job_summaries()");

  const theirs = await as(browser, employee, "/work-untagged");
  await expect(row(theirs, "10:00–10:38 · Kiran Test")).toContainText("suggested: P001-TSK-002 Check the rates");
  await expect(theirs.locator("main")).not.toContainText("Tally");
  await expectEasyToUse(theirs, "Untagged time");

  await page.goto("/work-untagged");
  await expect(row(page, "Kiran Test")).toContainText("Tally Prime · suggested: P001-TSK-002");
  await page.getByRole("button", { name: /^Pick another/ }).click();
  await box(page, "Task").selectOption({ label: "P001-TSK-001 Book two containers" });
  await press(page, "Save");
  await toast(page, "Time tagged");
  await expect(page.getByText("No untagged time. Every worked minute has a task.")).toBeVisible();

  // The Employee's page still shows it.
  await theirs.getByRole("button", { name: /^Confirm/ }).click();
  await toast(theirs, "This time has a task already. Reload the page.");
  await page.goto("/task-P001-TSK-001");
  await page.getByRole("tab", { name: "Time" }).click();
  await expect(line(page, "Kiran Test")).toContainText("Added without a timer by Mira Test.");

  await sql("update public.users set mode_override = 'background' where id = $1", [employee.id]);
  await theirs.goto("/work-untagged");
  await expect(theirs).toHaveURL(/work-my$/);
  await menuGroup(theirs, "Time").click();
  await expect(theirs).toHaveURL("/work-timesheets");
  await expect(menu(theirs)).not.toContainText("Untagged time");
  await expect(menu(theirs)).toContainText("Timesheets");
});

test("a daily report reaches the manager, until the company switches it off", async ({ browser }) => {
  const { customer, admin, manager, employee } = await office();
  await sql("update public.users set reporting_manager_id = $2 where id = $1", [employee.id, manager.id]);
  const page = await as(browser, employee, "/work-eod");
  await press(page, "Submit report");
  await expect(page.getByText("Write something first.")).toBeVisible();
  await box(page, "What I finished today").fill("Sent the price list.");
  await box(page, "Blocked or need help").fill("The forwarder doesn't answer.");
  await press(page, "Submit report");
  await toast(page, "Report sent to your manager");
  await page.reload();
  await expect(box(page, "Blocked or need help")).toHaveValue("The forwarder doesn't answer.");
  await expect(page.getByRole("heading", { name: "Past reports" })).toBeVisible();
  await expectEasyToUse(page, "Daily report");

  const theirs = await as(browser, manager, "/work-eod");
  await expect(row(theirs, "Kiran Test")).toContainText("No report");
  await theirs
    .getByLabel("Day", { exact: true })
    .selectOption({ index: (await theirs.getByLabel("Day", { exact: true }).locator("option").count()) - 1 });
  await expect(row(theirs, "Kiran Test")).toContainText("Blocked: The forwarder doesn't answer.");

  const boss = await as(browser, admin, "/set-company");
  await flip(boss.getByRole("switch", { name: "End-of-day report" }));
  await toast(boss, "Saved");
  await page.reload();
  await expect(page.getByRole("heading", { name: "Daily self-report", exact: true })).toBeVisible();
  await expect(box(page, "Plan for tomorrow")).toHaveCount(0);
  // The message about the first switch may still be there, so it can't tell when the second one is saved.
  await expect(boss.locator(".toast.on")).toHaveCount(0);
  await flip(boss.getByRole("switch", { name: "Daily self-report" }));
  await toast(boss, "Saved");
  await page.goto("/work-eod");
  await expect(page).toHaveURL(/work-my$/);
  await menuGroup(page, "Time").click();
  await expect(menuLink(page, "Timesheets")).toBeVisible();
  await expect(menu(page)).not.toContainText("Daily report");
  const said = await sql("select detail from public.audit_log where entity_id = $1 and action = 'Daily report sent'", [
    customer.id,
  ]);
  expect(JSON.stringify(said)).not.toContain("forwarder");
});

test("a task that passes its estimate is told once and shows by how much", async ({ browser }) => {
  const { customer, manager, employee, page } = await officeWithWork(browser);
  await page.goto("/work-estimates");
  await expect(page.getByText("Nothing here yet.")).toBeVisible();
  await sql("update public.users set reporting_manager_id = $2 where id = $1", [employee.id, manager.id]);
  await sql("update public.tasks set estimate_min = 60 where entity_id = $1 and code = 'P001-TSK-001'", [customer.id]);
  await timed("P001-TSK-001", employee, 72);
  await sql("select app.job_estimates()");
  await page.reload();
  await expect(line(page, "Book two containers")).toContainText("+20% over");
  await expect(line(page, "Container booking")).toContainText("+20% over");
  await expectEasyToUse(page, "Estimated vs actual");
  await page.getByRole("button", { name: /Notifications/ }).click();
  await expect(row(page, "Task over its estimate: P001-TSK-001")).toContainText(
    "Book two containers · 10% or more over 1h",
  );
  const theirs = await as(browser, employee, "/work-estimates");
  await line(theirs, "Book two containers").getByRole("link").click();
  await expect(theirs).toHaveURL(/task-P001-TSK-001$/);
});
