import { expect, test, type Page } from "./test";
import { box, newCustomer, openAsDemoPerson, signIn, sql } from "./people";

const row = (page: Page, name: string) => page.getByRole("row", { name: new RegExp(name) });
const toast = (page: Page) => page.locator(".toast.on");

async function openAs(page: Page, username: string) {
  await page.context().clearCookies();
  await signIn(page, username);
  await expect(page.getByRole("heading", { name: "Yesterday's summary" })).toBeVisible();
  await page.goto("/mon-capture");
}

test("an Admin gives a person their own setting, changes it and takes it away", async ({ page }) => {
  const customer = await newCustomer();
  const admin = await customer.add("admin", { firstName: "Divya" });
  const person = await customer.add("employee", { firstName: "Karthik" });
  await openAs(page, admin.username);
  await expect(page.getByRole("row")).toHaveCount(4);
  await expect(row(page, "Shared devices").getByRole("cell")).toHaveText([
    "4 · Company default",
    "Shared devices",
    "15 min",
    "—",
    "Edit",
  ]);

  await page.getByRole("button", { name: "Add an override" }).click();
  const add = page.getByRole("dialog", { name: "Add an override" });
  // Nobody changes their own monitoring.
  await expect(box(add, "Who or what").getByRole("option", { name: "Divya Test" })).toHaveCount(0);
  await box(add, "Level").selectOption("Role");
  await expect(box(add, "Who or what").getByRole("option", { name: "Karthik Test" })).toHaveCount(0);
  await expect(box(add, "Who or what").getByRole("option", { name: "Employee" })).toHaveCount(1);
  await box(add, "Level").selectOption("Person or device");
  await box(add, "Who or what").selectOption("Karthik Test");
  await box(add, "Screenshot frequency").selectOption("1.5 hours");
  await add.getByLabel("Blur screenshots").check();
  await add.getByRole("button", { name: "Save" }).click();
  await expect(toast(page)).toHaveText("Saved · reaches devices within 1 minute");
  await expect(row(page, "Karthik Test").getByRole("cell")).toHaveText([
    "1 · Person or device",
    "Karthik Test",
    "1.5 hours",
    "Blur on",
    "EditRemove",
  ]);

  await row(page, "Karthik Test").getByRole("button", { name: "Edit" }).click();
  const edit = page.getByRole("dialog", { name: "Edit capture setting" });
  await expect(edit).toContainText("Karthik Test");
  await expect(box(edit, "Screenshot frequency")).toHaveValue("90");
  await expect(edit.getByLabel("Blur screenshots")).toBeChecked();
  await edit.getByLabel("Screenshots off").check();
  await edit.getByRole("button", { name: "Save" }).click();
  await expect(row(page, "Karthik Test")).toContainText("Screenshots off");
  const [saved] = await sql("select shots_off, blur from public.capture_settings where person_id = $1", [person.id]);
  expect(saved).toEqual({ shots_off: true, blur: true });

  await row(page, "Karthik Test").getByRole("button", { name: "Remove" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Remove" }).click();
  await expect(toast(page)).toHaveText("Removed · reaches devices within 1 minute");
  await expect(row(page, "Karthik Test")).toHaveCount(0);
});

test("an Admin can't change their own setting, and a Manager only reads", async ({ page }) => {
  const customer = await newCustomer();
  const admin = await customer.add("admin", { firstName: "Divya" });
  const manager = await customer.add("manager", { firstName: "Rahul" });
  await sql(
    "insert into public.capture_settings (entity_id, level, person_id, shot_minutes) values ($1, 'person', $2, 30)",
    [customer.id, admin.id],
  );
  await openAs(page, admin.username);
  await expect(row(page, "Divya Test")).toContainText("Your own");
  await expect(row(page, "Divya Test").getByRole("button")).toHaveCount(0);

  await openAs(page, manager.username);
  await expect(page.getByRole("row")).toHaveCount(4);
  await expect(page.locator("main").getByRole("button")).toHaveCount(0);
});

test("One device says how often screenshots are taken, and why", async ({ page }) => {
  await openAsDemoPerson(page, "arjun.m", "/device-DEV-023");
  const facts = page.locator(".kv").first();
  await expect(facts).toContainText("5 min (this device)");
  await page.goto("/device-DEV-004");
  await expect(facts).toContainText("Off (person)");
  await page.goto("/device-DEV-015");
  await expect(facts).toContainText("15 min (Warehouse)");
});

test("an Admin switches the company's three on, and others only read them", async ({ page }) => {
  const customer = await newCustomer();
  const admin = await customer.add("admin", { firstName: "Divya" });
  const manager = await customer.add("manager", { firstName: "Meera" });
  await openAs(page, admin.username);
  for (const [name, place] of [
    ["Clipboard logging", 0],
    ["Location snapshots", 1],
    ["Live view sound", 2],
  ] as const) {
    const one = page.getByRole("switch", { name });
    await expect(one).not.toBeChecked();
    await page.locator("label.sw").nth(place).click();
    await expect(toast(page)).toHaveText(`${name} switched on`);
    await expect(one).toBeChecked();
  }

  await openAs(page, manager.username);
  for (const name of ["Clipboard logging", "Location snapshots", "Sound of the computer in live view"])
    await expect(page.locator(".setrow", { hasText: name }).locator(".badge")).toHaveText("On");
  await expect(page.getByRole("switch")).toHaveCount(0);
});
