import { expect, test, type Page } from "./test";
import { at, hash, newDevice, tell } from "./made-up-device";
import { box, expectColumns, newCustomer, signIn, sql, whereItIsMidday } from "./people";
import { expectEasyToUse } from "./easy-to-use";
import { menuArea, menuLink } from "./menu";

// The page before stays in the document, hidden, so "main" alone finds two.
const main = (page: Page) => page.getByRole("main");
const row = (page: Page, name: string) => page.getByRole("row", { name: new RegExp(name) });

const minutes = (from: number, many: number) =>
  Array.from({ length: many }, (_, n) => ({
    at: new Date(Math.floor(from / 60_000) * 60_000 + n * 60_000).toISOString(),
    account: hash("someone"),
    state: "active",
    keys: 40,
    clicks: 0,
    mouse: false,
  }));

/** Asha works on a device of their own, was late yesterday, and is at work now. */
async function office(name: string) {
  const customer = await newCustomer(name);
  const owner = await customer.add("super_admin", { firstName: "Omana" });
  const asha = await customer.add("employee", { firstName: "Asha" });
  const device = await newDevice(customer, asha);
  const checkIn = () =>
    tell(device, "check-in", {
      settingsVersion: null,
      programVersion: "0.2.0",
      pcClock: new Date().toISOString(),
      account: { name: "OFFICE\\asha", fingerprint: hash("someone") },
    });
  const worked = async (from: number, many: number) => {
    await tell(device, "upload-batch", {
      batchId: crypto.randomUUID(),
      events: [],
      minutes: minutes(from, many),
      apps: [],
    });
    await sql("select app.job_summaries()");
  };
  return { customer, owner, asha, device, checkIn, worked };
}

test("work after midnight stands at the end of the evening's charts", async ({ page }) => {
  const { customer, owner, asha, worked } = await office("Late Evening Traders");
  await sql(
    `with team as (insert into public.teams (entity_id, name, manager_id) values ($1, 'Dispatch', $2) returning id),
       member as (insert into public.team_members (entity_id, team_id, user_id) select $1, id, $3 from team)
     insert into public.shifts (entity_id, team_id, name, starts, ends) select $1, id, 'General', '09:30', '18:30' from team`,
    [customer.id, owner.id, asha.id],
  );
  const dayBefore = Date.parse(at("10:00")) - 86_400_000;
  await worked(dayBefore, 30);
  await worked(Date.parse(at("00:20")), 20);
  const [{ number } = { number: "" }] = await sql<{ number: string }>(
    "select user_number as number from public.users where id = $1",
    [asha.id],
  );
  await signIn(page, owner.username);
  await expect(page).toHaveURL("/mon-home");
  await page.goto(`/person-${number}?day=${new Date(dayBefore).toISOString().slice(0, 10)}`);
  await expect(page.getByText("10:00 to 00:40")).toBeVisible();
  const pieces = page.locator(".sbar.lg > span");
  await expect(pieces).toHaveCount(144);
  await expect(pieces.first()).toHaveAttribute("title", "02:00 Not captured");
  await expect(pieces.nth(134)).toHaveAttribute("title", /^00:20 Neutral/);
  await expect(main(page).locator(".axis").first()).toHaveText("02:0008:0014:0020:0002:00");

  await page.getByRole("tab", { name: "Keyboard" }).click();
  await expectColumns(page);
  const columns = page.locator(".cols .c").filter({ visible: true });
  await expect(columns).toHaveCount(24);
  await expect(columns.first()).toHaveAccessibleName("02:00, 0 key presses");
  await expect(columns.nth(8)).toHaveAccessibleName("10:00, 1200 key presses");
  await expect(columns.nth(22)).toHaveAccessibleName("00:00, 800 key presses");

  // The next day has the short bar, and none of the other's labels stay.
  await worked(Date.parse(at("10:00")), 30);
  await box(page, "Day").selectOption(at("10:00").slice(0, 10));
  await page.getByRole("tab", { name: "Screen" }).click();
  await expect(main(page).locator(".axis").first()).toHaveText("07:0010:0013:0016:0019:0023:00");
});

test("Monitor opens on yesterday: who worked, who was late, and one team at a time", async ({ page }) => {
  const { customer, owner, asha, worked } = await office("Summary Traders");
  await signIn(page, owner.username);
  await expect(page).toHaveURL("/mon-home");
  await expect(page.getByText("No activity yesterday.")).toBeVisible();
  await expect(main(page)).toContainText("2 people in your teams and viewing scope");

  const [team] = await sql<{ id: string }>(
    `with team as (insert into public.teams (entity_id, name, manager_id) values ($1, 'Dispatch', $2) returning id),
       member as (insert into public.team_members (entity_id, team_id, user_id) select $1, id, $3 from team),
       shift as (insert into public.shifts (entity_id, team_id, name, starts, ends, grace_minutes)
         select $1, id, 'General', '09:30', '18:30', 15 from team)
     select id from team`,
    [customer.id, owner.id, asha.id],
  );
  await worked(Date.parse(at("10:00")), 30);
  await page.reload();
  await expect(row(page, "Asha Test").getByRole("cell")).toHaveText([
    /Asha Test.*Sales/,
    "10:00",
    "10:30",
    "30m",
    "0m",
    "0%",
    "",
    "Late",
  ]);
  await expect(row(page, "Omana Test")).toContainText("No device");
  await expect(main(page).getByRole("link", { name: /First activity 10:00/ })).toContainText("shift 09:30–18:30");
  await expect(main(page)).toContainText("1 late login");

  await page.getByRole("button", { name: "Dispatch" }).click();
  await expect(page).toHaveURL(`/mon-home?team=${team!.id}`);
  await expect(row(page, "Omana Test")).toHaveCount(0);
  await expect(main(page)).toContainText("1 person in your teams and viewing scope");
  await page.getByRole("button", { name: "Legend" }).click();
  await expect(page.getByRole("dialog")).toContainText("Private time");
  await page.getByRole("button", { name: "Done" }).click();
  await row(page, "Asha Test").getByRole("link").click();
  await expect(page.getByRole("heading", { level: 1, name: "Asha Test" })).toBeVisible();
});

test("the board finds news by itself, and says when it can't", async ({ page }) => {
  const { customer, owner, checkIn, worked } = await office("Board Traders");
  await whereItIsMidday(customer);
  await page.clock.install();
  await signIn(page, owner.username);
  await menuLink(page, "Working now").click();
  await expect(page.getByText("Nobody has started yet today.")).toBeVisible();
  await checkIn();
  await worked(Date.now() - 5 * 60_000, 5);
  await page.clock.runFor(61_000);
  const asha = main(page).getByRole("link", { name: /Asha Test/ });
  await expect(asha).toContainText(/Sales · since \d\d:\d\d · 5m worked/);
  await expect(asha).toContainText("Working");
  await expect(main(page)).toContainText("1/2 working");

  await page.route("**/api/board*", (route) => route.abort());
  await page.clock.runFor(61_000);
  const paused = page.getByText("Live board paused: reconnecting.");
  await expect(paused).toBeVisible();
  // What was there stays.
  await expect(asha).toBeVisible();
  await page.unroute("**/api/board*");
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(paused).toHaveCount(0);
  await main(page).getByRole("button", { name: "Refresh" }).click();
  await expect(page.locator(".toast.on")).toHaveText(/^Updated \d\d:\d\d$/);

  // Their page opens on the day they are in. Back on the board the news is looked for at once.
  await asha.click();
  await expect(page.getByRole("heading", { level: 1, name: "Asha Test" })).toBeVisible();
  await expect(main(page)).toContainText("(today)");
  await page.clock.runFor(10_000);
  const news = page.waitForRequest("**/api/board*");
  await page.goBack();
  await news;

  await sql("update public.sessions set ended_at = now() where user_id = $1", [owner.id]);
  await page.clock.runFor(61_000);
  await expect(page).toHaveURL(/\/sign-in/);
});

test("a location shows its areas and devices, and one outside the scope says so", async ({ page }) => {
  const { customer, owner, checkIn } = await office("Place Traders");
  const manager = await customer.add("manager", { firstName: "Mira" });
  await checkIn();
  await sql(
    `with place as (insert into public.locations (entity_id, name, short_name) values ($1, 'Warehouse', 'WH') returning id)
     insert into public.areas (entity_id, location_id, name) select $1, id, 'Stores' from place`,
    [customer.id],
  );
  await signIn(page, owner.username);
  await menuLink(page, "All Devices").click();
  await expect(page).toHaveURL("/mon-all-devices");
  await menuLink(page, "By location").click();
  await expect(page).toHaveURL("/mon-places");
  await expect(page.locator(".topbar")).toContainText("By location");
  const card = (name: string) =>
    main(page)
      .locator("section")
      .filter({ has: page.getByRole("heading", { name }) });
  await expect(card("Head Office").getByRole("link")).toHaveText(["All areas1", "Sales1"]);
  await expect(card("Warehouse").getByRole("link")).toHaveText(["All areas0", "Stores0"]);
  await expectEasyToUse(page, "By location");
  await card("Head Office").getByRole("link", { name: "Sales" }).click();
  await expect(page).toHaveURL(/\/area-[0-9a-f-]{36}$/);
  await expect(page.locator(".topbar")).toContainText("Sales");
  await expect(menuLink(page, "By location")).toHaveAttribute("aria-current", "page");
  await main(page)
    .getByRole("link", { name: /DEV-001/ })
    .click();
  await expect(page).toHaveURL("/device-DEV-001");

  await menuLink(page, "By location").click();
  await card("Warehouse").getByRole("link", { name: "All areas" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Warehouse" })).toBeVisible();
  await expect(page.getByText("No devices here yet.")).toBeVisible();

  const address = page.url();
  await page.context().clearCookies();
  await signIn(page, manager.username);
  await expect(page).toHaveURL("/mon-home");
  await expect(
    page.getByText("You manage no team, so this shows the people and devices in your viewing scope."),
  ).toBeVisible();
  await page.goto(address);
  await expect(page.getByText("You don't have access to this location.")).toBeVisible();
});

test("My Day is in the menu of someone in Interactive mode, and gone when that is switched off", async ({ page }) => {
  const { asha, checkIn, worked } = await office("Own Day Traders");
  await checkIn();
  await worked(Date.parse(at("10:00")), 30);
  await signIn(page, asha.username);
  await menuArea(page, "Me").click();
  await expect(menuLink(page, "My Day")).toHaveAttribute("aria-current", "page");
  await expect(page.getByText("No activity today yet.")).toBeVisible();
  await expect(page.locator("tbody tr").last().getByRole("cell")).toHaveText([
    /^\w{3} \d+ \w{3}$/,
    "10:00",
    "10:30",
    "30m",
    "0m",
    "0m",
    "0m",
  ]);
  await sql("update public.users set mode_override = 'background' where id = $1", [asha.id]);
  // Nothing is said about it: the page is simply not there for them.
  await page.goto("/me-day");
  await expect(page).toHaveURL("/work-my");
  await expect(menuArea(page, "Me")).toHaveAttribute("href", "/me-profile");
  for (const address of ["/mon-home", "/mon-now", "/mon-places"]) {
    await page.goto(address);
    await expect(page.getByRole("heading", { name: "Page not found" })).toBeVisible();
  }
});
