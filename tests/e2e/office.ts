import { expect, type Browser, type Page } from "@playwright/test";
import { box, newCustomer, signIn, sql } from "./people";

export type Added = Awaited<ReturnType<Awaited<ReturnType<typeof newCustomer>>["add"]>>;

/** Opens a page as one person, in a window of their own. */
export async function as(browser: Browser, person: Added, address: string) {
  const page = await (await browser.newContext()).newPage();
  await signIn(page, person.username);
  await page.waitForURL(/mon-home|work-my|me-profile/);
  await page.goto(address);
  return page;
}

/** A small office: an Admin, a Manager with one report, someone outside the team, and a person who may only look. */
export async function office() {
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

export const toast = (page: Page, words: string | RegExp) => expect(page.locator(".toast.on")).toHaveText(words);
export const press = (page: Page, name: string) => page.getByRole("button", { name, exact: true }).click();
/** A line of a list, or a card of the board. */
export const row = (page: Page, words: string | RegExp) => page.locator(".li, .kcard").filter({ hasText: words });
export async function newProject(page: Page, name: string) {
  await page.goto("/work-projects");
  await page.getByRole("button", { name: "New project" }).first().click();
  await box(page, "Name").fill(name);
  await box(page, "Team").selectOption({ label: "Export desk" });
  await press(page, "Create");
  await page.waitForURL(/\/project-/);
}

export async function newTask(page: Page, title: string, person: string) {
  await page
    .getByRole("button", { name: /^(New|Add|Add a) task$/ })
    .first()
    .click();
  await box(page, "Title").fill(title);
  await box(page, "Assignee").selectOption({ label: person });
  await press(page, "Create task");
  await expect(row(page, title)).toContainText(person);
}
