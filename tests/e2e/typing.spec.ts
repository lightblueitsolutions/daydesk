import { expect, test, type Page } from "@playwright/test";
import { box, newCustomer, openAsDemoPerson, signIn, sql } from "./people";

const row = (page: Page, name: string) => page.getByRole("row", { name: new RegExp(name) });
const bars = (page: Page) =>
  page.locator("section", { has: page.getByRole("heading", { name: "Typing speed (WPM)" }) });

test("a Manager compares their people over a period, and chooses any other days", async ({ page }) => {
  await openAsDemoPerson(page, "rahul.v", "/mon-input");
  await expect(page.locator(".tree").getByRole("link", { name: "Typing and mouse" })).toBeVisible();
  const period = page.getByRole("group", { name: "Period" });
  await expect(period.getByRole("button", { name: "7 days" })).toHaveAttribute("aria-pressed", "true");
  await period.getByRole("button", { name: "All time" }).click();
  await expect(page).toHaveURL(/\/mon-input\?period=all$/);
  await expect(period.getByRole("button", { name: "All time" })).toHaveAttribute("aria-pressed", "true");
  await expect(row(page, "Karthik Iyer")).toContainText("WPM");
  // Works in Purchase, which isn't theirs.
  await expect(row(page, "Vishnu Prasad")).toHaveCount(0);

  await page.getByRole("button", { name: "Custom" }).click();
  const custom = page.getByRole("dialog", { name: "Custom period" });
  await box(custom, "First day").fill("2026-12-21");
  await box(custom, "Last day").fill("2026-12-20");
  await custom.getByRole("button", { name: "Show" }).click();
  await expect(custom.getByText("Choose the first day or a later one.")).toBeVisible();
  await expect(box(custom, "Last day")).toBeFocused();
  await box(custom, "Last day").fill("2026-12-21");
  await custom.getByRole("button", { name: "Show" }).click();
  await expect(custom).toBeHidden();
  await expect(page).toHaveURL(/\?from=2026-12-21&to=2026-12-21$/);
  await expect(page.getByRole("button", { name: "Custom: 21 Dec" })).toBeFocused();
  // The same speed as on the day's own page.
  await expect(row(page, "Karthik Iyer")).toContainText("35 WPM");
  await expect(bars(page)).toContainText("Karthik35");

  await page.goto("/mon-input?from=2026-12-20&to=2026-12-20");
  await expect(page.getByText("Not enough typing in this period to show a speed.")).toBeVisible();
});

test("fewer than 5 typing minutes show no speed, and an Employee finds no such page", async ({ page }) => {
  const customer = await newCustomer();
  const owner = await customer.add("super_admin", { firstName: "Meera" });
  const employee = await customer.add("employee", { firstName: "Karthik" });
  await sql(
    `insert into public.daily_summaries (entity_id, day, person_id, state, keys, typing_keys, typing_min, clicks, mouse_min)
     select u.entity_id, (now() at time zone 'Asia/Kolkata')::date - 1, u.id, 'complete', n.keys, n.keys, n.typing, 30, 10
     from public.users u join (values ($1::uuid, 900, 4), ($2::uuid, 1000, 40)) n (id, keys, typing) on n.id = u.id`,
    [owner.id, employee.id],
  );
  await signIn(page, owner.username);
  await expect(page.getByRole("heading", { name: "Yesterday's summary" })).toBeVisible();
  await page.goto("/mon-input");
  await expect(row(page, "Meera Test").getByRole("cell")).toHaveText([/Meera Test/, "—", "3 / min", "10m", "900"]);
  await expect(row(page, "Karthik Test").getByRole("cell")).toHaveText([
    /Karthik Test/,
    "5 WPM",
    "3 / min",
    "10m",
    "1,000",
  ]);
  await expect(bars(page).locator(".hrow")).toHaveText(["Karthik5"]);

  await page.context().clearCookies();
  await signIn(page, employee.username);
  await expect(page.getByRole("heading", { level: 1, name: "My Work" })).toBeVisible();
  await page.goto("/mon-input");
  await expect(page.getByRole("heading", { name: "Page not found" })).toBeVisible();
  await expect(page.locator(".tree")).not.toContainText("Typing and mouse");
});
