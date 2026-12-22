import { expect, test, type Page } from "@playwright/test";
import { expectSamePicture, holdStill, openPrototype } from "../pictures/compare";
import { expectEasyToUse } from "./easy-to-use";
import { newCustomer, signIn, sql } from "./people";

/** A locked customer with one open invoice, as the prototype shows it. */
async function lockedCustomer() {
  const customer = await newCustomer("Demo Exports Private Limited");
  await sql(
    `with term as (
       insert into public.subscriptions (entity_id, plan, pc_seats, work_seats, price, pc_price, work_price, currency,
         term_start, term_end) values ($1, 'both', 27, 30, 'custom', 500, 100, 'INR', '2026-11-02', '2027-11-01')
       returning id)
     insert into public.payments (entity_id, subscription_id, invoice_number, amount, currency, due_on, covers_until)
       select $1, id, 'DD-INV-2026-118', 16500, 'INR', '2026-12-01', '2026-12-31' from term`,
    [customer.id],
  );
  const lock = () =>
    sql("update public.entities set status = 'locked', locked_at = '2026-12-22 11:00+05:30' where id = $1", [
      customer.id,
    ]);
  const unlock = () =>
    sql("update public.entities set status = 'active', locked_at = null where id = $1", [customer.id]);
  return { ...customer, lock, unlock };
}

test("everyone in a locked company sees the lock page and nothing else, until it is unlocked", async ({ page }) => {
  const customer = await lockedCustomer();
  const person = await customer.add("employee");
  await signIn(page, person.username);
  await expect(page).toHaveURL("/me-profile");
  await customer.lock();
  for (const address of ["/me-profile", "/", "/sign-in"]) {
    await page.goto(address);
    await expect(page).toHaveURL("/locked");
  }
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Your account is locked for non-payment.");
  await expect(
    page.getByText("DayDesk is paused for Demo Exports Private Limited. Your tasks and data are safe."),
  ).toBeVisible();
  await expect(page.locator("main")).not.toContainText(/DD-INV|₹|Contact DayDesk/);

  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL("/sign-in");
  await signIn(page, person.username);
  await expect(page).toHaveURL("/locked");
  await customer.unlock();
  await page.reload();
  await expect(page).toHaveURL("/me-profile");
});

test("someone inside DayDesk when the company is locked is led to the lock page by the next link", async ({ page }) => {
  const customer = await lockedCustomer();
  const person = await customer.add("super_admin");
  await signIn(page, person.username);
  await expect(page.getByRole("navigation").first()).toBeVisible();
  await customer.lock();
  await page.getByRole("link", { name: "Monitor" }).first().click();
  await expect(page).toHaveURL("/locked");
});

test("a company locked without an unpaid invoice isn't asked to pay one", async ({ page }) => {
  const customer = await lockedCustomer();
  const person = await customer.add("super_admin");
  await sql(
    "update public.payments set status = 'paid', paid_on = '2026-12-01', reference = 'NEFT 1' where entity_id = $1",
    [customer.id],
  );
  await customer.lock();
  await signIn(page, person.username);
  await expect(page).toHaveURL("/locked");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Your account is locked.");
  await expect(page.locator("main:visible")).toContainText("Contact DayDesk to unlock.");
  await expect(page.locator("main:visible")).not.toContainText(/invoice|pay/i);
});

test("the lock page isn't there for anyone else", async ({ page }) => {
  await page.goto("/locked");
  await expect(page).toHaveURL("/sign-in");
});

for (const theme of ["light", "dark"] as const)
  for (const [size, viewport] of Object.entries({
    desktop: { width: 1280, height: 800 },
    phone: { width: 390, height: 844 },
  }))
    for (const base of ["super_admin", "employee"] as const)
      test(`Account locked, ${base}, ${theme}, ${size}`, async ({ page, browser }) => {
        const prototype = await openPrototype(browser, "locked", { theme, viewport });
        await prototype.evaluate(`U.lockAs = "${base === "employee" ? "emp" : "sa"}"; rerender();`);
        await likeTheProduct(prototype);
        const customer = await lockedCustomer();
        const person = await customer.add(base);
        await customer.lock();
        await page.setViewportSize(viewport);
        await page.emulateMedia({ colorScheme: theme });
        await signIn(page, person.username);
        await expect(page).toHaveURL("/locked");
        await expect(page).toHaveTitle("Account locked · DayDesk");
        await holdStill(page);
        await expectEasyToUse(page, "the page");
        if (size === "desktop")
          await expectSamePicture(page, prototype, { brand: ".brandside", form: ".formside .card" });
        else {
          expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(viewport.width);
          for (const control of await page.locator("main").locator("a, button").filter({ visible: true }).all())
            expect((await control.boundingBox())!.height).toBeGreaterThanOrEqual(44);
        }
      });

/** Exporting comes with its own milestone, and the way back to the prototype is a way out here. */
async function likeTheProduct(prototype: Page) {
  await prototype.evaluate(() => {
    document.querySelector('[data-act="lock-export"]')?.remove();
    const note = document.querySelector(".cb .muted");
    if (note) note.textContent = "Contact DayDesk to pay.";
    const back = [...document.querySelectorAll(".cb .btn span")].find((words) =>
      words.textContent!.includes("Back to the prototype"),
    );
    if (back) back.textContent = "Sign out";
  });
}
