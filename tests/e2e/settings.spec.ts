import { expect, test, type Page } from "./test";
import { box, flip, newCustomer, signIn, sql, startOf } from "./people";
import { menuGroup, menuLink } from "./menu";

const dialog = (page: Page) => page.getByRole("dialog");
const press = (page: Page, name: string) => page.locator("main").getByRole("button", { name, exact: true }).click();
const save = (page: Page, name = "Save") => dialog(page).getByRole("button", { name, exact: true }).click();
const toast = (page: Page) => page.locator(".toast.on");
const heading = (page: Page, name: string) => page.locator("main").getByRole("heading", { name, exact: true });
const panel = (page: Page, name: string) =>
  page.locator("main .card").filter({ has: page.getByRole("heading", { name }) });
const setting = (page: Page, title: string) => page.locator("main .setrow").filter({ hasText: title });

/** A customer, and a page opened as someone of this kind in it. */
async function openAs(page: Page, base: string, address: string, customer?: Awaited<ReturnType<typeof newCustomer>>) {
  const here = customer ?? (await newCustomer());
  const person = await here.add(base, { firstName: "Omana" });
  await page.context().clearCookies();
  await signIn(page, person.username);
  await page.waitForURL(startOf(base));
  await page.goto(address);
  return { customer: here, person };
}
type Customer = Awaited<ReturnType<typeof newCustomer>>;
const roleNamed = async (customer: Customer, name: string) =>
  (
    await sql("select id, base, default_mode from public.roles where entity_id = $1 and name = $2", [customer.id, name])
  )[0]!;
const rightsOf = async (customer: Customer, name: string) =>
  (
    await sql<{ permission: string }>(
      `select g.permission from public.role_permissions g join public.roles r on r.id = g.role_id
       where r.entity_id = $1 and r.name = $2 order by 1`,
      [customer.id, name],
    )
  ).map((row) => row.permission);

test.describe("Settings", () => {
  test("on a phone the list of groups shows a group's pages, and is there again when the menu opens anew", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await openAs(page, "admin", "/set-home");
    const title = page.locator(".m-head");
    const open = () => page.getByRole("button", { name: "Open menu" }).click();
    await open();
    await expect(title).toHaveText("Settings");
    await menuLink(page, "Company").click();
    await expect(title).toHaveText("Settings · Company");
    await expect(menuLink(page, "Location Master")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(title).toBeHidden();
    await open();
    await expect(title).toHaveText("Settings");
    await menuGroup(page, "Data").click();
    await expect(title).toHaveText("Settings · Data");
    await page.getByRole("link", { name: "All settings", exact: true }).click();
    await expect(title).toBeHidden();
    await open();
    await expect(title).toHaveText("Settings");
    await expect(page).toHaveURL("/set-home");
  });

  test("shows each role only what it can open, and finds a setting", async ({ page }) => {
    const { customer } = await openAs(page, "admin", "/me-profile");
    await menuGroup(page, "Settings").click();
    await expect(page).toHaveURL("/set-home");
    const cards = page.locator("main .setitem");
    await expect(cards.locator("b")).toHaveText([
      ...["Organisation Profile", "Location Master", "Terminology Master", "Company Defaults"],
      ...["User Master", "Teams", "Role Master", "Security and Sign-in"],
      ...["Capture Settings", "Rules", "Alert Rules", "Shifts and Breaks", "Productivity Profiles"],
      ...["Fields, Task Types and Skills", "Rates and Currencies"],
      ...["Template Master", "Notifications", "AI Connector (MCP)"],
      ...["Set-up checklist", "Import from spreadsheet", "Audit Trail"],
    ]);
    await expect(menuLink(page, "All settings")).toHaveAttribute("aria-current", "page");
    const groups = ["Company", "People", "Monitoring", "Work", "Messages", "Data"];
    await expect(page.locator(".m-list b")).toHaveText(["All settings", ...groups]);
    await expect(page.locator(".m-bar a.m-group > span:first-of-type")).toHaveText(["Monitor", "All", ...groups, "Me"]);
    await menuLink(page, "People").click();
    await expect(page).toHaveURL("/set-users");
    await expect(menuLink(page, "Role Master")).toBeVisible();
    await page.getByRole("link", { name: "All settings", exact: true }).click();
    await expect(page).toHaveURL("/set-home");

    await box(page, "Find a setting").fill("rename");
    await expect(cards.locator("b")).toHaveText(["Terminology Master"]);
    await box(page, "Find a setting").fill("monitoring");
    await expect(cards.locator("b")).toHaveText([
      "Capture Settings",
      "Rules",
      "Alert Rules",
      "Shifts and Breaks",
      "Productivity Profiles",
    ]);
    await box(page, "Find a setting").fill("zebra");
    await expect(page.getByText("No setting matches.")).toBeVisible();

    await openAs(page, "manager", "/set-home", customer);
    await expect(cards.locator("b")).toHaveText([
      ...["Location Master", "User Master", "Teams"],
      ...["Capture Settings", "Rules", "Alert Rules", "Shifts and Breaks", "Productivity Profiles"],
      "Fields, Task Types and Skills",
    ]);
    for (const closed of [
      "/set-org",
      "/set-roles",
      "/set-terms",
      "/set-company",
      "/set-security",
      "/set-templates",
      "/set-notifications",
      "/work-rates",
    ]) {
      await page.goto(closed);
      await expect(page).toHaveURL("/set-home");
    }
    for (const open of [
      "/set-locations",
      "/set-teams",
      "/mon-profiles",
      "/mon-capture",
      "/mon-rules",
      "/mon-alertrules",
      "/mon-shifts",
    ]) {
      await page.goto(open);
      await expect(page.locator("main h1")).toBeVisible();
      await expect(page.locator("main").getByRole("button")).toHaveCount(0);
    }

    await openAs(page, "employee", "/me-profile", customer);
    await expect(page.getByRole("link", { name: "Settings", exact: true })).toHaveCount(0);
    for (const closed of [
      "/set-home",
      "/set-org",
      "/set-locations",
      "/set-users",
      "/set-teams",
      "/set-roles",
      "/set-terms",
    ]) {
      await page.goto(closed);
      await expect(page).toHaveURL(startOf("employee"));
    }
  });
});

test.describe("Organisation Profile", () => {
  test("shows the company and changes its names and GSTIN", async ({ page }) => {
    const { customer } = await openAs(page, "admin", "/set-org");
    await expect(page.getByText("Asia/Kolkata (each location can differ)")).toBeVisible();
    await expect(page.getByText("Super Admin only")).toBeVisible();
    await press(page, "Edit");
    await dialog(page).getByLabel("Legal name").fill("");
    await dialog(page).getByLabel("GSTIN").fill("32ABC");
    await save(page);
    await expect(dialog(page).getByText("Enter the legal name.")).toBeVisible();
    await dialog(page).getByLabel("Legal name").fill("Test Traders Private Limited");
    await save(page);
    await expect(dialog(page).getByText("A GSTIN has 15 letters and digits, such as 32ABCDE1234F1Z5.")).toBeVisible();
    await dialog(page).getByLabel("GSTIN").fill("29abcde1234f1z5");
    await dialog(page).getByLabel("Short name").fill("Traders");
    await save(page);
    await expect(toast(page)).toHaveText("Saved");
    await expect(page.locator("main").getByText("29ABCDE1234F1Z5")).toBeVisible();
    await expect(page.locator("main").getByText("Test Traders Private Limited")).toBeVisible();
    await expect(page.locator(".topbar").getByText("TRADERS", { exact: true })).toBeVisible();

    await openAs(page, "super_admin", "/set-org", customer);
    await setting(page, "Hand over Super Admin").getByRole("link", { name: "Open" }).click();
    await expect(page).toHaveURL("/set-handover");
  });
});

test.describe("Location Master", () => {
  test("adds and changes a location and its areas", async ({ page }) => {
    await openAs(page, "admin", "/set-locations");
    await press(page, "Add location");
    await save(page);
    await expect(dialog(page).getByText("Enter a name of 2 to 120 letters.")).toBeVisible();
    await dialog(page).getByLabel("Name", { exact: true }).fill("Chennai Branch");
    await dialog(page).getByLabel("City").fill("Chennai");
    await dialog(page).getByLabel("Phone").fill("0484 000 1100");
    await save(page);
    await expect(dialog(page).getByText("Start with the country code, such as +91 484 000 1100.")).toBeVisible();
    await dialog(page).getByLabel("Phone").fill("+91 044 0000 1100");
    await dialog(page).getByLabel("Time zone").selectOption("Asia/Dubai");
    await save(page);
    await expect(toast(page)).toHaveText('Location added with one area "General"');
    const added = panel(page, "Chennai Branch · Chennai");
    await expect(added.getByText("+91 44 0000 1100")).toBeVisible();
    await expect(added.getByText("Asia/Dubai")).toBeVisible();
    await expect(added.getByText("0 devices · 0 people")).toBeVisible();
    await expect(added.getByRole("cell", { name: "General" })).toBeVisible();

    await added.getByRole("button", { name: "Edit" }).click();
    await expect(dialog(page).getByLabel("Time zone")).toHaveValue("Asia/Dubai");
    await dialog(page).getByLabel("Name", { exact: true }).fill("head office");
    await save(page);
    await expect(dialog(page).getByText("Another location already has this name.")).toBeVisible();
    await dialog(page).getByLabel("Name", { exact: true }).fill("Chennai Port");
    await dialog(page).getByLabel("Location ID").fill("che-1");
    await save(page);
    const renamed = panel(page, "Chennai Port · Chennai");
    await expect(renamed.getByText("CHE-1")).toBeVisible();

    await renamed.getByRole("button", { name: "Add area" }).click();
    await dialog(page).getByLabel("Name").fill("General");
    await save(page);
    await expect(dialog(page).getByText("Another area here already has this name.")).toBeVisible();
    await dialog(page).getByLabel("Name").fill("Documentation");
    await save(page);
    await expect(toast(page)).toHaveText("Area added");
    await renamed.getByRole("row", { name: "Documentation" }).getByRole("button", { name: "Rename" }).click();
    await expect(dialog(page).getByLabel("Name")).toHaveValue("Documentation");
    await dialog(page).getByLabel("Name").fill("Papers");
    await save(page);
    await expect(toast(page)).toHaveText("Renamed");
    await expect(renamed.getByRole("cell", { name: "Papers" })).toBeVisible();
  });

  test("a location with people in it is not deleted, and an empty one is", async ({ page }) => {
    const { customer } = await openAs(page, "admin", "/set-locations");
    for (let person = 0; person < 11; person++) {
      await sql(
        `insert into public.users (entity_id, user_number, first_name, last_name, role_id, home_location_id, area_id, status)
         select entity_id, app.new_user_number(), 'Ravi', 'Test', role_id, home_location_id, area_id, 'active'
         from public.users where entity_id = $1 limit 1`,
        [customer.id],
      );
    }
    // The page still says that one person is there, and the database counts again.
    await panel(page, "Head Office").getByRole("button", { name: "Delete" }).click();
    await expect(dialog(page).getByText("This location still has 1 person. Move them first.")).toBeVisible();
    await dialog(page).getByRole("button", { name: "OK" }).click();
    await page.reload();
    await panel(page, "Head Office").getByRole("button", { name: "Delete" }).click();
    await expect(dialog(page).getByText("This location still has 12 people. Move them first.")).toBeVisible();
    await dialog(page).getByRole("button", { name: "OK" }).click();

    const [empty] = await sql<{ id: string }>(
      "insert into public.locations (entity_id, name, short_name) values ($1, 'Old Shed', 'OLD') returning id",
      [customer.id],
    );
    await sql("insert into public.areas (entity_id, location_id, name) values ($1, $2, 'Floor')", [
      customer.id,
      empty!.id,
    ]);
    await page.reload();
    await panel(page, "Old Shed").getByRole("button", { name: "Delete" }).click();
    // Someone moves in while the question is open.
    await sql(
      `update public.users u set home_location_id = a.location_id, area_id = a.id from public.areas a
       where a.location_id = $1 and u.id = (select id from public.users where entity_id = $2 and first_name = 'Ravi' limit 1)`,
      [empty!.id, customer.id],
    );
    await save(page, "Delete");
    await expect(dialog(page).getByText("This location still has 1 person. Move them first.")).toBeVisible();
    await sql(
      `update public.users u set home_location_id = a.location_id, area_id = a.id
       from public.areas a join public.locations l on l.id = a.location_id
       where u.home_location_id = $1 and l.entity_id = $2 and l.name = 'Head Office'`,
      [empty!.id, customer.id],
    );
    await save(page, "Delete");
    await expect(toast(page)).toHaveText("Deleted");
    await expect(panel(page, "Old Shed")).toHaveCount(0);
  });
});

test.describe("Teams", () => {
  test("adds a team and changes it", async ({ page }) => {
    const customer = await newCustomer();
    const lead = await customer.add("manager", { firstName: "Rahul" });
    const member = await customer.add("employee");
    await openAs(page, "admin", "/set-teams", customer);
    await expect(page.getByText("Nothing here yet.")).toBeVisible();
    await expect(page.getByText("Reporting chain: whole chain")).toBeVisible();
    await press(page, "New team");
    await save(page);
    await expect(dialog(page).getByText("Enter a name of 2 to 120 letters.")).toBeVisible();
    await dialog(page).getByLabel("Name").fill("D");
    await save(page);
    await expect(dialog(page).getByText("Enter a name of 2 to 120 letters.")).toBeVisible();
    await dialog(page).getByLabel("Name").fill("Documentation");
    await dialog(page).getByLabel("Manager").selectOption({ label: "Rahul Test" });
    await save(page);
    await expect(toast(page)).toHaveText("Team created");
    await sql(
      `insert into public.team_members (entity_id, team_id, user_id)
       select entity_id, id, $2 from public.teams where entity_id = $1`,
      [customer.id, member.id],
    );
    await page.reload();
    const row = page.getByRole("row", { name: "Documentation" });
    await expect(row.getByRole("cell")).toContainText(["Documentation", "Rahul Test", "1", "Head Office"]);
    await row.getByRole("button", { name: "Edit" }).click();
    await expect(dialog(page).getByLabel("Manager")).toHaveValue(lead.id);
    await dialog(page).getByLabel("About").fill("Export papers");
    await save(page);
    await expect(toast(page)).toHaveText("Saved");
    await expect(row.getByText("Export papers")).toBeVisible();
  });
});

test.describe("Terminology Master", () => {
  test("the customer's words show on every screen", async ({ page }) => {
    const { customer } = await openAs(page, "admin", "/set-terms");
    await box(page, "Word for one Project").fill("x".repeat(31));
    await press(page, "Save words");
    await expect(page.getByText("Couldn't save. The word can be 1 to 30 letters.")).toBeVisible();
    await expect(box(page, "Word for one Project")).toHaveValue("x".repeat(31));

    await box(page, "Word for one Project").fill("Job");
    await expect(box(page, "Word for several Projects")).toHaveAttribute("placeholder", "Jobs");
    await box(page, "Word for one Location").fill("Branch");
    await box(page, "Word for one Area").fill("Counter");
    await box(page, "Word for one Team").fill("Crew");
    await box(page, "Word for several Teams").fill("Crew groups");
    await press(page, "Save words");
    await expect(toast(page)).toHaveText("Saved · every screen now uses your words");
    // A plural that DayDesk made follows the word. One that was typed stays.
    await expect(box(page, "Word for several Projects")).toHaveValue("");
    await expect(box(page, "Word for several Projects")).toHaveAttribute("placeholder", "Jobs");
    await expect(box(page, "Word for several Teams")).toHaveValue("Crew groups");

    const long = "Customs Documentation Handling";
    await box(page, "Word for one Task").fill(long);
    await press(page, "Save words");
    await expect(page.getByText("This word is long, so type it for several too, in 1 to 30 letters.")).toBeVisible();
    await box(page, "Word for several Tasks").fill("Customs Documents");
    await press(page, "Save words");
    await expect(toast(page)).toHaveText("Saved · every screen now uses your words");
    // An empty box is DayDesk's word again, whatever stands beside it.
    await box(page, "Word for one Task").fill("");
    await press(page, "Save words");
    await expect(box(page, "Word for several Tasks")).toHaveValue("");

    await page.goto("/set-roles");
    await expect(page.getByRole("cell", { name: "Work: jobs and tasks" })).toBeVisible();
    await page.goto("/set-locations");
    await expect(page.getByRole("button", { name: "Add branch" })).toBeVisible();
    await expect(page.getByRole("columnheader", { name: "Counter" })).toBeVisible();
    await page.goto("/set-teams");
    await expect(page.getByRole("button", { name: "New crew" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Crew groups" })).toBeVisible();
    await page.goto("/mon-all-devices");
    await expect(page.getByText("Every device, one panel per branch.")).toBeVisible();

    // Only this customer's words change, and people without the right see them too.
    await openAs(page, "manager", "/set-locations", customer);
    await expect(page.getByRole("columnheader", { name: "Counter" })).toBeVisible();
    await openAs(page, "admin", "/set-locations");
    await expect(page.getByRole("columnheader", { name: "Area" })).toBeVisible();

    await openAs(page, "admin", "/set-terms", customer);
    await press(page, "Reset");
    await expect(toast(page)).toHaveText("Product words restored");
    await expect(box(page, "Word for one Project")).toHaveValue("");
    expect(await sql("select word from public.terminology where entity_id = $1", [customer.id])).toEqual([]);
  });
});

test.describe("Role Master", () => {
  const choose = (page: Page, name: string) =>
    page.getByRole("group", { name: "Role" }).getByRole("button", { name, exact: true }).click();

  test("a new role starts as a copy, and can be renamed and deleted", async ({ page }) => {
    const { customer } = await openAs(page, "super_admin", "/set-roles");
    await press(page, "New role (copy of…)");
    await dialog(page).getByLabel("Name").fill("manager");
    await expect(dialog(page).getByLabel("Copy rights from").getByRole("option")).toHaveText([
      "Admin",
      "Manager",
      "Employee",
      "View Only",
    ]);
    await dialog(page).getByLabel("Copy rights from").selectOption("Manager");
    await save(page);
    await expect(dialog(page).getByText("Another role already has this name.")).toBeVisible();
    await dialog(page).getByLabel("Name").fill("Team Lead");
    await save(page);
    await expect(toast(page)).toHaveText("Role created");
    await expect(heading(page, "Team Lead · permissions")).toBeVisible();
    expect(await rightsOf(customer, "Team Lead")).toEqual(await rightsOf(customer, "Manager"));

    await press(page, "Rename");
    await dialog(page).getByLabel("Name").fill("Shift Lead");
    await save(page);
    await expect(heading(page, "Shift Lead · permissions")).toBeVisible();
    await press(page, "Delete");
    await save(page, "Delete");
    await expect(toast(page)).toHaveText("Role deleted");
    await expect(page.getByRole("button", { name: "Shift Lead" })).toHaveCount(0);

    await customer.add("employee");
    await choose(page, "Employee");
    await press(page, "Delete");
    await save(page, "Delete");
    await expect(dialog(page).getByText("1 person has this role. Give them another role first.")).toBeVisible();
  });

  test("the Super Admin role can't be edited, renamed or deleted", async ({ page }) => {
    await openAs(page, "super_admin", "/set-roles");
    await choose(page, "Super Admin");
    await expect(heading(page, "Super Admin · settings")).toBeVisible();
    for (const name of ["Rename", "Delete", "Interactive"])
      await expect(page.locator("main").getByRole("button", { name, exact: true })).toHaveCount(0);
    await expect(page.locator("main").getByRole("combobox")).toHaveCount(0);
    // Two-factor, and the AI connector, which this role always has.
    await expect(page.getByRole("switch", { name: /for Super Admin$/ })).toHaveCount(2);
    const connector = page.getByRole("switch", { name: "AI connector for Super Admin" });
    await expect(connector).toBeChecked();
    await expect(connector).toBeDisabled();
  });

  test("sensitive rights start switched off, and rights are changed one by one", async ({ page }) => {
    const { customer } = await openAs(page, "super_admin", "/set-roles");
    const live = page.getByRole("switch", { name: "Live view, on-demand screenshot, record button for Manager" });
    // Every sensitive right of every role but Super Admin, who always has them.
    for (const right of await page.getByRole("row", { name: /^★/ }).getByRole("switch").all())
      await expect(right).not.toBeChecked();
    await flip(live);
    await expect(toast(page)).toHaveText("Manager: Live view, on-demand screenshot, record button on · logged");
    await expect(live).toBeChecked();
    expect(await rightsOf(customer, "Manager")).toContain("live.start");

    await choose(page, "Manager");
    const alerts = page.getByLabel("Alerts (view / act) for Manager");
    await expect(alerts).toHaveValue("2");
    await alerts.selectOption("V");
    await expect(toast(page)).toHaveText("Manager: rights saved · logged");
    await expect.poll(() => rightsOf(customer, "Manager")).not.toContain("alerts.decide");
    expect(await rightsOf(customer, "Manager")).toContain("alerts.view");
    await page.reload();
    await choose(page, "Manager");
    await expect(alerts).toHaveValue("1");
  });

  test("an Admin can't grant a right they don't hold", async ({ page }) => {
    const { customer } = await openAs(page, "admin", "/set-roles");
    const live = page.getByRole("switch", { name: "Live view, on-demand screenshot, record button for Manager" });
    await expect(live).toBeDisabled();
    // The page is open while the Admin loses a right.
    const approve = page.getByRole("switch", { name: "Approve timesheets for Manager" });
    await choose(page, "Manager");
    await expect(approve).toBeEnabled();
    await sql(
      `delete from public.role_permissions g using public.roles r
       where r.id = g.role_id and r.entity_id = $1 and r.base = 'admin' and g.permission = 'timesheets.decide'`,
      [customer.id],
    );
    await flip(approve);
    await expect(toast(page)).toHaveText("You can only give or take rights that you have yourself.");
    await expect(approve).toBeChecked();
  });

  test("mode, two-factor and approver are set for the chosen role", async ({ page }) => {
    const customer = await newCustomer();
    const helper = await customer.add("manager", { firstName: "Divya" });
    await openAs(page, "admin", "/set-roles", customer);
    await choose(page, "Employee");
    const modes = page.getByRole("group", { name: "Default monitoring mode" });
    const other = (await roleNamed(customer, "Employee")).default_mode === "background" ? "Interactive" : "Background";
    await modes.getByRole("button", { name: other }).click();
    await expect(modes.getByRole("button", { name: other })).toHaveAttribute("aria-pressed", "true");
    await expect.poll(async () => (await roleNamed(customer, "Employee")).default_mode).toBe(other.toLowerCase());

    const approver = page.getByLabel("Approver for this role");
    await approver.selectOption("Divya Test (Manager)");
    await expect(toast(page)).toHaveText("Approver saved");
    await sql("update public.users set status = 'deactivated' where id = $1", [helper.id]);
    await page.reload();
    await choose(page, "Employee");
    await expect(approver.locator("option:checked")).toHaveText("Divya Test (Manager)");
    await choose(page, "View Only");
    await expect(page.getByText("No approver is set for this role.")).toBeVisible();

    await flip(page.getByRole("switch", { name: "Two-factor for View Only" }));
    await expect(page.getByRole("dialog", { name: "Two-factor: View Only" })).toBeVisible();
    await save(page, "Cancel");

    // Nobody changes their own monitoring settings.
    await choose(page, "Admin");
    await expect(modes).toHaveCount(0);
    await expect(setting(page, "People with this role").getByText("Omana Test")).toBeVisible();
  });
});
