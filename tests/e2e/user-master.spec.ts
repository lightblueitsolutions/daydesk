import { expect, test, type Page } from "./test";
import readExcelFile from "read-excel-file/node";
import { fetched, wordsOfPdf } from "./downloads";
import {
  box,
  codeIn,
  emailsTo,
  newCustomer,
  newestEmailTo,
  password,
  refusedPassword,
  refusedWords,
  signIn,
  sql,
  startOf,
} from "./people";

type Customer = Awaited<ReturnType<typeof newCustomer>>;
const dialog = (page: Page) => page.getByRole("dialog");
const field = (page: Page, label: string) => dialog(page).last().getByLabel(label, { exact: true });
const press = (page: Page, name: string) => dialog(page).last().getByRole("button", { name, exact: true }).click();
const toast = (page: Page) => page.locator(".toast.on");
const row = (page: Page, name: string) => page.locator("main tbody tr").filter({ hasText: name });
const edit = (page: Page, name: string) => row(page, name).getByRole("button", { name: "Edit" }).click();
const view = (page: Page, name: string) => row(page, name).getByRole("button", { name: "View" }).click();

/** A customer that pays for this many Work logins. */
async function customerWithSeats(count = 5) {
  const customer = await newCustomer();
  await sql(
    `insert into public.subscriptions (entity_id, plan, device_seats, work_seats, price, device_price, work_price, currency,
       term_start, term_end) values ($1, 'both', 2, $2, 'custom', 450, 90, 'INR', '2026-12-01', '2027-11-30')`,
    [customer.id, count],
  );
  return customer;
}

/** User Master opened as someone of this kind in it. */
async function openAs(page: Page, base: string, here?: Customer, address = "/set-users") {
  const customer = here ?? (await customerWithSeats());
  const person = await customer.add(base, { firstName: "Omana" });
  await page.context().clearCookies();
  await signIn(page, person.username);
  await page.waitForURL(startOf(base));
  await page.goto(address);
  return { customer, person };
}
const loginOf = async (username: string) =>
  (
    await sql(
      `select u.id, u.status, u.first_name, u.last_name, u.has_work_login, l.email, l.password_set_by, l.force_password_reset
       from public.user_logins l join public.users u on u.id = l.user_id where l.username = $1`,
      [username],
    )
  )[0];
/** Names and addresses are unique in the whole product, so each test needs its own. */
const fresh = () => `lakshmi.${Date.now() % 1e8}${Math.floor(Math.random() * 100)}`;

test.describe("Add a user", () => {
  test("explains each wrong box, keeps what was typed, and emails an invitation that works", async ({ page }) => {
    const { customer } = await openAs(page, "admin");
    const taken = await (await customerWithSeats()).add("employee");
    await page.getByRole("button", { name: "Add a user" }).click();
    await press(page, "Save");
    await expect(dialog(page).getByText("Enter a name.")).toBeVisible();
    await field(page, "Full name").fill("Lakshmi Rao");
    await field(page, "Username (product-wide)").fill(taken.username);
    await field(page, "Email").fill(taken.email);
    await field(page, "Mobile number").fill("98");
    await press(page, "Save");
    await expect(dialog(page).getByText("Enter a mobile number like +91 98450 00000.")).toBeVisible();
    await field(page, "Mobile number").fill("");
    await press(page, "Save");
    await expect(dialog(page).getByText("This username is already used in DayDesk.")).toBeVisible();
    await expect(field(page, "Full name")).toHaveValue("Lakshmi Rao");
    const username = fresh();
    await field(page, "Username (product-wide)").fill(username);
    await press(page, "Save");
    await expect(dialog(page).getByText("This email is already used. Use another email.")).toBeVisible();
    await field(page, "Email").fill(`${username}@mail.test`);
    await press(page, "Save");
    await expect(toast(page)).toHaveText(/^Added · User ID \d{8} · invitation emailed$/);
    await expect(row(page, "Lakshmi Rao")).toContainText(username);
    expect(await loginOf(username)).toMatchObject({ status: "invited", first_name: "Lakshmi", last_name: "Rao" });

    const email = await newestEmailTo(`${username}@mail.test`);
    expect(email.subject).toBe("Test Traders: your DayDesk invitation");
    const link = /\/invite\/\S+/.exec(email.text)![0];
    await page.context().clearCookies();
    await page.goto(link);
    await expect(page.getByText("You've been invited as Employee of Test Traders.")).toBeVisible();
    expect(customer.id).toBeTruthy();
  });

  test("makes someone who is only monitored without a username or an email", async ({ page }) => {
    await openAs(page, "admin");
    await page.getByRole("button", { name: "Add a user" }).click();
    await field(page, "Full name").fill("Biju");
    await press(page, "Save");
    await expect(dialog(page).getByText("Enter a username. A Work login needs one.")).toBeVisible();
    await field(page, "Has a Work login (uses a Work seat)").uncheck();
    await press(page, "Save");
    await expect(toast(page)).toHaveText(/^Added · User ID \d{8}$/);
    await expect(row(page, "Biju")).toBeVisible();
  });

  test("is refused a Work login when every Work seat is used, and says how many are", async ({ page }) => {
    const customer = await customerWithSeats(2);
    await customer.add("employee", { firstName: "Meera" });
    await openAs(page, "super_admin", customer);
    await expect(page.locator("main .page-head")).toContainText("2 active people · 2 of 2 Work seats used.");
    await page.getByRole("button", { name: "Add a user" }).click();
    await field(page, "Full name").fill("Lakshmi Rao");
    await field(page, "Username (product-wide)").fill(fresh());
    await field(page, "Email").fill(`${fresh()}@mail.test`);
    await field(page, "Role").selectOption("Employee");
    await press(page, "Save");
    await expect(
      dialog(page).getByText("All Work seats are used. Add seats before creating this login."),
    ).toBeVisible();

    // The plan is the Super Admin's business.
    await openAs(page, "admin", customer);
    await expect(page.locator("main .page-head")).toContainText("3 active people. Every person");
  });

  test("can set the password at once, and make them change it", async ({ page }) => {
    const { customer } = await openAs(page, "admin");
    const taken = await customer.add("employee");
    const username = fresh();
    await page.getByRole("button", { name: "Add a user" }).click();
    await field(page, "Full name").fill("Lakshmi Rao");
    await field(page, "Username (product-wide)").fill(username);
    await field(page, "Email").fill(`${username}@mail.test`);
    await expect(field(page, "Password")).toHaveCount(0);
    await field(page, "Set password now").check();
    await field(page, "Password").fill("short");
    await press(page, "Save");
    await expect(dialog(page).getByText("Use at least 8 characters.")).toBeVisible();
    await field(page, "Password").fill(password);
    await field(page, "Password again").fill("other");
    await press(page, "Save");
    await expect(dialog(page).getByText("The two passwords are different.")).toBeVisible();
    // Nobody is added while the sign-in service refuses the password.
    await field(page, "Password").fill(refusedPassword);
    await field(page, "Password again").fill(refusedPassword);
    await press(page, "Save");
    await expect(dialog(page).getByText(refusedWords, { exact: true })).toBeVisible();
    expect(await loginOf(username)).toBeUndefined();
    const own = `Made-up-${username}`;
    await field(page, "Password").fill(own);
    await field(page, "Password again").fill(own);
    await field(page, "Username (product-wide)").fill(taken.username);
    await press(page, "Save");
    await expect(dialog(page).getByText("This username is already used in DayDesk.")).toBeVisible();
    // No sign-in is left behind for the person who wasn't added.
    const leftBehind = () =>
      sql(
        `with untied as materialized (
           select id, encrypted_password from auth.users u
           where created_at > now() - interval '1 minute'
             and not exists (select from public.user_logins where auth_user_id = u.id))
         select id from untied where extensions.crypt($1, encrypted_password) = encrypted_password`,
        [own],
      );
    await expect.poll(leftBehind).toEqual([]);
    await field(page, "Username (product-wide)").fill(username);
    await expect(field(page, "Must change password at first sign-in")).not.toBeChecked();
    await field(page, "Must change password at first sign-in").check();
    await press(page, "Save");
    await expect(toast(page)).toHaveText(/^Added · User ID \d{8} · they can sign in now$/);
    expect(await loginOf(username)).toMatchObject({
      status: "active",
      password_set_by: "admin",
      force_password_reset: true,
    });
    await page.context().clearCookies();
    await signIn(page, username, own);
    await page.waitForURL(/\/change-password/);
  });
});

test.describe("One person", () => {
  test("keeps every box, and shows whom their viewing scope covers before it is saved", async ({ page }) => {
    const customer = await customerWithSeats();
    const manager = await customer.add("manager", { firstName: "Rahul" });
    await customer.add("employee", { firstName: "Meera" });
    await openAs(page, "admin", customer);
    await edit(page, "Rahul Test");
    await expect(dialog(page)).toContainText(/User ID \d{8} · never changes/);
    await field(page, "Preferred name (optional)").fill("Ray");
    await field(page, "Employee ID (optional, free text)").fill("T-9");
    await field(page, "Mobile number").fill("98450 00000");
    await field(page, "Monitoring mode").selectOption({ label: "Background · for this person" });
    await field(page, "Private time allowed (Interactive only)").uncheck();

    const scope = dialog(page).locator(".scope");
    await expect(scope).toContainText("Applies to 0 people on 0 devices");
    await scope.getByRole("button", { name: "Add" }).first().click();
    await scope.getByRole("button", { name: "Locations", exact: true }).click();
    await scope.getByRole("button", { name: "Add to Include" }).click();
    await expect(toast(page)).toHaveText("Tick at least one");
    await scope.getByRole("checkbox", { name: /Head Office/ }).check();
    await expect(scope).toContainText("1 picked");
    await scope.getByRole("button", { name: "Add to Include" }).click();
    await expect(scope).toContainText("Location: Head Office");
    await expect(scope).toContainText("Applies to 3 people on 0 devices");

    await scope.getByRole("button", { name: "Add" }).last().click();
    await expect(scope.getByRole("button", { name: "Whole company" })).toHaveCount(0);
    await scope.getByRole("button", { name: "People", exact: true }).click();
    await scope.getByPlaceholder("Search name or User ID").fill("meer");
    await expect(scope.getByRole("checkbox")).toHaveCount(1);
    await scope.getByPlaceholder("Search name or User ID").press("Enter");
    await expect(dialog(page)).toBeVisible();
    await scope.getByRole("checkbox", { name: /Meera Test/ }).check();
    await scope.getByRole("button", { name: "Add to Exclude" }).click();
    await expect(scope).toContainText("Applies to 2 people on 0 devices");
    await scope.getByRole("button", { name: "See list" }).click();
    await expect(scope.locator(".sc-list")).toContainText("Rahul Test");
    await expect(scope.locator(".sc-list")).not.toContainText("Meera Test");

    await press(page, "Save");
    await expect(toast(page)).toHaveText("Saved · mode change reaches the device within 1 minute");
    await expect(row(page, "Rahul Test")).toContainText("Background · own");
    await edit(page, "Rahul Test");
    await expect(field(page, "Mobile number")).toHaveValue("+91 98450 00000");
    await expect(field(page, "Private time allowed (Interactive only)")).not.toBeChecked();
    await expect(dialog(page).getByText('Shown as "Ray · T-9" in the top bar')).toBeVisible();
    await scope.getByRole("button", { name: "Remove Location: Head Office" }).click();
    await expect(scope).toContainText("Nobody yet");
    await dialog(page).getByRole("button", { name: "Cancel" }).click();
    await expect(dialog(page).getByText("You haven't saved what you typed.")).toBeVisible();
    await press(page, "Leave without saving");
    expect(
      await sql(
        `select i.side, i.kind from public.scope_items i join public.users u on u.scope_set_id = i.scope_set_id
         where u.id = $1 order by i.created_at`,
        [manager.id],
      ),
    ).toEqual([
      { side: "include", kind: "location" },
      { side: "exclude", kind: "person" },
    ]);
  });

  test("takes the same area in several locations as one pick, and teams, and never loses a tick by accident", async ({
    page,
  }) => {
    const customer = await customerWithSeats();
    const person = await customer.add("manager", { firstName: "Rahul" });
    const [branch] = await sql<{ id: string }>(
      "insert into public.locations (entity_id, name, short_name) values ($1, 'Mumbai', 'MUM') returning id",
      [customer.id],
    );
    await sql("insert into public.areas (entity_id, location_id, name) values ($1, $2, 'sales')", [
      customer.id,
      branch!.id,
    ]);
    await sql("insert into public.teams (entity_id, name, manager_id) values ($1, 'Night', $2)", [
      customer.id,
      person.id,
    ]);
    await openAs(page, "admin", customer);
    await edit(page, "Rahul Test");
    await field(page, "Night").check();
    const scope = dialog(page).locator(".scope");
    await scope.getByRole("button", { name: "Add" }).first().click();
    await scope.getByRole("button", { name: "Same area in several" }).click();
    await scope.getByRole("checkbox", { name: "Head Office" }).check();
    await scope.getByRole("checkbox", { name: "Mumbai" }).check();
    await press(page, "Save");
    await expect(
      dialog(page).getByText("You ticked something but didn't add it. Add it, or press Cancel there."),
    ).toBeVisible();
    await scope.getByRole("button", { name: "Add to Include" }).click();
    await expect(scope).toContainText("Sales in Head Office, Mumbai");
    await press(page, "Save");
    await expect(toast(page)).toHaveText("Saved");
    await expect(row(page, "Rahul Test")).toContainText("Night");
    await edit(page, "Rahul Test");
    await expect(scope).toContainText("Sales in Head Office, Mumbai");
    await expect(field(page, "Night")).toBeChecked();
  });

  test("doesn't let an Admin change their own role and monitoring, or the Super Admin", async ({ page }) => {
    const customer = await customerWithSeats();
    await customer.add("super_admin", { firstName: "Arjun" });
    await openAs(page, "admin", customer);
    await edit(page, "Omana Test");
    for (const label of ["Role", "Monitoring mode", "Monitored (hidden from monitoring lists if off)"])
      await expect(field(page, label)).toBeDisabled();
    await field(page, "Designation").fill("Office Admin");
    await press(page, "Save");
    await expect(toast(page)).toHaveText("Saved");
    await expect(row(page, "Arjun Test").getByRole("button", { name: "View" })).toBeVisible();
  });

  test("gets a new email address only with the code sent to it", async ({ page }) => {
    const customer = await customerWithSeats();
    const person = await customer.add("employee", { firstName: "Meera" });
    await openAs(page, "super_admin", customer);
    await edit(page, "Meera Test");
    await expect(field(page, "Email")).toHaveAttribute("readonly", "");
    await press(page, "Change");
    const address = `${fresh()}@mail.test`;
    await field(page, "New email address").fill(address);
    await press(page, "Send code");
    await field(page, "Code").fill("000000");
    await press(page, "Change email");
    await expect(dialog(page).last().getByText("Code incorrect or too old.")).toBeVisible();
    await field(page, "Code").fill(codeIn(await newestEmailTo(address)));
    await press(page, "Change email");
    await expect(toast(page)).toHaveText("Email changed");
    await expect(field(page, "Email")).toHaveValue(address);
    expect(await sql("select email from public.user_logins where user_id = $1", [person.id])).toEqual([
      { email: address },
    ]);
    const told = await newestEmailTo(person.email);
    expect(told.subject).toBe("Your DayDesk email address was changed");
    expect(told.text).not.toContain(address);
  });

  test("gets their sign-in back from an Admin: a new link, two-factor and a new password", async ({ page }) => {
    const customer = await customerWithSeats();
    const invited = await customer.add("employee", { firstName: "Nila", invited: true });
    const person = await customer.add("employee", { firstName: "Meera" });
    await sql(
      "insert into public.two_factor_methods (entity_id, user_id, kind) select entity_id, id, 'email' from public.users where id = $1",
      [person.id],
    );
    await openAs(page, "admin", customer);
    await edit(page, "Nila Test");
    await expect(dialog(page)).toContainText("Not sent yet");
    await press(page, "Send invitation");
    await expect(toast(page)).toHaveText(
      `Invitation emailed to ${invited.email}. The link before it has stopped working.`,
    );
    expect((await newestEmailTo(invited.email)).text).toMatch(/\/invite\//);
    await expect(dialog(page)).toContainText(/The link works until \d\d /);

    // A corrected address: nothing goes to the old one, and saving sends the link to the new one.
    const right = `${fresh()}@mail.test`;
    await field(page, "Email").fill(right);
    await press(page, "Send a new invitation");
    await expect(toast(page)).toHaveText("The email address isn't saved yet. Save, and the invitation goes there.");
    await press(page, "Save");
    await expect(toast(page)).toHaveText(`Saved · invitation emailed to ${right}`);
    expect((await newestEmailTo(right)).text).toMatch(/\/invite\//);
    expect(await emailsTo(invited.email)).toHaveLength(1);

    // When the email service fails, it says so until it is closed.
    await edit(page, "Nila Test");
    await field(page, "Email").fill(`nowhere.${fresh()}@mail.test`);
    await press(page, "Save");
    await expect(dialog(page).last()).toContainText("Everything is saved, but the invitation couldn't be emailed to");
    await dialog(page).locator(".bf").getByRole("button", { name: "Close" }).click();
    await expect(dialog(page)).toHaveCount(0);

    await edit(page, "Meera Test");
    await expect(dialog(page)).toContainText("Emailed code");
    await press(page, "Reset two-factor");
    await press(page, "Reset");
    await expect(toast(page)).toHaveText("Two-factor reset · signed out everywhere");
    expect((await newestEmailTo(person.email)).subject).toBe("Your DayDesk two-factor was reset");
    await press(page, "Ask for a new one");
    await press(page, "Ask");
    await expect(toast(page)).toHaveText("They choose a new password at their next sign-in");
    expect(await sql("select force_password_reset from public.user_logins where user_id = $1", [person.id])).toEqual([
      { force_password_reset: true },
    ]);
    await press(page, "Cancel");

    // They forgot the old one, and choose a new one with an emailed code.
    await page.context().clearCookies();
    await page.goto("/sign-in");
    await page.getByRole("link", { name: "Forgot password?" }).click();
    await expect(page.getByRole("heading", { name: "Forgot password" })).toBeVisible();
    await box(page, "Username or email").fill(person.username);
    await page.getByRole("button", { name: "Send code" }).click();
    await box(page, "Code").fill(codeIn(await newestEmailTo(person.email, 2)));
    await box(page, "New password").fill("Brand-new-1");
    await page.getByRole("button", { name: "Save password" }).click();
    await page.waitForURL(/\/sign-in/);
    await signIn(page, person.username, "Brand-new-1");
    await page.waitForURL(startOf("employee"));
  });
});

test.describe("Leaving", () => {
  test("explains what happens, keeps the person in the list, and can be taken back", async ({ page }) => {
    const customer = await customerWithSeats();
    const person = await customer.add("employee", { firstName: "Meera" });
    await openAs(page, "admin", customer);
    await edit(page, "Meera Test");
    await press(page, "Deactivate");
    await expect(dialog(page).last()).toContainText("The seat frees at once and sign-in stops.");
    await expect(dialog(page).last()).toContainText("Their data stays for the retention period.");
    await expect(dialog(page).last()).toContainText("Their one-person device moves to Unassigned.");
    await press(page, "Deactivate");
    await expect(toast(page)).toHaveText("Meera Test deactivated · seat freed");
    await expect(dialog(page)).toHaveCount(0);
    await expect(row(page, "Meera Test")).toHaveCount(0);
    await page.getByRole("button", { name: "Deactivated", exact: true }).click();
    await expect(row(page, "Meera Test")).toBeVisible();
    const other = await page.context().browser()!.newPage();
    await signIn(other, person.username);
    await expect(other.getByText(/Sign-in details incorrect/)).toBeVisible();
    await other.close();

    await view(page, "Meera Test");
    await press(page, "Reactivate");
    await expect(toast(page)).toHaveText("Reactivated");
    await expect(page.getByText("No users match.")).toBeVisible();
  });

  test("whose place is gone meanwhile comes back to another one", async ({ page }) => {
    const customer = await customerWithSeats();
    const person = await customer.add("employee", { firstName: "Meera" });
    await sql(
      `with place as (
         insert into public.locations (entity_id, name, short_name) values ($1, 'Old Branch', 'OB') returning id
       ), area as (
         insert into public.areas (entity_id, location_id, name) select $1, id, 'Desk' from place returning id, location_id
       )
       update public.users u set area_id = area.id, home_location_id = area.location_id from area where u.id = $2`,
      [customer.id, person.id],
    );
    await sql("update public.users set status = 'deactivated' where id = $1", [person.id]);
    await sql("update public.locations set is_active = false where entity_id = $1 and name = 'Old Branch'", [
      customer.id,
    ]);
    await openAs(page, "admin", customer);
    await page.getByRole("button", { name: "Deactivated", exact: true }).click();
    await view(page, "Meera Test");
    await press(page, "Reactivate");
    await expect(dialog(page).last()).toContainText("Old Branch › Desk isn't in use any more.");
    await press(page, "Reactivate");
    await expect(toast(page)).toHaveText("Reactivated");
    await page.getByRole("button", { name: "Active", exact: true }).click();
    await expect(row(page, "Meera Test")).toContainText("Head Office › Sales");
  });

  test("is refused for the only Super Admin", async ({ page }) => {
    await openAs(page, "super_admin");
    await edit(page, "Omana Test");
    await press(page, "Deactivate");
    await expect(dialog(page).last()).toContainText("You can't deactivate the only Super Admin. Hand over first.");
    await dialog(page).last().getByRole("link", { name: "Hand over" }).click();
    await expect(page).toHaveURL("/set-handover");
  });
});

test("a Manager sees only the people of their teams and scope, and can only look", async ({ page }) => {
  const customer = await customerWithSeats();
  await customer.add("employee", { firstName: "Meera" });
  const [far] = await sql<{ id: string }>(
    "insert into public.locations (entity_id, name, short_name) values ($1, 'Mumbai', 'MUM') returning id",
    [customer.id],
  );
  const [desk] = await sql<{ id: string }>(
    "insert into public.areas (entity_id, location_id, name) values ($1, $2, 'Desk') returning id",
    [customer.id, far!.id],
  );
  const elsewhere = await customer.add("employee", { firstName: "Rohan" });
  await sql("update public.users set home_location_id = $1, area_id = $2 where id = $3", [
    far!.id,
    desk!.id,
    elsewhere.id,
  ]);
  const { person } = await openAs(page, "manager", customer);
  await expect(row(page, "Omana Test")).toBeVisible();
  await expect(row(page, "Meera Test")).toHaveCount(0);
  await sql(
    `with made as (insert into public.scope_sets (entity_id) values ($1) returning id),
       item as (insert into public.scope_items (entity_id, scope_set_id, side, kind, target_id)
         select $1, made.id, 'include', 'location', u.home_location_id from made, public.users u where u.id = $2)
     select id from made`,
    [customer.id, person.id],
  ).then(([made]) => sql("update public.users set scope_set_id = $1 where id = $2", [made!.id, person.id]));
  await page.reload();
  await expect(row(page, "Meera Test")).toBeVisible();
  await expect(row(page, "Rohan Test")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Add a user" })).toHaveCount(0);

  await box(page, "Search users").fill("omana");
  await expect(row(page, "Meera Test")).toHaveCount(0);
  await row(page, "Omana Test").getByRole("button", { name: "View" }).click();
  await expect(field(page, "Full name")).toBeDisabled();
  await expect(dialog(page).locator(".scope")).toContainText("Location: Head Office");
  await expect(dialog(page).getByRole("button", { name: "Save" })).toHaveCount(0);
  await dialog(page).getByText("Close", { exact: true }).click();
  await expect(dialog(page)).toHaveCount(0);
});

test("the set-up checklist ticks itself, or by hand, and stays on the first page until it is done", async ({
  page,
}) => {
  const customer = await customerWithSeats();
  await customer.add("employee");
  await openAs(page, "admin", customer, "/mon-home");
  const card = page.locator("main .card").filter({ hasText: "Set-up checklist" });
  await expect(card).toContainText("3 of 6 done");
  await card.getByRole("link", { name: "Open" }).click();
  await expect(page).toHaveURL("/set-checklist");
  const step = (name: string) => page.locator("main .check").filter({ hasText: name });
  await expect(step("Add locations")).toHaveClass(/done/);
  await expect(step("Create teams")).not.toHaveClass(/done/);
  await expect(step("Create teams").getByRole("link", { name: "Open" })).toHaveAttribute("href", "/set-teams");
  for (const name of ["Create teams", "Set up the productivity profile", "Download the program and install it"]) {
    await step(name).getByRole("button", { name: "Mark done" }).click();
    await expect(step(name)).toHaveClass(/done/);
  }
  await expect(page.getByText("6 of 6 done")).toBeVisible();
  await page.goto("/mon-home");
  await expect(page.getByText("No activity yesterday.")).toBeVisible();
  await expect(card).toHaveCount(0);

  await openAs(page, "manager", customer, "/set-checklist");
  await expect(page).toHaveURL("/mon-home");
});

test.describe("Audit Trail", () => {
  test("shows who did what, filters it, and downloads it", async ({ page }) => {
    const { customer, person } = await openAs(page, "admin", undefined, "/set-audit");
    await expect(page.getByText("No audit entries yet.")).toBeVisible();
    await sql("select app.write_audit($1, $2, 'Live view', 'device', null, null, null, 'Watched DEV-016 for 3m 12s')", [
      customer.id,
      person.id,
    ]);
    for (let n = 0; n < 101; n++)
      await sql(
        `select app.write_audit($1, $2, 'Role changed', 'role', null, '{"screenshots.view": false}', '{"screenshots.view": true}', 'Manager')`,
        [customer.id, person.id],
      );
    await page.reload();
    const rows = page.locator("main tbody tr");
    await expect(rows).toHaveCount(100);
    await expect(rows.first()).toContainText("Omana Test");
    await expect(rows.first()).toContainText("Manager · Screenshots, day replay, timeline: off → on");
    await page.getByRole("button", { name: "Show older" }).click();
    await expect(rows).toHaveCount(102);
    await expect(page.getByRole("button", { name: "Show older" })).toHaveCount(0);
    await page.getByRole("button", { name: "Live view", exact: true }).click();
    await expect(rows).toHaveCount(1);
    await expect(rows).toContainText("Watched DEV-016 for 3m 12s");
    await page.getByRole("button", { name: "Blur", exact: true }).click();
    await expect(page.getByText("No audit entries yet.")).toBeVisible();

    await page.getByRole("button", { name: "Live view", exact: true }).click();
    const excel = await fetched(page, "Download");
    expect(excel.name).toMatch(/^audit-trail-\d{4}-\d{2}-\d{2}\.xlsx$/);
    const [entries] = await readExcelFile(excel.file);
    expect(entries!.data[0]).toEqual(["When", "Who", "What", "Detail"]);
    expect(entries!.data.slice(1)).toEqual([
      [expect.any(Date), "Omana Test", "Live view", "Watched DEV-016 for 3m 12s"],
    ]);
    // A real date for Excel, in the company's time.
    const nowInIndia = Date.now() + 5.5 * 3_600_000;
    expect(Math.abs((entries!.data[1]![0] as Date).getTime() - nowInIndia)).toBeLessThan(5 * 60_000);
    const pdf = await fetched(page, "Download", "pdf");
    expect(pdf.name).toMatch(/\.pdf$/);
    expect(await wordsOfPdf(pdf.file)).toEqual(expect.arrayContaining(["Audit trail", "Watched DEV-016 for 3m 12s"]));
    await page.reload();
    await expect(rows.first()).toContainText("Audit trail downloaded");
  });

  test("can be read but not downloaded without the right to export it", async ({ page }) => {
    const { person } = await openAs(page, "admin", undefined, "/set-audit");
    await expect(page.getByRole("button", { name: "Download" })).toBeVisible();
    await sql(
      `delete from public.role_permissions g using public.users u
       where u.id = $1 and g.role_id = u.role_id and g.permission = 'audit.export'`,
      [person.id],
    );
    await page.reload();
    await expect(page.getByText("No audit entries yet.")).toBeVisible();
    await expect(page.getByRole("button", { name: "Download" })).toHaveCount(0);
    expect((await page.request.get("/report/audit/download?format=xlsx")).status()).toBe(404);
  });

  test("doesn't exist for an Employee", async ({ page }) => {
    await openAs(page, "employee", undefined, "/set-audit");
    await expect(page.getByRole("heading", { name: "Page not found" })).toBeVisible();
    expect((await page.request.get("/report/audit/download?format=xlsx")).status()).toBe(404);
  });
});
