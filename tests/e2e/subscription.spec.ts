import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "./test";
import { expectEasyToUse } from "./easy-to-use";
import { flip, newCustomer, signIn, sql, startOf } from "./people";
import { menuGroup, menuLink, wholeMenu } from "./menu";

const toast = (page: Page) => page.locator(".toast.on");
const banners = (page: Page) => page.getByRole("region", { name: "Message from DayDesk" }).filter({ visible: true });
/** One of the figures on top, by the label that it begins with. */
const figureOf = (page: Page, label: string) => page.locator(".kpi").filter({ hasText: new RegExp(`^${label}`) });
const main = (page: Page) => page.locator("main").filter({ visible: true });

/** A customer that pays for 2 devices and 5 Work logins, with 3 devices, so one of them waits for a seat. */
async function customerWithSeats() {
  const customer = await newCustomer();
  const owner = await customer.add("super_admin", { firstName: "Omana" });
  await sql(
    `insert into public.subscriptions (entity_id, plan, device_seats, work_seats, price, device_price, work_price, currency,
       term_start, term_end) values ($1, 'both', 2, 5, 'custom', 450, 90, 'INR', '2026-12-01', '2027-11-30')`,
    [customer.id],
  );
  await sql(
    `insert into public.devices (entity_id, sequence, windows_name, windows_version, program_version, seat_state, device_use,
       ownership, location_id, area_id)
     select $1, n, 'PC-NAME-' || n, '10.0', '0.1.0', case when n < 3 then 'ok' else 'waiting' end, 'shared', 'company',
       location_id, id from generate_series(1, 3) n, public.areas where entity_id = $1`,
    [customer.id],
  );
  /** Signs a person in and opens a page. */
  const openAs = async (page: Page, person: { username: string }, address: string, base = "admin") => {
    await signIn(page, person.username);
    await page.waitForURL(startOf(base));
    await page.goto(address);
  };
  return { ...customer, owner, openAs };
}

test("the Super Admin sees what is paid for and asks for more seats", async ({ page }) => {
  const customer = await customerWithSeats();
  await customer.openAs(page, customer.owner, "/me-profile");
  await page.locator(".topbar").getByRole("link", { name: "Settings" }).click();
  await menuGroup(page, "Company").click();
  await menuLink(page, "Subscription").click();
  await expect(page).toHaveURL("/set-subscription");
  await expect(page).toHaveTitle(/^Subscription/);
  await expect(figureOf(page, "Plan")).toContainText(/Both\s*Monitoring \+ Work/);
  await expect(figureOf(page, "Monitored device seats")).toContainText(/2\/2\s*₹450 per device · ₹900 a month/);
  // A shared device can take either kind of seat.
  await expect(figureOf(page, "Shared device seats")).toContainText(
    /0\/0\s*₹450 per device · none in your plan · 2 shared devices on monitored device seats/,
  );
  await expect(figureOf(page, "Work seats")).toContainText(/1\/5\s*₹90 per user · ₹450 a month/);
  await expect(figureOf(page, "Monthly total")).toContainText(/₹1,350\s*excluding GST/);
  await expect(page.getByText("1 device is waiting for a seat.")).toBeVisible();
  await expectEasyToUse(page, "Subscription");

  await page.getByRole("button", { name: "Request seats" }).click();
  const dialog = page.getByRole("dialog", { name: "Request seats" });
  const devices = dialog.getByLabel("Extra monitored device seats (₹450 / month each)");
  const shared = dialog.getByLabel("Extra shared device seats (₹450 / month each)");
  const work = dialog.getByLabel("Extra Work seats (₹90 / month each)");
  // The device that waits is a shared one.
  await expect(devices).toHaveValue("0");
  await expect(shared).toHaveValue("1");
  await expect(work).toHaveValue("0");
  await shared.fill("0");
  const send = dialog.getByRole("button", { name: "Send request" });
  await send.click();
  await expect(dialog.getByText("Ask for at least one seat.")).toBeVisible();
  await devices.fill("2.5");
  await send.click();
  await expect(dialog.getByText("Enter a whole number from 0 to 10,000.")).toBeVisible();
  await devices.fill("3");
  await work.fill("2");
  await send.click();
  await expect(toast(page)).toHaveText("Request sent · 3 monitored device seats and 2 Work seats");
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole("row").filter({ hasText: "SR-01" })).toContainText(
    /Omana Test\s*3\s*0\s*2\s*Waiting for DayDesk/,
  );
  expect(
    await sql("select device_seats, shared_seats, work_seats, state from public.seat_requests where entity_id = $1", [
      customer.id,
    ]),
  ).toEqual([{ device_seats: 3, shared_seats: 0, work_seats: 2, state: "waiting" }]);

  await sql("update public.seat_requests set state = 'declined', decided_at = now() where entity_id = $1", [
    customer.id,
  ]);
  await page.reload();
  await expect(page.getByRole("row").filter({ hasText: "SR-01" })).toContainText("Declined");
});

test("no more than 5 requests can wait at once, and the pop-up says so", async ({ page }) => {
  const customer = await customerWithSeats();
  await sql(
    `insert into public.seat_requests (id, entity_id, sequence, requested_by, device_seats, work_seats)
     select gen_random_uuid(), $1, n, $2, 1, 0 from generate_series(1, 5) n`,
    [customer.id, customer.owner.id],
  );
  await customer.openAs(page, customer.owner, "/set-subscription");
  await page.getByRole("button", { name: "Request seats" }).click();
  await page.getByRole("button", { name: "Send request" }).click();
  await expect(page.getByRole("dialog").getByRole("alert")).toHaveText(
    "5 requests are waiting already. DayDesk has to answer them first.",
  );
});

test("a plan without Work asks only for device seats, and a company without a plan sees an empty page", async ({
  page,
}) => {
  const customer = await customerWithSeats();
  await sql("update public.subscriptions set plan = 'monitoring', work_seats = 0 where entity_id = $1", [customer.id]);
  await customer.openAs(page, customer.owner, "/set-subscription");
  await expect(page.locator(".kpi").filter({ hasText: "Work seats" })).toContainText("Not in your plan");
  await page.getByRole("button", { name: "Request seats" }).click();
  const dialog = page.getByRole("dialog", { name: "Request seats" });
  await expect(dialog.getByRole("textbox")).toHaveCount(2);
  await dialog.getByRole("button", { name: "Send request" }).click();
  await expect(toast(page)).toHaveText("Request sent · 1 shared device seat");
  await sql("update public.subscriptions set status = 'cancelled' where entity_id = $1", [customer.id]);
  await page.reload();
  await expect(main(page).getByText("Nothing here yet.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Request seats" })).toHaveCount(0);
});

test("shared devices have their own price and seats, and are asked for in a box of their own", async ({ page }) => {
  const customer = await customerWithSeats();
  await sql("update public.subscriptions set shared_seats = 2, shared_price = 200 where entity_id = $1", [customer.id]);
  await sql("update public.devices set device_use = 'multi_user' where entity_id = $1 and sequence = 3", [customer.id]);
  await customer.openAs(page, customer.owner, "/set-subscription");
  await expect(figureOf(page, "Monitored device seats")).toContainText(/1\/2\s*₹450 per device · ₹900 a month/);
  await expect(figureOf(page, "Shared device seats")).toContainText(/2\/2\s*₹200 per device · ₹400 a month$/);
  await expect(figureOf(page, "Monthly total")).toContainText("₹1,750");

  await page.getByRole("button", { name: "Request seats" }).click();
  const dialog = page.getByRole("dialog", { name: "Request seats" });
  await expect(dialog.getByLabel("Extra monitored device seats (₹450 / month each)")).toHaveValue("1");
  await dialog.getByLabel("Extra shared device seats (₹200 / month each)").fill("4");
  await dialog.getByRole("button", { name: "Send request" }).click();
  await expect(toast(page)).toHaveText("Request sent · 1 monitored device seat and 4 shared device seats");
  await expect(page.getByRole("row").filter({ hasText: "SR-01" })).toContainText(/Omana Test\s*1\s*4\s*0\s*Waiting/);

  await page.goto("/mon-all-devices");
  await expect(
    page.getByText(
      "1 of 2 monitored device seats used, ₹450 each, also when several people use the device · 2 of 2 shared device seats used, ₹200 each",
    ),
  ).toBeVisible();
});

test("All Devices says how many seats are used, and only the Super Admin can ask for more", async ({ page }) => {
  const customer = await customerWithSeats();
  await customer.openAs(page, customer.owner, "/mon-all-devices");
  await expect(
    page.getByText(
      "2 of 2 device seats used · ₹450 per device however it is used, including a multi-user device used by several people",
    ),
  ).toBeVisible();
  await expect(main(page).getByRole("button", { name: "Request seats" })).toBeVisible();
  await page.getByRole("button", { name: "Request more seats" }).click();
  await page.getByRole("button", { name: "Send request" }).click();
  await expect(toast(page)).toHaveText("Request sent · 1 shared device seat");
  await page.goto("/device-DEV-003");
  await expect(page.getByRole("button", { name: "Request more seats" })).toBeVisible();

  await page.context().clearCookies();
  await customer.openAs(page, await customer.add("admin"), "/mon-all-devices");
  await expect(page.getByText("Ask your Super Admin to request more seats.")).toBeVisible();
  await expect(main(page)).not.toContainText("₹");
  await expect(page.getByRole("button", { name: /Request/ })).toHaveCount(0);
  await page.goto("/device-DEV-003");
  await expect(page.getByText("Waiting for seat.", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: /Request/ })).toHaveCount(0);
  await expect(page.getByRole("link", { name: /Subscription|Support Access/ })).toHaveCount(0);
  for (const address of ["/set-subscription", "/set-support"]) {
    await page.goto(address);
    await expect(page).toHaveURL("/set-home");
  }
  const menu = await wholeMenu(page);
  expect(menu).toContain("/set-users");
  for (const closed of ["/set-subscription", "/set-support"]) expect(menu).not.toContain(closed);
});

test("support access is switched on for 24 hours and ended early", async ({ page }) => {
  const customer = await customerWithSeats();
  await customer.openAs(page, customer.owner, "/set-subscription");
  await menuGroup(page, "People").click();
  await menuLink(page, "Support Access").click();
  await expect(page).toHaveURL("/set-support");
  const access = main(page).getByRole("switch", { name: "Support access" });
  await expect(access).not.toBeChecked();
  await expect(main(page)).toContainText("Off. Switch on for 24 hours when support asks.");
  await expect(main(page)).toContainText(/Live view\s*Never available to DayDesk support\s*Never/);
  await expectEasyToUse(page, "Support Access");
  await flip(access);
  await expect(toast(page)).toHaveText("Support access on for 24 hours");
  await expect(access).toBeChecked();
  await expect(main(page)).toContainText(/On until \d\d \w{3} \d\d:\d\d\. Switch off to end it at once\./);
  await page.reload();
  await expect(access).toBeChecked();
  await flip(access);
  await expect(toast(page)).toHaveText("Support access ended");
  await expect(access).not.toBeChecked();
  expect(
    await sql("select closed_at is not null as closed from public.support_access where entity_id = $1", [customer.id]),
  ).toEqual([{ closed: true }]);

  await sql(
    `insert into public.support_access (entity_id, opened_by, opened_at, ends_at)
     values ($1, $2, now() - interval '25 hours', now() - interval '1 hour')`,
    [customer.id, customer.owner.id],
  );
  await page.reload();
  await expect(access).not.toBeChecked();
});

test("a message from DayDesk stands on every page until it is closed, and a late invoice only for the Super Admin", async ({
  page,
}) => {
  const customer = await customerWithSeats();
  const text = `Maintenance ${randomUUID()}`;
  await sql(
    `insert into public.announcements (message, customers, starts_on, ends_on)
     values ($1, array[$2::uuid], app.today(), app.today())`,
    [text, customer.id],
  );
  await sql(
    `insert into public.payments (entity_id, subscription_id, invoice_number, amount, currency, due_on, covers_until,
       created_at)
     select entity_id, id, 'LATE', 100, 'INR', app.today() - 2, app.today() + 30, now() - interval '9 days' from public.subscriptions
     where entity_id = $1`,
    [customer.id],
  );
  const late =
    "Your DayDesk invoice is 2 days overdue. Pay within 5 days to avoid a lock. Everything works until then.";
  await customer.openAs(page, customer.owner, "/mon-all-devices");
  await expect(banners(page)).toHaveText([late, text]);
  await banners(page).filter({ hasText: text }).getByRole("button", { name: "Close banner" }).click();
  await expect(banners(page)).toHaveText([late]);
  await page.goto("/me-profile");
  await expect(banners(page)).toHaveText([late]);

  await page.context().clearCookies();
  await customer.openAs(page, await customer.add("employee"), "/me-profile", "employee");
  await expect(banners(page)).toHaveText([text]);
});
