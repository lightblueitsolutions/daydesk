import { randomInt } from "node:crypto";
import { expect, test, type Page } from "./test";
import { expectReadable } from "./easy-to-use";
import { newCustomer, sql } from "./people";
import { consoleSite, newProductAdmin, part, signedIn } from "./product-admin";

const said = (page: Page) => page.getByRole("status");
const alert = (page: Page) => page.getByRole("alert");

/** A customer that pays for 2 devices and 5 Work logins, with a Super Admin. */
async function payingCustomer(kind: string) {
  const name = `${kind} ${randomInt(1e8)}`;
  const customer = await newCustomer(name);
  const owner = await customer.add("super_admin", { firstName: "Bindu" });
  await sql(
    `insert into public.subscriptions (entity_id, plan, device_seats, work_seats, price, device_price, work_price, currency,
       term_start, term_end) values ($1, 'both', 2, 5, 'custom', 450, 90, 'INR', '2026-12-01', '2027-11-30')`,
    [customer.id],
  );
  return { ...customer, name, owner };
}

test("seat requests are approved and declined", async ({ page, context }) => {
  const admin = await newProductAdmin();
  await signedIn(context, admin, 5);
  const customer = await payingCustomer("Seats");
  await sql(
    `insert into public.seat_requests (id, entity_id, sequence, requested_by, device_seats, shared_seats, work_seats)
     values (gen_random_uuid(), $1, 1, $2, 3, 1, 0), (gen_random_uuid(), $1, 2, $2, 0, 0, 4)`,
    [customer.id, customer.owner.id],
  );
  await page.goto(`${consoleSite}/`);
  await page.getByRole("link", { name: "Seat requests" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Seat requests");
  await expect(page.getByRole("columnheader")).toHaveText([
    "Request",
    "Customer",
    "When",
    "Monitored device seats",
    "Shared device seats",
    "Work seats",
    "Status",
    "Decide",
  ]);
  await expectReadable(page, "seat requests");
  expect(await page.content()).not.toContain("Bindu");
  const row = (number: string) => page.getByRole("row").filter({ hasText: customer.name }).filter({ hasText: number });
  await expect(row("SR-01")).toContainText(/3, has 2 now\s*1, has 0 now/);
  const decide = async (number: string, words: string, code?: string) => {
    const choice = row(number).locator("details").filter({ hasText: words });
    await choice.locator("summary").click();
    if (code) await choice.getByLabel("Authenticator code").fill(code);
    await choice.getByRole("button", { name: words }).click();
  };
  await decide("SR-01", "Approve", "000000");
  await expect(alert(page)).toHaveText("Authenticator code incorrect. Nothing was changed.");
  await expect(row("SR-01").locator("details[open]")).toHaveCount(1);
  await expect(page.locator("details[open]")).toHaveCount(1);
  await row("SR-01")
    .locator("details[open]")
    .getByLabel("Authenticator code")
    .fill(await admin.code());
  await row("SR-01").locator("details[open]").getByRole("button", { name: "Approve" }).click();
  await expect(said(page)).toHaveText("Approved. The seats count from now. Make the invoice.");
  await expect(row("SR-01")).toContainText("Approved");
  // Someone else has answered it since this page was opened.
  await sql("update public.seat_requests set state = 'approved', decided_at = now() where entity_id = $1", [
    customer.id,
  ]);
  await decide("SR-02", "Decline");
  await expect(alert(page)).toHaveText(
    "This was already done, perhaps in another window. The page now shows how it is.",
  );
  await sql(
    "update public.seat_requests set state = 'waiting', decided_at = null where entity_id = $1 and number = 'SR-02'",
    [customer.id],
  );
  await page.goto(`${consoleSite}/seat-requests`);
  await decide("SR-02", "Decline");
  await expect(said(page)).toHaveText("Declined. The customer's Super Admin gets an email.");
  expect(
    await sql("select device_seats, shared_seats, work_seats from public.subscriptions where entity_id = $1", [
      customer.id,
    ]),
  ).toEqual([{ device_seats: 5, shared_seats: 1, work_seats: 5 }]);
});

test("a banner is published for chosen customers, and ended", async ({ page, context }) => {
  await signedIn(context, await newProductAdmin());
  const customer = await payingCustomer("Banner");
  const [{ org_id }] = (await sql<{ org_id: string }>("select org_id from public.entities where id = $1", [
    customer.id,
  ])) as [{ org_id: string }];
  await page.goto(`${consoleSite}/banners`);
  const fresh = part(page, "New banner");
  await fresh.locator("summary").click();
  await expectReadable(page, "banners");
  const message = `Maintenance number ${randomInt(1e8)}`;
  await fresh.getByLabel("Message").fill(`${message} of the monitoring`);
  await fresh.getByLabel("Show to").selectOption("chosen");
  await fresh.getByRole("button", { name: "Publish" }).click();
  await expect(page.locator("#message-problem")).toHaveText(
    "Leave out monitoring, capture and watching. Employees see banners too.",
  );
  await fresh.getByLabel("Message").fill(message);
  await fresh.getByRole("button", { name: "Publish" }).click();
  await expect(page.locator("#customers-problem")).toHaveText(
    "Enter Organisation IDs that exist, with commas between.",
  );
  await fresh.getByLabel("Organisation IDs").fill(`${org_id}, `);
  await fresh.getByRole("button", { name: "Publish" }).click();
  await expect(said(page)).toHaveText("Banner published.");
  const row = page.getByRole("row").filter({ hasText: message });
  await expect(row).toContainText(customer.name);
  await expect(row).toContainText("Showing");
  await row.locator("summary").click();
  await row.getByRole("button", { name: "End now" }).click();
  await expect(said(page)).toHaveText("Banner ended.");
  await expect(row).toContainText("Ended");
  await expect(row.locator("details")).toHaveCount(0);
});

test("media opens only while the customer's support access is on", async ({ page, context }) => {
  await signedIn(context, await newProductAdmin());
  const customer = await payingCustomer("Support");
  const address = `${consoleSite}/customers/${customer.id}`;
  await page.goto(address);
  const media = part(page, "Open screenshots and recordings");
  await media.locator("summary").click();
  await media.getByRole("button", { name: "Open" }).click();
  await expect(alert(page)).toHaveText("Media is locked. Ask the customer's Super Admin to switch on support access.");
  await sql("insert into public.support_access (entity_id, opened_by) values ($1, $2)", [
    customer.id,
    customer.owner.id,
  ]);

  await page.goto(`${consoleSite}/support-access`);
  await expectReadable(page, "support access");
  await expect(page.getByText("Live view is never available here.")).toBeVisible();
  const row = page.getByRole("row").filter({ hasText: customer.name });
  await expect(row).toContainText("On until");
  await row.getByRole("link", { name: customer.name }).click();
  await media.locator("summary").click();
  await media.getByRole("button", { name: "Open" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(`Media of ${customer.name}`);
  await expect(page.getByText("This opening is in the customer's audit trail.")).toBeVisible();
  expect(
    await sql("select via from public.audit_log where entity_id = $1 and action = 'Support opened media'", [
      customer.id,
    ]),
  ).toEqual([{ via: "console" }]);
});

test("a new version goes out in steps, and can be paused", async ({ page, context }) => {
  await signedIn(context, await newProductAdmin());
  await page.goto(`${consoleSite}/program-updates`);
  const start = part(page, "Start a new version");
  await start.locator("summary").click();
  await start.getByLabel("Version").fill("1.5");
  await start.getByLabel("Fingerprint").fill("b".repeat(64));
  await start.getByRole("button", { name: "Send to 5% of the devices" }).click();
  await expect(page.locator("#version-problem")).toHaveText("Enter three numbers with dots, such as 1.4.3.");
  const version = `90.${randomInt(1e4)}.${randomInt(1e4)}`;
  await sql("delete from public.program_rollouts");
  await sql("delete from public.program_versions");
  await start.getByLabel("Version").fill(version);
  await start.getByRole("button", { name: "Send to 5% of the devices" }).click();
  await expect(said(page)).toHaveText("Started. The first 5% of the devices get it when they next check in.");
  await expect(page.locator("dl")).toContainText(version);
  await expect(page.locator("dl")).toContainText(/5%.*Clean day ends\s*24 hours after the first device has it/s);
  await expectReadable(page, "program updates");

  const press = async (words: string, button: string) => {
    await part(page, words).locator("summary").click();
    await part(page, words).getByRole("button", { name: button }).click();
  };
  await press("Pause", "Pause");
  await expect(said(page)).toHaveText("Paused. No more devices get it.");
  await press("Resume on 5%", "Resume");
  await expect(said(page)).toHaveText("Resumed on 5%. A new clean day starts now.");
  await press("Send to all devices now", "Send to all devices");
  await expect(said(page)).toHaveText("Sent to all devices.");
  await expect(page.locator("dl")).toContainText("100%");

  await sql("update public.program_rollouts set state = 'stopped'");
  await page.reload();
  await expect(alert(page)).toHaveText("Rollout paused: crash rate above limit.");
  await sql("delete from public.program_rollouts");
  await sql("delete from public.program_versions");
  await page.reload();
  await expect(page.getByText("No version has been sent yet.")).toBeVisible();
});

test("the new pages work on a phone", async ({ page, context }) => {
  await signedIn(context, await newProductAdmin());
  await page.setViewportSize({ width: 360, height: 740 });
  for (const address of ["seat-requests", "banners", "support-access", "program-updates"]) {
    await page.goto(`${consoleSite}/${address}`);
    const wide = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    expect(wide, address).toBeLessThanOrEqual(0);
  }
});
