import { createHash, randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { expect, test, type APIRequestContext } from "./test";
import { newCustomer, signIn, sql } from "./people";
import { fileStore, testCronSecret } from "./stand-ins";
import { menuGroup, menuLink } from "./menu";

/** A device as the Windows program behaves, through the site's own addresses. */
async function joinDevice(request: APIRequestContext, customer: string, pcName: string, tellsOwner?: true) {
  const programVersion = "0.1.0";
  const code = randomUUID();
  await sql("update public.enrolment_codes set cancelled_at = now() where entity_id = $1 and cancelled_at is null", [
    customer,
  ]);
  await sql("insert into public.enrolment_codes (entity_id, code_hash) values ($1, app.fingerprint($2))", [
    customer,
    code,
  ]);
  const joined = await request.post("/api/device/enrol", {
    data: {
      requestId: randomUUID(),
      enrolmentCode: code,
      pcName,
      windowsVersion: "10.0.19045",
      programVersion,
    },
  });
  expect(joined.status()).toBe(200);
  const headers = { Authorization: `Bearer ${((await joined.json()) as { deviceKey: string }).deviceKey}` };
  return {
    checkIn: async (minutesAhead = 0, windowsAccount?: string) => {
      const pcClock = new Date(Date.now() + minutesAhead * 60_000).toISOString();
      const account = windowsAccount && {
        name: windowsAccount,
        fingerprint: createHash("sha256").update(windowsAccount).digest("hex"),
      };
      const data = { settingsVersion: 0, programVersion, pcClock, account, tellsOwner };
      expect((await request.post("/api/device/check-in", { headers, data })).status()).toBe(200);
    },
    isRefused: async () => {
      const data = { settingsVersion: 0, programVersion, pcClock: new Date().toISOString() };
      return (await request.post("/api/device/check-in", { headers, data })).status() === 401;
    },
    stopped: async (times: number) => {
      const events = Array.from({ length: times }, () => ({
        id: randomUUID(),
        kind: "tamper",
        at: new Date().toISOString(),
      }));
      const data = { batchId: randomUUID(), events };
      expect((await request.post("/api/device/upload-batch", { headers, data })).status()).toBe(200);
    },
  };
}

/** A device records nothing without a paid seat. */
const payFor = (customer: string, devices: number) =>
  sql(
    `insert into public.subscriptions (entity_id, plan, device_seats, work_seats, price, device_price, work_price, currency, term_start,
       term_end) values ($1, 'both', $2, 5, 'custom', 450, 90, 'INR', '2026-12-01', '2027-11-30')`,
    [customer, devices],
  );

/** The customer's device as it is once an Admin has given it to a person. */
const setUpFor = (customer: string, person: string) =>
  sql(
    `update public.devices p set seat_state = 'ok', device_use = 'personal', ownership = 'company', person_id = u.id,
       location_id = u.home_location_id, area_id = u.area_id
     from public.users u where u.id = $2 and p.entity_id = $1`,
    [customer, person],
  );

test("a device that joins shows as Unassigned and online, then its wrong clock and its stops", async ({
  page,
  request,
}) => {
  const customer = await newCustomer();
  const owner = await customer.add("super_admin");
  await signIn(page, owner.username);
  await expect(page.getByRole("heading", { name: "Yesterday's summary" })).toBeVisible();
  await menuGroup(page, "Devices").click();
  await expect(page.getByText("No devices yet. Download the program and install it on a device.")).toBeVisible();

  const device = await joinDevice(request, customer.id, "NEW-PC-07");
  await device.checkIn();
  await page.reload();
  const row = page.getByRole("row", { name: /DEV-001/ });
  await expect(page.getByRole("heading", { name: "Unassigned · 1 device" })).toBeVisible();
  await expect(row).toContainText("NEW-PC-07");
  await expect(row).toContainText("Unassigned");
  await expect(row).toContainText("Online");
  await expect(menuLink(page, "All Devices").locator(".m-count")).toHaveText("1");
  await expect(menuGroup(page, "Devices").locator(".m-count")).toHaveText("1");

  await device.checkIn(12);
  await device.stopped(3);
  await page.reload();
  await expect(row).toContainText("Clock 12 min off");
  await page.getByRole("link", { name: "DEV-001" }).click();
  await expect(page).toHaveURL(/\/device-DEV-001$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("DEV-001 · NEW-PC-07");
  await expect(page.getByText("Clock is 12 minutes off. Times shown use server time.")).toBeVisible();
  await expect(page.getByText("3 stops today")).toBeVisible();
  await expect(page.getByText("0.1.0 · protected service")).toBeVisible();
  await page.locator("main").getByRole("link", { name: "All Devices" }).click();
  await expect(row).toBeVisible();
});

test("the filters choose what the list shows", async ({ page, request }) => {
  const customer = await newCustomer();
  const owner = await customer.add("super_admin");
  await (await joinDevice(request, customer.id, "FIRST")).checkIn();
  await joinDevice(request, customer.id, "NEVER-SEEN");
  await signIn(page, owner.username);
  await expect(page.getByRole("heading", { name: "Yesterday's summary" })).toBeVisible();
  await page.goto("/mon-all-devices");
  await expect(page.getByRole("row", { name: /DEV-00/ })).toHaveCount(2);
  await page.getByRole("button", { name: "Offline" }).click();
  await expect(page.getByRole("button", { name: "Offline" })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("row", { name: /DEV-00/ })).toHaveCount(1);
  await expect(page.getByRole("row", { name: /NEVER-SEEN/ })).toBeVisible();
  await page.getByRole("button", { name: "Shared" }).click();
  await expect(page.getByText("No devices match this filter.")).toBeVisible();
});

test("an Employee finds no such page, and nobody opens another customer's device", async ({ page, request }) => {
  const [ours, theirs] = [await newCustomer(), await newCustomer("Other Traders")];
  await joinDevice(request, ours.id, "OURS");
  await joinDevice(request, theirs.id, "THEIRS-1");
  await joinDevice(request, theirs.id, "THEIRS-2");
  const missing = page.getByRole("heading", { name: "Page not found" });

  await signIn(page, (await ours.add("employee")).username);
  await expect(page.getByRole("heading", { level: 1, name: "My Work" })).toBeVisible();
  for (const address of ["/mon-all-devices", "/device-DEV-001", "/DEVICE-DEV-001"]) {
    await page.goto(address);
    await expect(missing).toBeVisible();
    await expect(page.locator(".side")).not.toContainText("Devices");
  }

  await page.context().clearCookies();
  await signIn(page, (await ours.add("admin")).username);
  await expect(page.getByRole("heading", { name: "Yesterday's summary" })).toBeVisible();
  await page.goto("/device-DEV-001");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("DEV-001 · OURS");
  await page.goto("/PC-pc-001");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("DEV-001 · OURS");
  for (const address of ["/device-DEV-002", "/device-DEV-1", `/device-DEV-${"1".repeat(5000)}`]) {
    await page.goto(address);
    await expect(missing).toBeVisible();
  }
});

test("a role without monitoring opens no device, whatever else it may do", async ({ page, request }) => {
  const customer = await newCustomer();
  await joinDevice(request, customer.id, "HIDDEN");
  const admin = await customer.add("admin");
  await sql(
    `delete from public.role_permissions where permission = 'monitoring.view'
       and role_id = (select id from public.roles where entity_id = $1 and base = 'admin')`,
    [customer.id],
  );
  await signIn(page, admin.username);
  await expect(page.getByRole("heading", { level: 1, name: "My Work" })).toBeVisible();
  await page.goto("/mon-all-devices");
  await expect(page.getByRole("heading", { name: "Page not found" })).toBeVisible();
});

test("Devices that are set up stand under their location with their person, however many there are", async ({
  page,
}) => {
  const customer = await newCustomer();
  const owner = await customer.add("super_admin", { firstName: "Meera" });
  await payFor(customer.id, 1002);
  await sql(
    `with place as (
       insert into public.locations (entity_id, name, short_name) values ($1, 'Branch', 'BR') returning id
     ), area as (
       insert into public.areas (entity_id, location_id, name) select $1, id, 'Stores' from place returning id, location_id
     )
     insert into public.devices (entity_id, sequence, windows_name, windows_version, program_version, seat_state, device_use,
       ownership, person_id, location_id, area_id, last_seen_at)
     select $1, n, 'PC-NAME-' || n, '10.0', '0.1.0', 'ok', case n when 1 then 'personal' else 'shared' end,
       case n when 1 then 'employee' else 'company' end, u.id, coalesce(u.home_location_id, area.location_id),
       coalesce(u.area_id, area.id), now()
     from generate_series(1, 1002) n cross join area left join public.users u on u.id = $2 and n = 1`,
    [customer.id, owner.id],
  );
  await signIn(page, owner.username);
  await expect(page.getByRole("heading", { name: "Yesterday's summary" })).toBeVisible();
  await page.goto("/mon-all-devices");
  await expect(page.locator("main h2")).toHaveText(["Branch · 1001 devices"]);
  await expect(page.getByText("1 to 50 of 1002")).toBeVisible();
  await page.goto("/mon-all-devices?page=21");
  await expect(page.locator("main h2")).toHaveText(["Branch · 1001 devices", "Head Office · 1 device"]);
  await expect(page.getByRole("button", { name: "Next" })).toBeDisabled();
  const row = page.getByRole("row", { name: /DEV-001 / });
  await expect(row).toContainText(/Sales\s*One person\s*Employee-owned BYOD\s*Meera Test\s*Not in work account/);
  await page.goto("/device-DEV-001");
  // While the page arrives, its heading waits hidden beside the loading one.
  const head = page.locator(".page-head").filter({ visible: true });
  await expect(head).toContainText("Head Office › Sales");
  await expect(head).toContainText("One-person device · Employee-owned (BYOD: bring your own device)");
  await expect(page.getByText("In sync")).toBeVisible();
});

test("an Admin says in their own words what a device is, and finds it by them", async ({ page, request }) => {
  const customer = await newCustomer();
  await joinDevice(request, customer.id, "FRONT-DESK");
  await sql(
    `insert into public.device_hardware (entity_id, device_id, seen_from, windows, form)
     select entity_id, id, now(), 'Windows 11 Pro 23H2', 'mini' from public.devices where entity_id = $1`,
    [customer.id],
  );
  await signIn(page, (await customer.add("admin")).username);
  await expect(page.getByRole("heading", { name: "Yesterday's summary" })).toBeVisible();
  await page.goto("/device-DEV-001");
  const hardware = page.locator(".card", { has: page.getByRole("heading", { name: "Hardware inventory" }) });
  const says = (fact: string) => hardware.getByText(fact, { exact: true }).locator("xpath=following-sibling::dd[1]");
  await expect(says("Device type")).toHaveText("Computer");
  await expect(says("Desktop or laptop")).toHaveText("Mini computer");
  await expect(says("Operating system")).toHaveText("Windows 11 Pro 23H2");
  await expect(says("Description")).toHaveText("—");

  await page.getByRole("button", { name: "Edit details" }).click();
  const details = page.getByRole("dialog", { name: "Details of DEV-001" });
  await expect(details.getByLabel("Desktop or laptop")).toHaveValue("");
  await expect(details.getByText("As detected: Mini computer")).toBeAttached();
  await expect(details.getByText(/mobile/i)).toHaveCount(0);
  await details.getByLabel("Description").fill("Front desk, billing");
  await details.getByLabel("Desktop or laptop").selectOption("Laptop");
  await details.getByRole("button", { name: "Save" }).click();
  await expect(says("Description")).toHaveText("Front desk, billing");
  await expect(says("Desktop or laptop")).toHaveText("Laptop (set by an Admin)");
  // The search says why it found it.
  await page.goto("/search?q=billing");
  await expect(page.getByRole("link", { name: /DEV-001/ })).toBeVisible();
  await expect(page.getByText(/· Front desk, billing$/)).toBeVisible();
  // Nothing offers a type that has no program yet.
  await page.goto("/mon-all-devices");
  await expect(page.getByRole("link", { name: /DEV-001/ }).first()).toBeVisible();
  await expect(page.getByText(/mobile/i)).toHaveCount(0);
});

test("an Admin closes a gap in the names of the devices", async ({ page, request }) => {
  const customer = await newCustomer();
  const admin = await customer.add("admin");
  for (const name of ["FIRST", "TWICE", "THIRD", "FOURTH"]) await joinDevice(request, customer.id, name);
  await sql("select app.retire_device(p) from public.devices p where p.entity_id = $1 and p.number = 'DEV-002'", [
    customer.id,
  ]);
  await signIn(page, admin.username);
  await expect(page.getByRole("heading", { name: "Yesterday's summary" })).toBeVisible();
  const change = async (from: string, to: string) => {
    await page.goto(`/device-${from}`);
    await page.getByRole("button", { name: "Edit details" }).click();
    const details = page.getByRole("dialog", { name: `Details of ${from}` });
    await details.getByLabel("Device name").fill(to);
    await details.getByRole("button", { name: "Save" }).click();
    return details;
  };
  const refused = await change("DEV-004", "DEV-003");
  await expect(refused.getByText("Another device has this name. Change that one first.")).toBeVisible();
  await refused.getByLabel("Device name").fill("4");
  await refused.getByRole("button", { name: "Save" }).click();
  await expect(
    refused.getByText("Use 1 to 12 letters and digits, with at least one letter. Hyphens go between them."),
  ).toBeVisible();
  const heading = page.getByRole("heading", { level: 1 });
  await change("DEV-003", "dev-002");
  await expect(heading).toHaveText("DEV-002 · THIRD");
  await expect(page).toHaveURL(/\/device-DEV-002$/);
  await change("DEV-004", "DEV-003");
  await expect(heading).toHaveText("DEV-003 · FOURTH");
  const inventory = page.locator(".card", { has: page.getByRole("heading", { name: "Hardware inventory" }) });
  await expect(
    inventory.getByText("Device name", { exact: true }).locator("xpath=following-sibling::dd[1]"),
  ).toHaveText("DEV-003");
  // The last one's earlier number leads to it, and the one that ended kept its page.
  await page.goto("/device-DEV-004");
  await expect(heading).toHaveText("DEV-003 · FOURTH");
  await expect(page).toHaveURL(/\/device-DEV-003$/);
  await page.goto("/device-DEV-002-OLD");
  await expect(heading).toHaveText("DEV-002-OLD · TWICE");
  await page.goto("/mon-all-devices");
  await expect(page.getByRole("link", { name: /^DEV-\d+/ })).toHaveText([/DEV-001/, /DEV-002/, /DEV-003/]);
});

test("links from before PCs became devices still lead to the same pages", async ({ page, request }) => {
  const customer = await newCustomer();
  await joinDevice(request, customer.id, "FRONT-DESK");
  const owner = await customer.add("super_admin");
  // As in an old email, by someone who isn't signed in yet.
  await page.goto("/pc-PC-001?from=email");
  await expect(page).toHaveURL(/\/sign-in\?next=%2Fdevice-PC-001%3Ffrom%3Demail/);
  await signIn(page, owner.username);
  await expect(page.getByRole("heading", { name: "Yesterday's summary" })).toBeVisible();
  for (const [before, now, heading] of [
    ["/pc-PC-001?from=email", "/device-DEV-001", "DEV-001 · FRONT-DESK"],
    ["/mon-pcs?page=1", "/mon-all-devices?page=1", "All Devices"],
    ["/mon-devices?tab=scans", "/mon-peripherals?tab=scans", "Scans, USB and clipboard"],
    ["/report-pcs", "/report-devices", /./],
  ] as const) {
    await page.goto(before);
    await expect(page).toHaveURL(`http://127.0.0.1:3100${now}`);
    await expect(page.getByRole("heading", { level: 1 }).filter({ visible: true })).toHaveText(heading);
  }
});

test("a sign-in link can't lead to another website", async ({ page }) => {
  const customer = await newCustomer();
  await signIn(page, (await customer.add("super_admin")).username);
  await expect(page.getByRole("heading", { name: "Yesterday's summary" })).toBeVisible();
  await page.goto(`/sign-in?next=${encodeURIComponent("/device-/..//example.com")}`);
  await expect(page.getByRole("heading", { name: "Yesterday's summary" })).toBeVisible();
  expect(new URL(page.url()).hostname).toBe("127.0.0.1");
});

test("a visitor who isn't signed in is asked to, and then gets the device they wanted", async ({ page, request }) => {
  const customer = await newCustomer();
  await joinDevice(request, customer.id, "WANTED");
  const owner = await customer.add("super_admin");
  await page.goto("/device-DEV-001");
  await expect(page).toHaveURL(/\/sign-in\?next=%2Fdevice-DEV-001/);
  await page.getByLabel("Username or email", { exact: true }).fill(owner.username);
  await page.getByLabel("Password", { exact: true }).fill("Made-up-1");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("DEV-001 · WANTED");
});

test("an Admin sets a new device up for a person, and then for several", async ({ page, request }) => {
  const customer = await newCustomer();
  const admin = await customer.add("admin", { firstName: "Meera" });
  await customer.add("employee", { firstName: "Karthik" });
  await payFor(customer.id, 1);
  const device = await joinDevice(request, customer.id, "SALES-01");
  await device.checkIn();
  await signIn(page, admin.username);
  await expect(page.getByRole("heading", { name: "Yesterday's summary" })).toBeVisible();
  await page.goto("/device-DEV-001");
  await page.getByRole("button", { name: "Set up now" }).click();
  const setUp = page.getByRole("dialog", { name: "Set up DEV-001" });

  // Only what belongs to the choice shows.
  await expect(setUp.getByLabel("Person")).toBeVisible();
  await expect(setUp.getByLabel("Area")).toBeHidden();
  await expect(setUp.getByLabel("Add accounts by name")).toBeHidden();
  await setUp.getByRole("button", { name: "Save" }).click();
  await expect(setUp.getByText("Couldn't save. A one-person device needs a person.")).toBeVisible();
  await expect(setUp.getByLabel("Person")).toBeFocused();
  await setUp.getByLabel("Used by").selectOption("Shared");
  await expect(setUp.getByLabel("Person")).toBeHidden();
  await setUp.getByRole("button", { name: "Save" }).click();
  await expect(setUp.getByText("Choose one from the list.")).toBeVisible();
  await expect(setUp.getByLabel("Area")).toBeFocused();
  await setUp.getByLabel("Used by").selectOption("One person");
  await setUp.getByLabel("Person").selectOption("Karthik Test");
  await setUp.getByRole("button", { name: "Save" }).click();
  await expect(page.locator(".toast.on")).toHaveText("Saved · reaches the device within 1 minute");
  await expect(setUp).toBeHidden();
  const facts = page.locator("section", { has: page.getByRole("heading", { name: "Set-up" }) });
  await expect(facts).toContainText("Sales (from the person)");
  await expect(facts.getByRole("link", { name: "Karthik Test" })).toBeVisible();
  await expect(facts).toContainText("Not confirmed yet");
  await expect(page.getByText("Unassigned.")).toBeHidden();
  await expect(page.getByRole("button", { name: "Edit set-up" })).toBeFocused();

  // The program now names the Windows account in use.
  await device.checkIn(0, "SALES\\karthik");
  await page.getByRole("button", { name: "Edit set-up" }).click();
  await setUp.getByLabel("Used by").selectOption("Several people");
  await setUp.getByRole("button", { name: "Save" }).click();
  await expect(setUp).toBeHidden();
  const panel = (title: string) => page.locator(".card", { has: page.getByRole("heading", { name: title }) });
  const account = panel("Windows accounts").getByRole("row", { name: /karthik/ });
  await expect(account).toContainText("Not matched");
  await expect(account).toContainText("In use");
  await account.getByRole("button", { name: "Match karthik" }).click();
  const match = page.getByRole("dialog", { name: "Match karthik" });
  await match.getByRole("button", { name: "Save" }).click();
  await expect(match.getByText("Choose a person.")).toBeVisible();
  await match.getByLabel("Person").selectOption({ label: "Karthik Test · Interactive" });
  await match.getByRole("button", { name: "Save" }).click();
  await expect(page.locator(".toast.on")).toHaveText("karthik matched");
  await expect(account).toContainText("Karthik Test");
  await expect(panel("Who used this device").getByRole("row", { name: /Karthik Test Windows account/ })).toContainText(
    "Until now",
  );
  await page.getByRole("button", { name: "Edit set-up" }).click();
  await setUp.getByLabel("Used by").selectOption("Shared");
  await expect(setUp.getByText("Its Windows accounts will no longer be matched to people.")).toBeVisible();
  await setUp.getByRole("button", { name: "Cancel" }).click();
  await setUp.getByRole("button", { name: "Leave without saving" }).click();

  await page.goto("/mon-all-devices");
  await expect(page.getByRole("row", { name: /DEV-001/ })).toContainText("1 account");
});

test("an Admin is told before a device gets a use for which no seat is free", async ({ page, request }) => {
  const customer = await newCustomer();
  const admin = await customer.add("admin");
  await customer.add("employee", { firstName: "Karthik" });
  await payFor(customer.id, 1);
  await sql("update public.subscriptions set device_seats = 0, shared_seats = 1 where entity_id = $1", [customer.id]);
  await joinDevice(request, customer.id, "COUNTER-01");
  await signIn(page, admin.username);
  await expect(page.getByRole("heading", { name: "Yesterday's summary" })).toBeVisible();
  await page.goto("/device-DEV-001");
  await page.getByRole("button", { name: "Set up now" }).click();
  const setUp = page.getByRole("dialog", { name: "Set up DEV-001" });
  const noSeat = setUp.getByRole("status").getByText("No monitored device seat is free.");
  await expect(noSeat).toBeVisible();
  await setUp.getByLabel("Used by").selectOption("Shared");
  await expect(noSeat).toHaveCount(0);
  await setUp.getByLabel("Area").selectOption({ index: 1 });
  await setUp.getByRole("button", { name: "Save" }).click();
  await expect(setUp).toBeHidden();
  await expect(page.getByText("Waiting for seat.")).toHaveCount(0);

  await page.getByRole("button", { name: "Edit set-up" }).click();
  await setUp.getByLabel("Used by").selectOption("One person");
  await expect(noSeat).toBeVisible();
  await setUp.getByLabel("Person").selectOption("Karthik Test");
  await setUp.getByRole("button", { name: "Save" }).click();
  await expect(setUp).toBeHidden();
  await expect(page.getByText("Waiting for seat.", { exact: true })).toBeVisible();
});

test("on an employee's own device the other Windows accounts are forgotten", async ({ page, request }) => {
  const customer = await newCustomer();
  const owner = await customer.add("super_admin");
  const employee = await customer.add("employee", { firstName: "Neha" });
  await sql("update public.users set is_monitored = false where id = $1", [employee.id]);
  await payFor(customer.id, 1);
  const device = await joinDevice(request, customer.id, "NEHA-LAPTOP");
  await setUpFor(customer.id, owner.id);
  await device.checkIn(0, "NEHA-LAPTOP\\family");
  await signIn(page, owner.username);
  await expect(page.getByRole("heading", { name: "Yesterday's summary" })).toBeVisible();
  await page.goto("/device-DEV-001");
  await expect(page.getByText("NEHA-LAPTOP\\family")).toBeVisible();
  await page.getByRole("button", { name: "Edit set-up" }).click();
  const setUp = page.getByRole("dialog", { name: "Set up DEV-001" });
  await setUp.getByLabel("Person").selectOption("Neha Test (not monitored)");
  await setUp.getByLabel("Ownership").selectOption("Employee-owned");
  // All accounts of an employee's own device are never offered.
  await expect(setUp.getByLabel("Monitored accounts").locator("option")).toHaveText(["Selected accounts only"]);
  await expect(setUp.getByText("An account without a tick is deleted here, with its name.")).toBeVisible();
  await setUp.getByRole("button", { name: "Save" }).click();
  await expect(setUp.getByText("Tick or type at least one account.")).toBeVisible();
  await setUp.getByLabel("Add accounts by name").fill("neha.work");
  await setUp.getByRole("button", { name: "Save" }).click();
  await expect(page.locator(".toast.on")).toHaveText(
    "Saved. This person is not monitored, so nothing is recorded for them.",
  );
  await expect(page.getByText("Neha Test is not monitored.")).toBeVisible();
  await expect(page.getByText("neha.work")).toBeVisible();
  await expect(page.getByText("family")).toHaveCount(0);
  await expect(page.getByText("Nothing else is collected on an employee-owned device.")).toHaveCount(0);
});

test("a company's laptop with private accounts: only the ticked account is monitored", async ({ page, request }) => {
  const customer = await newCustomer();
  const owner = await customer.add("super_admin");
  const employee = await customer.add("employee", { firstName: "Neha" });
  await payFor(customer.id, 1);
  const device = await joinDevice(request, customer.id, "SALES-LAPTOP", true);
  await setUpFor(customer.id, employee.id);
  await device.checkIn(0, "SALES-LAPTOP\\family");
  await device.checkIn(0, "SALES-LAPTOP\\neha");
  await signIn(page, owner.username);
  await expect(page.getByRole("heading", { name: "Yesterday's summary" })).toBeVisible();
  await page.goto("/device-DEV-001");
  const facts = page.locator("section", { has: page.getByRole("heading", { name: "Set-up" }) });
  await expect(facts).toContainText("All, also new ones");
  await page.getByRole("button", { name: "Edit set-up" }).click();
  const setUp = page.getByRole("dialog", { name: "Set up DEV-001" });

  // The company's own shared device is for work alone.
  await setUp.getByLabel("Used by").selectOption("Shared");
  await expect(setUp.getByLabel("Monitored accounts").locator("option")).toHaveText(["All accounts"]);
  await setUp.getByLabel("Used by").selectOption("One person");
  await setUp.getByLabel("Monitored accounts").selectOption("Selected accounts only");
  await expect(setUp.getByText("USB devices, printing, scans, network")).toBeVisible();
  await setUp.getByLabel("neha", { exact: true }).check();
  await setUp.getByRole("button", { name: "Save" }).click();
  await expect(page.locator(".toast.on")).toHaveText("Saved · capture on other accounts stopped at once");
  await expect(facts).toContainText("Company-owned");
  await expect(facts).toContainText("SALES-LAPTOP\\neha");
  await expect(page.getByText("family")).toHaveCount(0);

  // A private account is in use now. Nobody learns which one.
  await device.checkIn(0, "SALES-LAPTOP\\family");
  await page.reload();
  await expect(page.getByText("Not in work account").first()).toBeVisible();
  await expect(page.getByText("family")).toHaveCount(0);

  // What is ticked now stands there again, and can go back to all accounts.
  await page.getByRole("button", { name: "Edit set-up" }).click();
  await expect(setUp.getByLabel("neha", { exact: true })).toBeChecked();
  await setUp.getByLabel("Monitored accounts").selectOption("All accounts");
  await expect(setUp.getByLabel("neha", { exact: true })).toBeHidden();
  await expect(setUp.getByText("also those that were private until now")).toBeVisible();
  await setUp.getByRole("button", { name: "Save" }).click();
  await expect(setUp).toBeHidden();
  await expect(facts).toContainText("All, also new ones");
});

test("a device whose program is too old for private accounts says that it waits", async ({ page, request }) => {
  const customer = await newCustomer();
  const owner = await customer.add("super_admin");
  await payFor(customer.id, 1);
  const device = await joinDevice(request, customer.id, "OLD-LAPTOP");
  await setUpFor(customer.id, owner.id);
  await device.checkIn(0, "OLD-LAPTOP\\meera");
  await signIn(page, owner.username);
  await expect(page.getByRole("heading", { name: "Yesterday's summary" })).toBeVisible();
  await page.goto("/device-DEV-001");
  await page.getByRole("button", { name: "Edit set-up" }).click();
  const setUp = page.getByRole("dialog", { name: "Set up DEV-001" });
  await setUp.getByLabel("Monitored accounts").selectOption("Selected accounts only");
  await expect(setUp.getByText("DayDesk on this device is too old for private accounts.")).toBeVisible();
  await setUp.getByLabel("meera", { exact: true }).check();
  await setUp.getByRole("button", { name: "Save" }).click();
  await expect(setUp).toBeHidden();
  await expect(page.getByText("Waiting for an update.")).toBeVisible();
});

test("a Manager sees a device of their people, without the buttons that change it", async ({ page, request }) => {
  const customer = await newCustomer();
  const [manager, member] = [await customer.add("manager"), await customer.add("employee", { firstName: "Karthik" })];
  await joinDevice(request, customer.id, "SALES-01");
  await setUpFor(customer.id, member.id);
  await sql(
    `with team as (insert into public.teams (entity_id, name, manager_id) values ($1, 'Sales', $2) returning id)
     insert into public.team_members (entity_id, team_id, user_id) select $1, id, $3 from team`,
    [customer.id, manager.id, member.id],
  );
  await signIn(page, manager.username);
  await expect(page.getByRole("heading", { name: "Yesterday's summary" })).toBeVisible();
  await page.goto("/device-DEV-001");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("DEV-001 · SALES-01");
  await expect(page.getByRole("heading", { name: "Hardware inventory" })).toBeVisible();
  await expect(page.getByText("Hardware details not received yet.")).toBeVisible();
  await expect(page.locator("main").getByRole("button")).toHaveCount(0);
});

const tick = (request: APIRequestContext) =>
  request.get("/api/jobs", { headers: { authorization: `Bearer ${testCronSecret}` } });

test("an Admin downloads the installer, and its name lets a new device join. The one before stops", async ({
  page,
  request,
}) => {
  // The scheduler fetches the newest version into the file store.
  expect((await tick(request)).status()).toBe(200);
  const customer = await newCustomer();
  const admin = await customer.add("admin");
  await signIn(page, admin.username);
  await expect(page.getByRole("heading", { name: "Yesterday's summary" })).toBeVisible();
  await page.goto("/mon-all-devices");
  const popup = page.getByRole("dialog", { name: "Download the DayDesk program" });
  const open = () => page.locator("main").getByRole("button", { name: "Download installer" }).first().click();
  const press = () => popup.getByRole("button", { name: "Download installer" }).click();
  const get = async () => {
    await expect(popup.getByText("0.1.7")).toBeVisible();
    await expect(popup.getByText("3 MB")).toBeVisible();
    await expect(popup).toContainText("One installer with Test Traders built in.");
    const [file] = await Promise.all([page.waitForEvent("download"), press()]);
    await expect(popup).toHaveCount(0);
    await expect(page.getByText("Download started. Your browser shows how far it is.")).toBeVisible();
    // The browser gets it straight from the store, by an ordinary link that ends after 5 minutes.
    const link = new URL(file.url());
    expect(link.origin).toBe(fileStore.FILE_STORE_ADDRESS);
    expect(link.searchParams.get("X-Amz-Expires")).toBe("300");
    const inside = await readFile(await file.path());
    expect([inside.length, inside.subarray(0, 14).toString()]).toEqual([3_000_000, "made upmade up"]);
    return /^DayDeskSetup-([0-9a-f]{32})\.exe$/.exec(file.suggestedFilename())![1]!;
  };
  const join = async (enrolmentCode: string) => {
    const device = { pcName: "FRONT-01", windowsVersion: "10.0.19045", programVersion: "0.1.7" };
    const data = { requestId: randomUUID(), enrolmentCode, ...device };
    return (await request.post("/api/device/enrol", { data })).status();
  };
  await open();
  const first = await get();
  await expect(page).toHaveURL(/\/mon-all-devices$/);
  // One that can't begin changes nothing, and the pop-up stays for another try.
  await open();
  await page.route("**/mon-all-devices", (route) =>
    route.request().method() === "POST" ? route.abort("connectionreset") : route.continue(),
  );
  await press();
  await expect(popup.getByRole("alert")).toHaveText("Couldn't download the installer. Try again.");
  expect(await join(first)).toBe(200);
  await page.unroute("**/mon-all-devices");
  const second = await get();
  expect(await join(first)).toBe(401);
  expect(await join(second)).toBe(200);
  await page.reload();
  await expect(page.getByRole("row", { name: /DEV-001/ })).toContainText("FRONT-01");
  expect(
    await sql(
      "select count(*)::int as made from public.audit_log where entity_id = $1 and action = 'Installer code renewed'",
      [customer.id],
    ),
  ).toEqual([{ made: 2 }]);
});

test("the installer is only for people who may have it", async ({ page }) => {
  const customer = await newCustomer();
  const manager = await customer.add("manager");
  await signIn(page, manager.username);
  await expect(page.getByRole("heading", { name: "Yesterday's summary" })).toBeVisible();
  await page.goto("/mon-all-devices");
  await expect(page.getByText("No devices to show yet.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Download installer" })).toHaveCount(0);
});

test("an Admin cancels a device's key: it is refused, and its page says that DayDesk can be uninstalled there", async ({
  page,
  request,
}) => {
  const customer = await newCustomer();
  const [admin, member] = [await customer.add("admin"), await customer.add("employee")];
  await payFor(customer.id, 1);
  const device = await joinDevice(request, customer.id, "LOST-01");
  await setUpFor(customer.id, member.id);
  await device.checkIn();
  await signIn(page, admin.username);
  await expect(page.getByRole("heading", { name: "Yesterday's summary" })).toBeVisible();
  await page.goto("/device-DEV-001");
  await page.getByRole("button", { name: "Cancel key" }).click();
  const popup = page.getByRole("dialog", { name: "Cancel the key of DEV-001" });
  await popup.getByRole("button", { name: "Cancel", exact: true }).click();
  await device.checkIn();
  await page.getByRole("button", { name: "Cancel key" }).click();
  await popup.getByRole("button", { name: "Yes, cancel its key" }).click();
  await expect(page.locator(".toast.on")).toHaveText("Key cancelled · reaches the device within 1 minute when online");
  await expect(page.getByText("The key of this device was cancelled")).toBeVisible();
  await expect(page.getByRole("button", { name: /Cancel key|Edit set-up/ })).toHaveCount(0);
  expect(await device.isRefused()).toBe(true);
  expect(await sql("select seat_state, person_id from public.devices where entity_id = $1", [customer.id])).toEqual([
    { seat_state: "unassigned", person_id: null },
  ]);
});
