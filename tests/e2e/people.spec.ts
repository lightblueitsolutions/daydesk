import { expect, test, type Page } from "./test";
import { box, expectColumns, newCustomer, openAsDemoPerson, signIn, sql } from "./people";

const row = (page: Page, name: string) => page.getByRole("row", { name: new RegExp(name) });
const missing = (page: Page) => page.getByRole("heading", { name: "Page not found" });

test("a Manager finds their people for a day, and opens one person's day", async ({ page }) => {
  await openAsDemoPerson(page, "rahul.v", "/mon-people?day=2026-12-21");
  await expect(page.getByRole("heading", { name: "Activity · Mon 21 Dec" })).toBeVisible();
  await expect(row(page, "Karthik Iyer")).toContainText("7h 10m");
  await expect(row(page, "Karthik Iyer")).toContainText("33%");
  await expect(row(page, "Karthik Iyer")).toContainText("35 WPM");
  // Works in Purchase, which isn't theirs.
  await expect(row(page, "Vishnu Prasad")).toHaveCount(0);

  await page.getByLabel("Filter people").fill("kart");
  await expect(page.getByRole("row")).toHaveCount(2);
  await expect(page).toHaveURL(/day=2026-12-21&find=kart$/);
  await expect(page.getByLabel("Filter people")).toBeFocused();
  await page.getByRole("link", { name: /Karthik Iyer/ }).click();
  await expect(page).toHaveURL(/\/person-40128634\?day=2026-12-21$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Karthik Iyer");
  await expect(page.locator(".topbar")).toContainText("Karthik Iyer");
  await expect(page.getByRole("img", { name: "Worked 7h 10m on Mon 21 Dec" })).toBeVisible();
  await expect(page.getByTitle(/^09:\d\d Not captured$|^09:\d\d \w+ · DEV-008$/).first()).toBeAttached();
  await expect(row(page, "Microsoft Excel")).toContainText("Productive");
  await page.getByRole("tab", { name: "Screen" }).press("ArrowRight");
  await expect(page.getByRole("tab", { name: "Keyboard" })).toBeFocused();
  await expect(page.getByText("counts only, never the keys themselves")).toBeVisible();
  for (const tab of ["Keyboard", "Mouse"]) {
    await page.getByRole("tab", { name: tab }).click();
    await expectColumns(page);
  }

  await page.goto("/person-40128634?day=2026-12-20");
  await expect(page.getByText("No activity for this day.")).toBeVisible();
  await expect(page.locator(".kpi").first()).toContainText("no data");
  await page.locator("main").getByRole("link", { name: "People" }).click();
  await expect(page).toHaveURL(/\/mon-people\?day=2026-12-20$/);
});

test("the day picker opens another day and keeps the keyboard", async ({ page }) => {
  await openAsDemoPerson(page, "rahul.v", "/person-40128634");
  const picker = box(page, "Day");
  const today = (await picker.locator("option").last().getAttribute("value"))!;
  await picker.focus();
  await picker.selectOption(today);
  await expect(page).toHaveURL(new RegExp(`day=${today}$`));
  await expect(page.getByRole("heading", { name: /^Timeline · .*\(today\)$/ })).toBeVisible();
  await expect(picker).toBeFocused();
  await expect(picker).toHaveValue(today);
});

test("more than 50 people stand on several pages", async ({ page }) => {
  const customer = await newCustomer();
  const owner = await customer.add("super_admin");
  await sql(
    `insert into public.users (entity_id, user_number, first_name, last_name, role_id, home_location_id, area_id, status)
     select u.entity_id, app.new_user_number(), 'Person', to_char(n, 'FM000'), u.role_id, u.home_location_id, u.area_id, 'active'
     from public.users u, generate_series(1, 60) n where u.id = $1`,
    [owner.id],
  );
  await signIn(page, owner.username);
  await expect(page.getByRole("heading", { name: "Yesterday's summary" })).toBeVisible();
  await page.goto("/mon-people");
  await expect(page.getByText("1 to 50 of 61")).toBeVisible();
  await expect(page.getByRole("button", { name: "Previous" })).toBeDisabled();
  await page.getByRole("link", { name: "Next" }).click();
  await expect(page.getByText("51 to 61 of 61")).toBeVisible();
  await expect(row(page, "Person 060")).toBeVisible();
  await page.getByLabel("Filter people").fill("n 00");
  await expect(row(page, "Person 001")).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Pages" })).toHaveCount(0);
});

test("an Employee finds no such pages, and nobody opens a person they may not see", async ({ page }) => {
  const customer = await newCustomer();
  await signIn(page, (await customer.add("employee")).username);
  await expect(page.getByRole("heading", { level: 1, name: "My Work" })).toBeVisible();
  for (const address of ["/mon-people", "/person-40128634"]) {
    await page.goto(address);
    await expect(missing(page)).toBeVisible();
    await expect(page.locator(".side")).not.toContainText("People");
  }
  await page.context().clearCookies();
  await signIn(page, (await customer.add("admin")).username);
  await expect(page.getByRole("heading", { name: "Yesterday's summary" })).toBeVisible();
  for (const address of ["/person-40128634", "/person-1", `/person-${"1".repeat(5000)}`]) {
    await page.goto(address);
    await expect(missing(page)).toBeVisible();
  }
});

test("a person with two devices has one timeline, which opens up to the whole day for a night", async ({ page }) => {
  const customer = await newCustomer();
  const owner = await customer.add("super_admin", { firstName: "Meera" });
  await sql(
    `with made as (
       insert into public.devices (entity_id, sequence, windows_name, windows_version, program_version, seat_state, device_use,
         ownership, person_id, location_id, area_id)
       select u.entity_id, n, 'TWO-' || n, '10.0', '0.1.0', 'ok', 'personal', 'company', u.id, u.home_location_id, u.area_id
       from public.users u, generate_series(1, 2) n where u.id = $1
       returning *
     )
     insert into public.activity_minutes (entity_id, device_id, person_id, location_id, area_id, minute_at, state, keys)
     select entity_id, id, person_id, location_id, area_id,
       (now() at time zone 'Asia/Kolkata')::date::timestamp at time zone 'Asia/Kolkata' - interval '1 day'
         + (sequence * 3 || ' hours')::interval, 'active', 20 from made`,
    [owner.id],
  );
  const [person] = await sql<{ number: string }>("select user_number as number from public.users where id = $1", [
    owner.id,
  ]);
  await signIn(page, owner.username);
  await expect(page.getByRole("heading", { name: "Yesterday's summary" })).toBeVisible();
  await page.goto(`/person-${person!.number}`);
  await expect(page.getByText("Second bar: which device (grey = DEV-001, dark = DEV-002).")).toBeVisible();
  await expect(page.locator(".axis")).toContainText("24:00");
  await expect(page.getByTitle("03:00 Neutral · DEV-001")).toBeAttached();
  await expect(page.getByTitle("06:00 DEV-002")).toBeAttached();
});
