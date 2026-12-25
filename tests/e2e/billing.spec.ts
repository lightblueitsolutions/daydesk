import { expect, test, type Page } from "./test";
import { expectEasyToUse } from "./easy-to-use";
import { as, newProject, newTask, office, press, toast } from "./office";
import { menuGroup, menuLink } from "./menu";
import { box, expectColumns, sql } from "./people";
import { timed } from "./worked";

const line = (page: Page, words: string | RegExp) => page.locator("main tr").filter({ visible: true, hasText: words });
const menu = (page: Page) => page.locator(".side");
const dialog = (page: Page) => page.getByRole("dialog");
const budgetCard = (page: Page) =>
  page.locator(".card").filter({ visible: true, has: page.getByRole("heading", { name: "Budget", exact: true }) });

test("a client is added, changed, archived, brought back and deleted", async ({ browser }) => {
  const { admin, manager, viewer } = await office();
  const page = await as(browser, admin, "/work-clients");
  await expect(page.getByText("No clients yet.")).toBeVisible();
  // The empty page has the button at the top too.
  await page.locator(".empty").getByRole("button", { name: "Add a client" }).click();
  await press(page, "Save");
  await expect(page.getByText("Enter the client name, 2 to 120 letters.")).toBeVisible();
  await expect(box(page, "Country")).toHaveValue("India");
  await box(page, "Name").fill("Northwind Imports");
  await box(page, "Country").fill("Netherlands");
  await box(page, "Currency").selectOption("EUR");
  await box(page, "Payment terms").selectOption("45 days");
  await box(page, "Contact name").fill("Sam de Boer");
  await expectEasyToUse(page, "Add a client");
  await press(page, "Save");
  await toast(page, "Client added");
  await expect(line(page, "Northwind Imports")).toHaveText(/^CL-01.*NetherlandsEUR45 days—Sam de Boer0EditArchive$/);

  await press(page, "Edit Northwind Imports");
  await box(page, "Contact phone").fill("+31 10 000 0000");
  await press(page, "Save");
  await toast(page, "Saved");
  await expect(line(page, "Northwind Imports")).toContainText("+31 10 000 0000");

  const theirs = await as(browser, manager, "/work-projects");
  await theirs.getByRole("button", { name: "New project" }).first().click();
  await box(theirs, "Name").fill("Container booking");
  await box(theirs, "Team").selectOption({ label: "Export desk" });
  await box(theirs, "Client").selectOption({ label: "Northwind Imports" });
  await press(theirs, "Create");
  await theirs.waitForURL(/\/project-/);

  await page.reload();
  await press(page, "Archive Northwind Imports");
  await expect(dialog(page)).toContainText("Can't delete this client");
  await expect(dialog(page)).toContainText(
    "This client has projects. Archive it instead: it leaves pick-lists and keeps all history.",
  );
  await expect(dialog(page).getByRole("button", { name: "Delete" })).toHaveCount(0);
  await press(page, "Archive");
  await toast(page, "Client archived");
  await expect(page.getByRole("heading", { name: "Archived clients" })).toBeVisible();
  await theirs.goto("/work-projects");
  await theirs.getByRole("button", { name: "New project" }).first().click();
  await expect(box(theirs, "Client").locator("option", { hasText: "Northwind" })).toHaveCount(0);
  await press(page, "Restore Northwind Imports");
  await toast(page, "Client restored");

  await press(page, "Add a client");
  await box(page, "Name").fill("Typed twice");
  await press(page, "Save");
  await toast(page, "Client added");
  await press(page, "Archive Typed twice");
  await press(page, "Delete");
  await expect(dialog(page).last()).toContainText("Delete Typed twice?");
  await dialog(page).last().getByRole("button", { name: "Delete" }).click();
  await toast(page, "Client deleted");
  await expect(line(page, "Typed twice")).toHaveCount(0);

  // A Manager sees the budgets, and not who the clients are.
  await theirs.keyboard.press("Escape");
  await menuGroup(theirs, "Clients").click();
  await expect(theirs).toHaveURL("/work-budgets");
  await expect(menuLink(theirs, "Budgets")).toBeVisible();
  await expect(menuLink(theirs, "Clients")).toHaveCount(0);
  await theirs.goto("/work-clients");
  await expect(theirs.getByRole("heading", { name: "Page not found" })).toBeVisible();
  await theirs.goto("/work-rates");
  await theirs.waitForURL(/\/set-home$/);
  const reader = await as(browser, viewer, "/work-clients");
  await expect(line(reader, "Northwind Imports")).toBeVisible();
  await expect(reader.getByRole("button", { name: /client|Edit|Archive/ })).toHaveCount(0);
});

test("a rate and an exchange rate set the price of an hour, and a budget that is used up is told once", async ({
  browser,
}) => {
  const { customer, admin, manager, employee } = await office();
  await sql("update public.users set title = 'Packer' where id = $1", [employee.id]);
  const theirs = await as(browser, manager, "/work-projects");
  await newProject(theirs, "Container booking");
  await newTask(theirs, "Book two containers", "Kiran Test");
  await timed("P001-TSK-001", employee, 90);

  const page = await as(browser, admin, "/work-rates");
  await expect(page.getByText("Nothing here yet.")).toBeVisible();
  await press(page, "Add a rate");
  await box(page, "Level").selectOption("role");
  await box(page, "Applies to").selectOption("Packer");
  await press(page, "Save");
  await expect(page.getByText("Enter an amount such as 1200 or 1200.50.")).toBeVisible();
  await box(page, "Rate for an hour").fill("10");
  await box(page, "Currency").selectOption("USD");
  await box(page, "From").fill("2026-04-01");
  await expectEasyToUse(page, "Add a rate");
  await press(page, "Save");
  await toast(page, "Rate saved with its start date");
  await expect(line(page, "Packer")).toHaveText("RolePackerUSD 10 / hour01 Apr 2026Edit");
  await press(page, "Add a rate");
  await box(page, "Level").selectOption("role");
  await box(page, "Applies to").selectOption("Packer");
  await box(page, "Rate for an hour").fill("11");
  await box(page, "From").fill("2026-04-01");
  await press(page, "Save");
  await expect(page.getByText("There is a rate from this day already. Edit that one.")).toBeVisible();
  await press(page, "Cancel");
  await press(page, "Leave without saving");

  for (const [rate, day] of [
    ["80", "2026-04-01"],
    ["84.95", "2026-06-01"],
  ] as const) {
    await press(page, "Update rate");
    await box(page, "Currency").selectOption("USD");
    await box(page, "₹ per unit").fill(rate);
    await box(page, "Set on").fill(day);
    await press(page, "Save");
    await toast(page, "New rate saved; old rate kept in history");
  }
  await expect(line(page, "01 Jun 2026")).toContainText("84.95");
  await press(page, "History of USD");
  await expect(dialog(page).locator("tbody tr")).toHaveText(["01 Jun 202684.95", "01 Apr 202680.00"]);
  await dialog(page).locator(".bf").getByRole("button", { name: "Close" }).click();

  await page.goto("/work-budgets");
  await expect(page.getByText("No budgets set.")).toBeVisible();
  await page.goto("/project-P001");
  await expect(budgetCard(page)).toContainText("No budget set.");
  await budgetCard(page).getByRole("button", { name: "Set" }).click();
  await box(page, "Hours").fill("ten");
  await press(page, "Save");
  await expect(page.getByText("Enter hours such as 120 or 7.5.")).toBeVisible();
  await box(page, "Hours").fill("2");
  await box(page, "Money (₹)").fill("5000");
  await expectEasyToUse(page, "Budget");
  await press(page, "Save");
  await toast(page, "Saved");
  // An hour and a half at 10 dollars, at 84.95 rupees for each.
  await expect(budgetCard(page)).toContainText("1.5h of 2h");
  await expect(budgetCard(page)).toContainText("₹5,000 money budget · ₹1,274.25 used");
  await budgetCard(page).getByRole("link", { name: "Burn-down" }).click();
  await expect(line(page, "P001")).toHaveText("P001 Container booking1.5h2h₹5,000₹1,274.25 used75% used");
  await expect(page.getByRole("heading", { name: "P001 Container booking · hours by week" })).toBeVisible();
  await expect(page.getByRole("img", { name: /^Week from .*, 1h 30m$/ })).toHaveCount(1);
  await expectColumns(page);

  // The manager hears how far it is, and never what an hour costs.
  await theirs.goto("/work-budgets");
  await expect(line(theirs, "P001")).toHaveText("P001 Container booking1.5h2h₹5,00075% used");
  await expect(theirs.locator("main")).toContainText("Managers see their team's projects only.");
  await theirs.goto("/project-P001");
  await expect(budgetCard(theirs)).toContainText("₹5,000 money budget");
  await expect(budgetCard(theirs)).not.toContainText("1,274");
  await expect(budgetCard(theirs).getByRole("button")).toHaveCount(0);

  await timed("P001-TSK-001", employee, 30);
  await sql("select app.job_budgets()");
  await sql("select app.job_budgets()");
  await page.reload();
  await expect(line(page, "P001")).toContainText("Over budget");
  for (const [name, one] of [
    ["admin", page],
    ["manager", theirs],
  ] as const) {
    await one.reload();
    await one.getByRole("button", { name: /^Notifications/ }).click();
    await expect(one.getByText("Project over its budget: P001"), name).toHaveCount(1);
    await expect(one.getByText("Container booking · all of 2h is used"), name).toHaveCount(1);
  }
  const alerts = await sql("select from public.alerts where entity_id = $1 and type = 'over_budget'", [customer.id]);
  expect(alerts).toHaveLength(1);

  const own = await as(browser, employee, "/project-P001");
  await expect(own.getByRole("heading", { name: "Container booking" }).filter({ visible: true })).toBeVisible();
  await expect(budgetCard(own)).toHaveCount(0);
  await expect(menu(own).getByRole("link", { name: /Clients|Budgets/ })).toHaveCount(0);
});
