import { createHash, randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { expect, test, type APIRequestContext } from "./test";
import { newCustomer, signIn, sql } from "./people";
import { fileStore, testCronSecret } from "./stand-ins";

/** A PC as the Windows program behaves, through the site's own addresses. */
async function joinPc(request: APIRequestContext, customer: string, pcName: string) {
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
      programVersion: "0.1.0",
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
      const data = { settingsVersion: 0, programVersion: "0.1.0", pcClock, account };
      expect((await request.post("/api/device/check-in", { headers, data })).status()).toBe(200);
    },
    isRefused: async () => {
      const data = { settingsVersion: 0, programVersion: "0.1.0", pcClock: new Date().toISOString() };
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

/** A PC records nothing without a paid seat. */
const payFor = (customer: string, pcs: number) =>
  sql(
    `insert into public.subscriptions (entity_id, plan, pc_seats, work_seats, price, pc_price, work_price, currency, term_start,
       term_end) values ($1, 'both', $2, 5, 'custom', 450, 90, 'INR', '2026-12-01', '2027-11-30')`,
    [customer, pcs],
  );

/** The customer's PC as it is once an Admin has given it to a person. */
const setUpFor = (customer: string, person: string) =>
  sql(
    `update public.pcs p set seat_state = 'ok', pc_use = 'personal', ownership = 'company', person_id = u.id,
       location_id = u.home_location_id, area_id = u.area_id
     from public.users u where u.id = $2 and p.entity_id = $1`,
    [customer, person],
  );

test("a PC that joins shows as Unassigned and online, then its wrong clock and its stops", async ({
  page,
  request,
}) => {
  const customer = await newCustomer();
  const owner = await customer.add("super_admin");
  await signIn(page, owner.username);
  await expect(page.getByRole("heading", { name: "Yesterday's summary" })).toBeVisible();
  await page.getByRole("link", { name: "All PCs", exact: true }).click();
  await expect(page.getByText("No PCs yet. Download the program and install it on a PC.")).toBeVisible();

  const pc = await joinPc(request, customer.id, "NEW-PC-07");
  await pc.checkIn();
  await page.reload();
  const row = page.getByRole("row", { name: /PC-001/ });
  await expect(page.getByRole("heading", { name: "Unassigned · 1 PC" })).toBeVisible();
  await expect(row).toContainText("NEW-PC-07");
  await expect(row).toContainText("Unassigned");
  await expect(row).toContainText("Online");
  await expect(page.locator(".tree a", { hasText: "All PCs" }).locator(".count")).toHaveText("1");

  await pc.checkIn(12);
  await pc.stopped(3);
  await page.reload();
  await expect(row).toContainText("Clock 12 min off");
  await page.getByRole("link", { name: "PC-001" }).click();
  await expect(page).toHaveURL(/\/pc-PC-001$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("PC-001 · NEW-PC-07");
  await expect(page.getByText("Clock is 12 minutes off. Times shown use server time.")).toBeVisible();
  await expect(page.getByText("3 stops today")).toBeVisible();
  await expect(page.getByText("0.1.0 · protected service")).toBeVisible();
  await page.locator("main").getByRole("link", { name: "All PCs" }).click();
  await expect(row).toBeVisible();
});

test("the filters choose what the list shows", async ({ page, request }) => {
  const customer = await newCustomer();
  const owner = await customer.add("super_admin");
  await (await joinPc(request, customer.id, "FIRST")).checkIn();
  await joinPc(request, customer.id, "NEVER-SEEN");
  await signIn(page, owner.username);
  await expect(page.getByRole("heading", { name: "Yesterday's summary" })).toBeVisible();
  await page.goto("/mon-pcs");
  await expect(page.getByRole("row", { name: /PC-00/ })).toHaveCount(2);
  await page.getByRole("button", { name: "Offline" }).click();
  await expect(page.getByRole("button", { name: "Offline" })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("row", { name: /PC-00/ })).toHaveCount(1);
  await expect(page.getByRole("row", { name: /NEVER-SEEN/ })).toBeVisible();
  await page.getByRole("button", { name: "Shared" }).click();
  await expect(page.getByText("No PCs match this filter.")).toBeVisible();
});

test("an Employee finds no such page, and nobody opens another customer's PC", async ({ page, request }) => {
  const [ours, theirs] = [await newCustomer(), await newCustomer("Other Traders")];
  await joinPc(request, ours.id, "OURS");
  await joinPc(request, theirs.id, "THEIRS-1");
  await joinPc(request, theirs.id, "THEIRS-2");
  const missing = page.getByRole("heading", { name: "Page not found" });

  await signIn(page, (await ours.add("employee")).username);
  await expect(page.getByRole("heading", { level: 1, name: "My Work" })).toBeVisible();
  for (const address of ["/mon-pcs", "/pc-PC-001", "/PC-PC-001"]) {
    await page.goto(address);
    await expect(missing).toBeVisible();
    await expect(page.locator(".tree")).not.toContainText("PCs");
  }

  await page.context().clearCookies();
  await signIn(page, (await ours.add("admin")).username);
  await expect(page.getByRole("heading", { name: "Yesterday's summary" })).toBeVisible();
  await page.goto("/pc-PC-001");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("PC-001 · OURS");
  await page.goto("/PC-pc-001");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("PC-001 · OURS");
  for (const address of ["/pc-PC-002", "/pc-PC-1", `/pc-PC-${"1".repeat(5000)}`]) {
    await page.goto(address);
    await expect(missing).toBeVisible();
  }
});

test("a role without monitoring opens no PC, whatever else it may do", async ({ page, request }) => {
  const customer = await newCustomer();
  await joinPc(request, customer.id, "HIDDEN");
  const admin = await customer.add("admin");
  await sql(
    `delete from public.role_permissions where permission = 'monitoring.view'
       and role_id = (select id from public.roles where entity_id = $1 and base = 'admin')`,
    [customer.id],
  );
  await signIn(page, admin.username);
  await expect(page.getByRole("heading", { level: 1, name: "My Work" })).toBeVisible();
  await page.goto("/mon-pcs");
  await expect(page.getByRole("heading", { name: "Page not found" })).toBeVisible();
});

test("PCs that are set up stand under their location with their person, however many there are", async ({ page }) => {
  const customer = await newCustomer();
  const owner = await customer.add("super_admin", { firstName: "Meera" });
  await payFor(customer.id, 1002);
  await sql(
    `with place as (
       insert into public.locations (entity_id, name, short_name) values ($1, 'Branch', 'BR') returning id
     ), area as (
       insert into public.areas (entity_id, location_id, name) select $1, id, 'Stores' from place returning id, location_id
     )
     insert into public.pcs (entity_id, sequence, windows_name, windows_version, program_version, seat_state, pc_use,
       ownership, person_id, location_id, area_id, last_seen_at)
     select $1, n, 'PC-NAME-' || n, '10.0', '0.1.0', 'ok', case n when 1 then 'personal' else 'shared' end,
       case n when 1 then 'employee' else 'company' end, u.id, coalesce(u.home_location_id, area.location_id),
       coalesce(u.area_id, area.id), now()
     from generate_series(1, 1002) n cross join area left join public.users u on u.id = $2 and n = 1`,
    [customer.id, owner.id],
  );
  await signIn(page, owner.username);
  await expect(page.getByRole("heading", { name: "Yesterday's summary" })).toBeVisible();
  await page.goto("/mon-pcs");
  await expect(page.locator("main h2")).toHaveText(["Branch · 1001 PCs"]);
  await expect(page.getByText("1 to 50 of 1002")).toBeVisible();
  await page.goto("/mon-pcs?page=21");
  await expect(page.locator("main h2")).toHaveText(["Branch · 1001 PCs", "Head Office · 1 PC"]);
  await expect(page.getByRole("button", { name: "Next" })).toBeDisabled();
  const row = page.getByRole("row", { name: /PC-001 / });
  await expect(row).toContainText(/Sales\s*Personal\s*Employee-owned BYOD\s*Meera Test\s*Not in work account/);
  await page.goto("/pc-PC-001");
  // While the page arrives, its heading waits hidden beside the loading one.
  const head = page.locator(".page-head").filter({ visible: true });
  await expect(head).toContainText("Head Office › Sales");
  await expect(head).toContainText("Personal PC · Employee-owned (BYOD: bring your own device)");
  await expect(page.getByText("In sync")).toBeVisible();
});

test("a sign-in link can't lead to another website", async ({ page }) => {
  const customer = await newCustomer();
  await signIn(page, (await customer.add("super_admin")).username);
  await expect(page.getByRole("heading", { name: "Yesterday's summary" })).toBeVisible();
  await page.goto(`/sign-in?next=${encodeURIComponent("/pc-/..//example.com")}`);
  await expect(page.getByRole("heading", { name: "Yesterday's summary" })).toBeVisible();
  expect(new URL(page.url()).hostname).toBe("127.0.0.1");
});

test("a visitor who isn't signed in is asked to, and then gets the PC they wanted", async ({ page, request }) => {
  const customer = await newCustomer();
  await joinPc(request, customer.id, "WANTED");
  const owner = await customer.add("super_admin");
  await page.goto("/pc-PC-001");
  await expect(page).toHaveURL(/\/sign-in\?next=%2Fpc-PC-001/);
  await page.getByLabel("Username or email", { exact: true }).fill(owner.username);
  await page.getByLabel("Password", { exact: true }).fill("Made-up-1");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("PC-001 · WANTED");
});

test("an Admin sets a new PC up for a person, and then for several", async ({ page, request }) => {
  const customer = await newCustomer();
  const admin = await customer.add("admin", { firstName: "Meera" });
  await customer.add("employee", { firstName: "Karthik" });
  await payFor(customer.id, 1);
  const pc = await joinPc(request, customer.id, "SALES-01");
  await pc.checkIn();
  await signIn(page, admin.username);
  await expect(page.getByRole("heading", { name: "Yesterday's summary" })).toBeVisible();
  await page.goto("/pc-PC-001");
  await page.getByRole("button", { name: "Set up now" }).click();
  const setUp = page.getByRole("dialog", { name: "Set up PC-001" });

  // Only what belongs to the choice shows.
  await expect(setUp.getByLabel("Person")).toBeVisible();
  await expect(setUp.getByLabel("Area")).toBeHidden();
  await expect(setUp.getByLabel("Work Windows accounts")).toBeHidden();
  await setUp.getByRole("button", { name: "Save" }).click();
  await expect(setUp.getByText("Couldn't save. A Personal PC needs a person.")).toBeVisible();
  await expect(setUp.getByLabel("Person")).toBeFocused();
  await setUp.getByLabel("PC use").selectOption("Shared");
  await expect(setUp.getByLabel("Person")).toBeHidden();
  await setUp.getByRole("button", { name: "Save" }).click();
  await expect(setUp.getByText("Choose one from the list.")).toBeVisible();
  await expect(setUp.getByLabel("Area")).toBeFocused();
  await setUp.getByLabel("PC use").selectOption("Personal");
  await setUp.getByLabel("Person").selectOption("Karthik Test");
  await setUp.getByRole("button", { name: "Save" }).click();
  await expect(page.locator(".toast.on")).toHaveText("Saved · reaches the PC within 1 minute");
  await expect(setUp).toBeHidden();
  const facts = page.locator("section", { has: page.getByRole("heading", { name: "Set-up" }) });
  await expect(facts).toContainText("Sales (from the person)");
  await expect(facts.getByRole("link", { name: "Karthik Test" })).toBeVisible();
  await expect(facts).toContainText("Not confirmed yet");
  await expect(page.getByText("Unassigned.")).toBeHidden();
  await expect(page.getByRole("button", { name: "Edit set-up" })).toBeFocused();

  // The program now names the Windows account in use.
  await pc.checkIn(0, "SALES\\karthik");
  await page.getByRole("button", { name: "Edit set-up" }).click();
  await setUp.getByLabel("PC use").selectOption("Multi-user");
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
  await expect(panel("Who used this PC").getByRole("row", { name: /Karthik Test Windows account/ })).toContainText(
    "Until now",
  );
  await page.getByRole("button", { name: "Edit set-up" }).click();
  await setUp.getByLabel("PC use").selectOption("Shared");
  await expect(setUp.getByText("Its Windows accounts will no longer be matched to people.")).toBeVisible();
  await setUp.getByRole("button", { name: "Cancel" }).click();
  await setUp.getByRole("button", { name: "Leave without saving" }).click();

  await page.goto("/mon-pcs");
  await expect(page.getByRole("row", { name: /PC-001/ })).toContainText("1 account");
});

test("on an employee's own PC the other Windows accounts are forgotten", async ({ page, request }) => {
  const customer = await newCustomer();
  const owner = await customer.add("super_admin");
  const employee = await customer.add("employee", { firstName: "Neha" });
  await sql("update public.users set is_monitored = false where id = $1", [employee.id]);
  await payFor(customer.id, 1);
  const pc = await joinPc(request, customer.id, "NEHA-LAPTOP");
  await setUpFor(customer.id, owner.id);
  await pc.checkIn(0, "NEHA-LAPTOP\\family");
  await signIn(page, owner.username);
  await expect(page.getByRole("heading", { name: "Yesterday's summary" })).toBeVisible();
  await page.goto("/pc-PC-001");
  await expect(page.getByText("NEHA-LAPTOP\\family")).toBeVisible();
  await page.getByRole("button", { name: "Edit set-up" }).click();
  const setUp = page.getByRole("dialog", { name: "Set up PC-001" });
  await setUp.getByLabel("Person").selectOption("Neha Test (not monitored)");
  await setUp.getByLabel("Ownership").selectOption("Employee-owned");
  await expect(setUp.getByText("The other Windows accounts and the hardware details")).toBeVisible();
  await setUp.getByRole("button", { name: "Save" }).click();
  await expect(setUp.getByText("Choose at least one work account.")).toBeVisible();
  await setUp.getByLabel("Work Windows accounts").fill("neha.work");
  await setUp.getByRole("button", { name: "Save" }).click();
  await expect(page.locator(".toast.on")).toHaveText(
    "Saved. This person is not monitored, so nothing is recorded for them.",
  );
  await expect(page.getByText("Neha Test is not monitored.")).toBeVisible();
  await expect(page.getByText("neha.work")).toBeVisible();
  await expect(page.getByText("family")).toHaveCount(0);
  await expect(page.getByText("Nothing else is collected on an employee-owned PC.")).toHaveCount(0);
});

test("a Manager sees a PC of their people, without the buttons that change it", async ({ page, request }) => {
  const customer = await newCustomer();
  const [manager, member] = [await customer.add("manager"), await customer.add("employee", { firstName: "Karthik" })];
  await joinPc(request, customer.id, "SALES-01");
  await setUpFor(customer.id, member.id);
  await sql(
    `with team as (insert into public.teams (entity_id, name, manager_id) values ($1, 'Sales', $2) returning id)
     insert into public.team_members (entity_id, team_id, user_id) select $1, id, $3 from team`,
    [customer.id, manager.id, member.id],
  );
  await signIn(page, manager.username);
  await expect(page.getByRole("heading", { name: "Yesterday's summary" })).toBeVisible();
  await page.goto("/pc-PC-001");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("PC-001 · SALES-01");
  await expect(page.getByRole("heading", { name: "Hardware inventory" })).toBeVisible();
  await expect(page.getByText("Hardware details not received yet.")).toBeVisible();
  await expect(page.locator("main").getByRole("button")).toHaveCount(0);
});

const tick = (request: APIRequestContext) =>
  request.get("/api/jobs", { headers: { authorization: `Bearer ${testCronSecret}` } });

test("an Admin downloads the installer, and its name lets a new PC join. The one before stops", async ({
  page,
  request,
}) => {
  // The scheduler fetches the newest version into the file store.
  expect((await tick(request)).status()).toBe(200);
  const customer = await newCustomer();
  const admin = await customer.add("admin");
  await signIn(page, admin.username);
  await expect(page.getByRole("heading", { name: "Yesterday's summary" })).toBeVisible();
  await page.goto("/mon-pcs");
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
    const pc = { pcName: "FRONT-01", windowsVersion: "10.0.19045", programVersion: "0.1.7" };
    const data = { requestId: randomUUID(), enrolmentCode, ...pc };
    return (await request.post("/api/device/enrol", { data })).status();
  };
  await open();
  const first = await get();
  await expect(page).toHaveURL(/\/mon-pcs$/);
  // One that can't begin changes nothing, and the pop-up stays for another try.
  await open();
  await page.route("**/mon-pcs", (route) =>
    route.request().method() === "POST" ? route.abort("connectionreset") : route.continue(),
  );
  await press();
  await expect(popup.getByRole("alert")).toHaveText("Couldn't download the installer. Try again.");
  expect(await join(first)).toBe(200);
  await page.unroute("**/mon-pcs");
  const second = await get();
  expect(await join(first)).toBe(401);
  expect(await join(second)).toBe(200);
  await page.reload();
  await expect(page.getByRole("row", { name: /PC-001/ })).toContainText("FRONT-01");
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
  await page.goto("/mon-pcs");
  await expect(page.getByText("No PCs to show yet.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Download installer" })).toHaveCount(0);
});

test("an Admin cancels a PC's key: it is refused, and its page says that DayDesk can be uninstalled there", async ({
  page,
  request,
}) => {
  const customer = await newCustomer();
  const [admin, member] = [await customer.add("admin"), await customer.add("employee")];
  await payFor(customer.id, 1);
  const pc = await joinPc(request, customer.id, "LOST-01");
  await setUpFor(customer.id, member.id);
  await pc.checkIn();
  await signIn(page, admin.username);
  await expect(page.getByRole("heading", { name: "Yesterday's summary" })).toBeVisible();
  await page.goto("/pc-PC-001");
  await page.getByRole("button", { name: "Cancel key" }).click();
  const popup = page.getByRole("dialog", { name: "Cancel the key of PC-001" });
  await popup.getByRole("button", { name: "Cancel", exact: true }).click();
  await pc.checkIn();
  await page.getByRole("button", { name: "Cancel key" }).click();
  await popup.getByRole("button", { name: "Yes, cancel its key" }).click();
  await expect(page.locator(".toast.on")).toHaveText("Key cancelled · reaches the PC within 1 minute when online");
  await expect(page.getByText("The key of this PC was cancelled")).toBeVisible();
  await expect(page.getByRole("button", { name: /Cancel key|Edit set-up/ })).toHaveCount(0);
  expect(await pc.isRefused()).toBe(true);
  expect(await sql("select seat_state, person_id from public.pcs where entity_id = $1", [customer.id])).toEqual([
    { seat_state: "unassigned", person_id: null },
  ]);
});
