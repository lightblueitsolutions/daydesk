import { expect, test, type Page } from "./test";
import { menuArea } from "./menu";
import { box, codeIn, flip, giveApp, newCustomer, newestEmailTo, password, signIn, sql, startOf } from "./people";

const press = (page: Page, name: string) => page.getByRole("button", { name, exact: true }).click();
const saveChoice = (page: Page) => page.getByRole("dialog").getByRole("button", { name: "Save" }).click();
const toast = (page: Page) => page.locator(".toast.on");

/** A customer with a Super Admin who is on Security and Sign-in. */
async function openSecurity(page: Page) {
  const customer = await newCustomer();
  const owner = await customer.add("super_admin", { firstName: "Omana" });
  await signIn(page, owner.username);
  await page.waitForURL("/mon-home");
  await page.goto("/set-security");
  return { customer, owner };
}
const roleRow = (page: Page, role: string) =>
  page.getByRole("row").filter({ has: page.getByRole("cell", { name: role, exact: true }) });

test("Settings opens from the top bar for those who may, and closes itself to everyone else", async ({ page }) => {
  const customer = await newCustomer();
  await signIn(page, (await customer.add("admin")).username);
  await page.locator(".topbar").getByRole("link", { name: "Settings", exact: true }).click();
  await page.locator("main").getByRole("link", { name: "Security and Sign-in" }).click();
  await expect(page).toHaveURL("/set-security");
  await expect(page.getByRole("heading", { name: "Security and Sign-in" })).toBeVisible();
  const menu = page.getByRole("complementary", { name: "Settings pages" });
  await expect(menu.getByRole("link", { name: "Security and Sign-in" })).toHaveAttribute("aria-current", "page");
  // These two are a Super Admin's.
  await expect(page.getByRole("heading", { name: "Automatic sign-out" })).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Signed-in devices" })).toHaveCount(0);
  await menuArea(page, "Monitor").click();
  await expect(page).toHaveURL("/mon-home");
  for (const base of ["manager", "employee"]) {
    await page.context().clearCookies();
    await signIn(page, (await customer.add(base)).username);
    const start = startOf(base);
    await page.waitForURL(start);
    await page.goto("/set-security");
    await expect(page).toHaveURL(base === "manager" ? "/set-home" : start);
    await page.goto("/set-handover");
    await expect(page).toHaveURL(start);
  }
});

test("two-factor of a role is chosen in a pop-up, with days to get ready", async ({ page }) => {
  const { customer } = await openSecurity(page);
  const manager = await customer.add("manager");
  await customer.add("manager");
  await giveApp(manager);
  await page.reload();
  const choice = roleRow(page, "Manager").getByRole("switch");
  await expect(choice).not.toBeChecked();
  await choice.click();
  const dialog = page.getByRole("dialog", { name: "Two-factor: Manager" });
  await expect(dialog.getByText("1 of 2 users set up")).toBeVisible();
  await dialog.getByLabel("Two-factor", { exact: true }).selectOption("Mandatory");
  await dialog.getByLabel("Starts").selectOption("In 3 days");
  await dialog.getByLabel("Remember a computer for").fill("31");
  await saveChoice(page);
  await expect(dialog.getByText("Use a number from 0 to 30.")).toBeVisible();
  await dialog.getByLabel("Remember a computer for").fill("5");
  await saveChoice(page);
  await expect(toast(page)).toHaveText("Two-factor saved");
  await expect(choice).toBeChecked();
  const [saved] = await sql(
    `select two_factor, remember_days, two_factor_from between now() + interval '2 days 23 hours' and now() + interval '3 days' as soon
     from public.roles where entity_id = $1 and base = 'manager'`,
    [customer.id],
  );
  expect(saved).toEqual({ two_factor: "mandatory", remember_days: 5, soon: true });
});

test("two-factor can't be made weaker without a fresh code, and Super Admin always keeps it", async ({ page }) => {
  const customer = await newCustomer("Test Traders", { twoFactor: true });
  const owner = await customer.add("super_admin");
  const app = await giveApp(owner);
  const verify = async () => {
    await box(page, "Code").fill(await app.code());
    await press(page, "Verify");
  };
  await signIn(page, owner.username);
  await verify();
  await page.waitForURL("/mon-home");
  await page.goto("/set-security");
  await sql("update public.sessions set second_step_at = now() - interval '6 minutes' where user_id = $1", [owner.id]);
  const weaken = async () => {
    await roleRow(page, "Manager").getByRole("switch").click();
    await page.getByRole("dialog").getByLabel("Two-factor", { exact: true }).selectOption("Off");
    await saveChoice(page);
  };
  await weaken();
  await expect(page.getByRole("heading", { name: "Two-factor code" })).toBeVisible();
  await verify();
  await expect(page).toHaveURL("/set-security");
  await weaken();
  await expect(toast(page)).toHaveText("Two-factor saved");
  await expect(roleRow(page, "Manager").getByRole("switch")).not.toBeChecked();

  await roleRow(page, "Super Admin").getByRole("switch").click();
  await expect(page.getByRole("dialog").getByLabel("Two-factor", { exact: true })).toBeDisabled();
});

test("a person sets their own two-factor up before they ask it of their own role", async ({ page }) => {
  const customer = await newCustomer();
  await signIn(page, (await customer.add("admin")).username);
  await page.waitForURL("/mon-home");
  await page.goto("/set-security");
  await roleRow(page, "Admin").getByRole("switch").click();
  await page.getByRole("dialog").getByLabel("Two-factor", { exact: true }).selectOption("Mandatory");
  await saveChoice(page);
  await expect(
    page.getByText("Set up your own two-factor first, in My profile. Then nobody is locked out."),
  ).toBeVisible();
});

test("the email about wrong passwords can be switched off", async ({ page }) => {
  const { customer } = await openSecurity(page);
  const choice = page.getByRole("switch", { name: "Email the account owner after 3 wrong passwords" });
  await expect(choice).toBeChecked();
  await flip(choice);
  await expect(toast(page)).toHaveText("Saved");
  await page.reload();
  await expect(choice).not.toBeChecked();
  expect(await sql("select wrong_password_email as on from public.entities where id = $1", [customer.id])).toEqual([
    { on: false },
  ]);
});

test("automatic sign-out is chosen here, and works: the page says so and comes back after signing in", async ({
  page,
}) => {
  const { customer, owner } = await openSecurity(page);
  await box(page, "After no use for").selectOption("2 hours");
  await box(page, "Every day at").fill("23:30");
  await page.locator("form").filter({ hasText: "After no use for" }).getByRole("button", { name: "Save" }).click();
  await expect(toast(page)).toHaveText("Automatic sign-out saved");
  expect(
    await sql("select sign_out_after_hours as hours, sign_out_at as at from public.entities where id = $1", [
      customer.id,
    ]),
  ).toEqual([{ hours: 2, at: "23:30:00" }]);
  await sql("update public.sessions set last_active_at = now() - interval '3 hours' where user_id = $1", [owner.id]);
  await page.reload();
  await expect(page.getByText("You've been signed out. Sign in again.")).toBeVisible();
  await box(page, "Username or email").fill(owner.username);
  await box(page, "Password").fill(password);
  await press(page, "Sign in");
  await expect(page).toHaveURL("/set-security");
});

test("a Super Admin finds a person's devices, ticks them and signs them out", async ({ page, browser }) => {
  const { customer } = await openSecurity(page);
  const person = await customer.add("employee", { firstName: "Bindu" });
  const other = await (await browser.newContext()).newPage();
  await signIn(other, person.username);
  await other.waitForURL(startOf("employee"));
  await box(page, "Find a person").fill("bindu");
  await press(page, "Find");
  await expect(page.getByRole("checkbox", { name: /^Omana Test/ })).toHaveCount(0);
  await page.getByRole("checkbox", { name: /^Bindu Test, Windows|^Bindu Test/ }).check();
  await press(page, "Sign out ticked devices");
  await expect(toast(page)).toHaveText("1 device signed out");
  await expect(page.getByText("Nobody with this name is signed in.")).toBeVisible();
  await other.reload();
  await expect(other.getByText("You've been signed out. Sign in again.")).toBeVisible();
  await other.context().close();
});

test("Super Admin moves to someone else when both people have entered their own code", async ({ page, browser }) => {
  const customer = await newCustomer();
  const owner = await customer.add("super_admin", { firstName: "Omana" });
  const next = await customer.add("manager", { firstName: "Nila" });
  const roleOf = async (person: { id: string }) =>
    (
      await sql<{ base: string }>(
        "select r.base from public.users u join public.roles r on r.id = u.role_id where u.id = $1",
        [person.id],
      )
    )[0]!.base;
  await signIn(page, owner.username);
  await page.waitForURL("/mon-home");
  await page.goto("/set-handover");
  await box(page, "New Super Admin").selectOption("Nila Test · Manager");
  await box(page, "Your next role").selectOption("Admin");
  await press(page, "Hand over");
  await expect(
    page.getByText("We email a code to you and to the new Super Admin. Both must confirm within 24 hours."),
  ).toBeVisible();
  await press(page, "Send codes");
  await expect(toast(page)).toHaveText("Codes sent to both people");
  const mine = codeIn(await newestEmailTo(owner.email));
  expect((await newestEmailTo(next.email)).text).toContain("Omana Test is handing Super Admin over to Nila Test.");
  const theirs = codeIn(await newestEmailTo(next.email));

  await box(page, "Your code").fill(theirs);
  await press(page, "Confirm");
  if (mine !== theirs) await expect(page.getByText("Code incorrect. 2 tries left.")).toBeVisible();
  await box(page, "Your code").fill(mine);
  await press(page, "Confirm");
  await expect(page.getByText("You have confirmed. Nila Test still has to enter their code.")).toBeVisible();
  expect(await roleOf(owner)).toBe("super_admin");

  const other = await (await browser.newContext()).newPage();
  await signIn(other, next.username);
  await other.getByRole("link", { name: "Enter your code" }).click();
  await expect(other.getByText("Omana Test is handing Super Admin over to you.")).toBeVisible();
  await box(other, "Your code").fill(theirs);
  await press(other, "Confirm");
  await expect(toast(other)).toHaveText("You are the Super Admin now");
  expect([await roleOf(owner), await roleOf(next)]).toEqual(["admin", "super_admin"]);
  expect((await newestEmailTo(owner.email, 2)).subject).toBe("Super Admin was handed over");
  expect((await newestEmailTo(next.email, 2)).subject).toBe("Super Admin was handed over");
  await other.context().close();
});

test("a hand-over can be cancelled, and one with nobody to choose says so", async ({ page }) => {
  const customer = await newCustomer();
  const owner = await customer.add("super_admin");
  await signIn(page, owner.username);
  await page.waitForURL("/mon-home");
  await page.goto("/set-handover");
  await expect(page.getByText("Nobody else can sign in yet. Add a person first.")).toBeVisible();
  await customer.add("admin");
  await page.reload();
  await press(page, "Hand over");
  await press(page, "Send codes");
  await press(page, "Cancel the hand-over");
  await expect(toast(page)).toHaveText("Hand-over cancelled");
  await expect(box(page, "New Super Admin")).toBeVisible();
});

test("a Super Admin's email shows, and nothing on the page changes it", async ({ page }) => {
  const owner = await (await newCustomer()).add("super_admin");
  await signIn(page, owner.username);
  await page.waitForURL("/mon-home");
  await page.goto("/me-profile");
  await expect(page.getByText(owner.email)).toBeVisible();
  await expect(page.getByRole("textbox")).toHaveCount(1);
  await expect(box(page, "Username")).toBeVisible();
});
