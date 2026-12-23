import { randomUUID } from "node:crypto";
import { expect, test, type APIRequestContext } from "@playwright/test";
import { newCustomer, signIn, sql } from "./people";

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
    checkIn: async (minutesAhead = 0) => {
      const pcClock = new Date(Date.now() + minutesAhead * 60_000).toISOString();
      const data = { settingsVersion: 0, programVersion: "0.1.0", pcClock };
      expect((await request.post("/api/device/check-in", { headers, data })).status()).toBe(200);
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

test("a PC that joins shows as Unassigned and online, then its wrong clock and its stops", async ({
  page,
  request,
}) => {
  const customer = await newCustomer();
  const owner = await customer.add("super_admin");
  await signIn(page, owner.username);
  await expect(page.getByRole("heading", { name: "My profile" })).toBeVisible();
  await page.getByRole("link", { name: "Monitor" }).first().click();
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
  await expect(page.getByRole("heading", { name: "My profile" })).toBeVisible();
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
  await expect(page.getByRole("heading", { name: "My profile" })).toBeVisible();
  for (const address of ["/mon-pcs", "/pc-PC-001", "/PC-PC-001"]) {
    await page.goto(address);
    await expect(missing).toBeVisible();
    await expect(page.locator(".tree")).not.toContainText("PCs");
  }

  await page.context().clearCookies();
  await signIn(page, (await ours.add("admin")).username);
  await expect(page.getByRole("heading", { name: "My profile" })).toBeVisible();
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
  await expect(page.getByRole("heading", { name: "My profile" })).toBeVisible();
  await page.goto("/mon-pcs");
  await expect(page.getByRole("heading", { name: "Page not found" })).toBeVisible();
});

test("PCs that are set up stand under their location with their person, however many there are", async ({ page }) => {
  const customer = await newCustomer();
  const owner = await customer.add("super_admin", { firstName: "Meera" });
  await sql(
    `insert into public.subscriptions (entity_id, plan, pc_seats, work_seats, price, pc_price, work_price, currency, term_start,
       term_end) values ($1, 'both', 1002, 5, 'custom', 450, 90, 'INR', '2026-12-01', '2027-11-30')`,
    [customer.id],
  );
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
  await expect(page.getByRole("heading", { name: "My profile" })).toBeVisible();
  await page.goto("/mon-pcs");
  await expect(page.locator("main h2")).toHaveText(["Branch · 1001 PCs", "Head Office · 1 PC"]);
  const row = page.getByRole("row", { name: /PC-001 / });
  await expect(row).toContainText(/Sales\s*Personal\s*Employee-owned BYOD\s*Meera Test\s*Online/);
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
  await expect(page.getByRole("heading", { name: "My profile" })).toBeVisible();
  await page.goto(`/sign-in?next=${encodeURIComponent("/pc-/..//example.com")}`);
  await expect(page.getByRole("heading", { name: "My profile" })).toBeVisible();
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
