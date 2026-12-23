import { expect, test, type Page } from "@playwright/test";
import { box, codeIn, codeOf, flip, giveApp, newCustomer, newestEmailTo, password, signIn, sql } from "./people";

const press = (page: Page, name: string) => page.getByRole("button", { name, exact: true }).click();
const heading = (page: Page, name: string) => page.getByRole("heading", { name, exact: true });
const enter = async (page: Page, code: string, button = "Verify") => {
  await box(page, "Code").fill(code);
  await press(page, button);
};
const typedKey = async (page: Page) => (await page.locator("main code").innerText()).replaceAll(/\s/g, "");
const required = () => newCustomer("Test Traders", { twoFactor: true });

test("a role that requires two-factor opens nothing until it is set up, with an authenticator app", async ({
  page,
}) => {
  const person = await (await required()).add("manager");
  await signIn(page, person.username);
  await expect(heading(page, "Set up two-factor")).toBeVisible();
  for (const address of ["/me-profile", "/set-security", "/two-factor", "/"]) {
    await page.goto(address);
    await expect(heading(page, "Set up two-factor"), address).toBeVisible();
  }
  await expect(page.getByRole("img", { name: "QR code for your authenticator app" })).toBeVisible();
  await enter(page, "000000", "Turn on");
  await expect(page.getByText("Code incorrect.")).toBeVisible();
  await enter(page, codeOf(await typedKey(page)), "Turn on");
  await expect(page).toHaveURL("/mon-home");
  await page.goto("/me-profile");
  await expect(page.getByText("Required for your role")).toBeVisible();
  // The secret is locked before it is kept.
  const [kept] = await sql<{ secret: string }>("select secret from public.two_factor_methods where user_id = $1", [
    person.id,
  ]);
  expect(kept!.secret).toMatch(/^v1\./);
});

test("wrong codes count down to a wait, and a right one goes back to the page that was asked for", async ({ page }) => {
  const person = await (await required()).add("manager");
  const app = await giveApp(person);
  await page.goto("/me-profile?from=an-email");
  await box(page, "Username or email").fill(person.username);
  await box(page, "Password").fill(password);
  await press(page, "Sign in");
  await expect(
    page.getByText(`Enter the 6-digit code from your authenticator app for ${person.username}.`),
  ).toBeVisible();
  await enter(page, "12");
  await expect(page.getByText("Enter the 6-digit code.")).toBeVisible();
  await enter(page, "000000");
  await expect(page.getByText("Code incorrect. 2 tries left.")).toBeVisible();
  // Going straight to a page doesn't get around it.
  await page.goto("/me-profile?from=an-email");
  await expect(heading(page, "Two-factor code")).toBeVisible();
  await enter(page, await app.code());
  await expect(page).toHaveURL("/me-profile?from=an-email");

  await page.context().clearCookies();
  await signIn(page, person.username);
  for (const words of ["2 tries left", "1 try left", "Too many tries. Try again in 15 minutes."]) {
    await enter(page, "000000");
    await expect(page.getByText(words)).toBeVisible();
  }
  await enter(page, await app.code());
  await expect(page.getByText("Too many tries. Try again in 15 minutes.")).toBeVisible();
  await press(page, "Sign out");
  await expect(page).toHaveURL("/sign-in");
});

test("an emailed code can be the second step, and is sent right after the password", async ({ page }) => {
  const person = await (await required()).add("manager");
  await signIn(page, person.username);
  await page.getByRole("link", { name: "Use an emailed code instead" }).click();
  await press(page, "Email me a code");
  await enter(page, codeIn(await newestEmailTo(person.email)), "Turn on");
  await expect(page).toHaveURL("/mon-home");

  await page.context().clearCookies();
  await signIn(page, person.username);
  await expect(page.getByText(`Enter the 6-digit code we emailed to ${person.email}.`)).toBeVisible();
  const email = await newestEmailTo(person.email, 2);
  expect(email.subject).toMatch(/^DayDesk: your two-factor code is \d{6}$/);
  await enter(page, codeIn(email));
  await expect(page).toHaveURL("/mon-home");
  // One mailbox is never both steps, so "Sign in another way" sends nothing to this person.
  await page.context().clearCookies();
  await page.goto("/sign-in/code");
  await box(page, "Username or email").fill(person.username);
  await press(page, "Email me a code");
  await expect(page.getByText("If this account can sign in with a code, it has been sent.")).toBeVisible();
  await page.waitForTimeout(1000);
  await newestEmailTo(person.email, 2);
});

test("after an emailed code the second step is the app", async ({ page }) => {
  const person = await (await required()).add("manager");
  await page.goto("/sign-in/code");
  await box(page, "Username or email").fill(person.username);
  await press(page, "Email me a code");
  await box(page, "Code").fill(codeIn(await newestEmailTo(person.email)));
  await press(page, "Sign in");
  await expect(heading(page, "Set up two-factor")).toBeVisible();
  await expect(page.getByRole("link", { name: "Use an emailed code instead" })).toHaveCount(0);
  await enter(page, codeOf(await typedKey(page)), "Turn on");
  await expect(page).toHaveURL("/mon-home");
});

test("a remembered computer skips the code, until its owner signs their other devices out", async ({
  page,
  browser,
}) => {
  const customer = await required();
  const person = await customer.add("manager");
  const app = await giveApp(person);
  await signIn(page, person.username);
  const remember = page.getByRole("checkbox", { name: "Remember this computer for 7 days" });
  await expect(remember).not.toBeChecked();
  await remember.check();
  await enter(page, await app.code());
  await expect(page).toHaveURL("/mon-home");
  await press(page, "Sign out");
  await expect(page).toHaveURL("/sign-in");
  await signIn(page, person.username);
  await expect(page).toHaveURL("/mon-home");

  const other = await (await browser.newContext()).newPage();
  await signIn(other, person.username);
  await enter(other, await app.code());
  await expect(other).toHaveURL("/mon-home");
  await other.goto("/me-profile");
  await expect(other.getByRole("row", { name: /This device/ })).toHaveCount(1);
  await press(other, "Sign out other devices");
  await expect(other.locator(".toast.on")).toHaveText("1 device signed out");
  await page.reload();
  await expect(page.getByText("You've been signed out. Sign in again.")).toBeVisible();
  await signIn(page, person.username);
  await expect(heading(page, "Two-factor code")).toBeVisible();
  await other.context().close();
});

test("a Super Admin gets backup codes once, and each works once", async ({ page }) => {
  const owner = await (await required()).add("super_admin");
  await signIn(page, owner.username);
  await enter(page, codeOf(await typedKey(page)), "Turn on");
  await expect(heading(page, "Backup codes")).toBeVisible();
  const codes = await page.locator("main .tag").allInnerTexts();
  expect(codes).toHaveLength(10);
  const download = page.waitForEvent("download");
  await press(page, "Download");
  expect((await download).suggestedFilename()).toBe("daydesk-backup-codes.txt");
  await press(page, "Continue");
  await expect(page.getByText("Tick the box once you have saved them.")).toBeVisible();
  await page.getByRole("checkbox", { name: "I've saved them" }).check();
  await press(page, "Continue");
  await expect(page).toHaveURL("/mon-home");
  await page.goto("/me-profile");
  await expect(page.getByText("10 left")).toBeVisible();

  for (const [use, works] of [
    [codes[2]!.toUpperCase(), true],
    [codes[2]!, false],
  ] as const) {
    await page.context().clearCookies();
    await signIn(page, owner.username);
    await page.getByRole("link", { name: "Use a backup code" }).click();
    await box(page, "Backup code").fill(use);
    await press(page, "Verify");
    if (works) {
      await expect(page).toHaveURL("/mon-home");
      expect((await newestEmailTo(owner.email)).subject).toBe("A backup code opened your DayDesk account");
    } else await expect(page.getByText("Code incorrect. 2 tries left.")).toBeVisible();
  }
});

test("new backup codes ask for a fresh code first, and cancel the old ones", async ({ page }) => {
  const owner = await (await required()).add("super_admin");
  const app = await giveApp(owner);
  await signIn(page, owner.username);
  await enter(page, await app.code());
  await expect(page).toHaveURL("/mon-home");
  // Codes that are used up or were never made would lock them out with a lost phone, so every other page says so.
  await page.goto("/set-security");
  await expect(page.getByText("You have no backup codes left.")).toBeVisible();
  await page.getByRole("link", { name: "Make new codes" }).click();
  await expect(page).toHaveURL("/me-profile");
  await sql("update public.sessions set second_step_at = now() - interval '6 minutes' where user_id = $1", [owner.id]);
  await press(page, "New codes");
  await press(page, "Make new codes");
  await expect(heading(page, "Two-factor code")).toBeVisible();
  await enter(page, await app.code());
  await expect(page).toHaveURL("/me-profile");
  await press(page, "New codes");
  await press(page, "Make new codes");
  await expect(page.getByRole("dialog").locator(".tag")).toHaveCount(10);
  await page.getByRole("checkbox", { name: "I've saved them" }).check();
  await press(page, "Done");
  await expect(page.getByText("10 left")).toBeVisible();
  await page.goto("/set-security");
  await expect(page.getByText("You have no backup codes left.")).toHaveCount(0);
});

test("others are told to ask an Admin when they lose their phone", async ({ page }) => {
  const person = await (await required()).add("manager");
  await giveApp(person);
  await signIn(page, person.username);
  await expect(page.getByText("Lost your phone? Ask an Admin to reset two-factor.")).toBeVisible();
  await expect(page.getByRole("link", { name: "Use a backup code" })).toHaveCount(0);
});

test("where two-factor is optional, a person switches it on and off themselves", async ({ page }) => {
  const customer = await newCustomer();
  await sql(
    "update public.roles set two_factor = 'optional', two_factor_may_turn_off = true where entity_id = $1 and base = 'employee'",
    [customer.id],
  );
  const person = await customer.add("employee");
  await signIn(page, person.username);
  await page.waitForURL("/work-my");
  await page.goto("/me-profile");
  const choice = page.getByRole("switch", { name: "Two-factor" });
  await expect(choice).not.toBeChecked();
  await flip(choice);
  await enter(page, codeOf(await typedKey(page)), "Turn on");
  await expect(page).toHaveURL("/me-profile");
  await expect(choice).toBeChecked();
  // An old code isn't enough: the page asks for a fresh one, and nothing says that it failed.
  await sql("update public.sessions set second_step_at = now() - interval '6 minutes' where user_id = $1", [person.id]);
  await flip(choice);
  await expect(heading(page, "Two-factor code")).toBeVisible();
  await expect(page.locator(".toast.on").filter({ hasText: "Couldn't" })).toHaveCount(0);
  await sql("update public.sessions set second_step_at = now() where user_id = $1", [person.id]);
  await page.goto("/me-profile");
  await flip(choice);
  await expect(page.locator(".toast.on")).toHaveText("Two-factor off");
  await expect(choice).not.toBeChecked();
});

test("before two-factor becomes required a line says from when", async ({ page }) => {
  const customer = await required();
  await sql("update public.roles set two_factor_from = '2099-03-04T12:00:00Z' where entity_id = $1", [customer.id]);
  const person = await customer.add("manager");
  await signIn(page, person.username);
  await expect(page).toHaveURL("/mon-home");
  await expect(page.getByText("Two-factor becomes required for your role on 04 Mar 2099.")).toBeVisible();
  await page.getByRole("link", { name: "Set it up", exact: true }).click();
  await enter(page, codeOf(await typedKey(page)), "Turn on");
  await expect(page).toHaveURL("/mon-home");
  await expect(page.getByText("Two-factor becomes required")).toHaveCount(0);
});

test("a role that starts to require it catches a person who is already in", async ({ page }) => {
  const customer = await newCustomer();
  const person = await customer.add("manager");
  await signIn(page, person.username);
  await expect(page).toHaveURL("/mon-home");
  await page.goto("/me-profile");
  await sql("update public.roles set two_factor = 'mandatory' where entity_id = $1", [customer.id]);
  await box(page, "Username").fill(`new.${person.username}`.slice(0, 30));
  await press(page, "Change");
  await expect(heading(page, "Set up two-factor")).toBeVisible();
});

test("works before the page's scripts have loaded", async ({ browser }) => {
  const person = await (await required()).add("manager");
  const context = await browser.newContext({ javaScriptEnabled: false });
  const page = await context.newPage();
  await signIn(page, person.username);
  await enter(page, codeOf(await typedKey(page)), "Turn on");
  await expect(page).toHaveURL("/mon-home");
  await context.close();
});
