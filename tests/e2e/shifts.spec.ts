import { expect, test, type Page } from "./test";
import { box, newCustomer, openAsDemoPerson, signIn, sql, startOf } from "./people";

const main = (page: Page) => page.locator("main");
const toast = (page: Page) => page.locator(".toast.on");
const dialog = (page: Page) => page.getByRole("dialog");
const row = (page: Page, name: string) => page.getByRole("row", { name: new RegExp(`^${name}`) });
const setting = (page: Page, title: string) => page.locator(".setrow").filter({ hasText: title });

test("an Admin sets a team's shifts and the break policy, and a day follows them", async ({ page }) => {
  const customer = await newCustomer();
  const admin = await customer.add("admin", { firstName: "Divya" });
  const person = await customer.add("employee", { firstName: "Karthik" });
  await sql(
    `with team as (
       insert into public.teams (entity_id, name, manager_id) values ($1, 'Dispatch', $2) returning id)
     insert into public.team_members (entity_id, team_id, user_id) select $1, id, $3 from team`,
    [customer.id, admin.id, person.id],
  );
  await page.context().clearCookies();
  await signIn(page, admin.username);
  await expect(page.getByRole("heading", { name: "Yesterday's summary" })).toBeVisible();
  await page.goto("/mon-shifts");
  await expect(row(page, "Dispatch")).toContainText("—");

  const add = async (name: string, starts: string, ends: string) => {
    await main(page).getByRole("button", { name: "Add a shift" }).click();
    await box(page, "Name").fill(name);
    await box(page, "Starts").fill(starts);
    await box(page, "Ends").fill(ends);
    await dialog(page).getByRole("button", { name: "Save" }).click();
  };
  await add("Early", "08:00", "17:00");
  await expect(toast(page)).toHaveText("Shift added to the team");
  await expect(row(page, "Dispatch")).toContainText("Early 08:00–17:00");
  await add("Second", "08:00", "12:00");
  await expect(dialog(page)).toContainText("This team already has a shift that starts then.");
  await box(page, "Starts").fill("14:00");
  await box(page, "Ends").fill("23:00");
  await dialog(page).getByRole("button", { name: "Save" }).click();
  await expect(row(page, "Dispatch")).toContainText("Second 14:00–23:00");
  // Two shifts leave room for the button.
  const button = await row(page, "Dispatch").getByRole("button", { name: "Edit" }).boundingBox();
  const panel = await main(page).locator(".card").first().boundingBox();
  expect(button!.x + button!.width).toBeLessThan(panel!.x + panel!.width);

  await row(page, "Dispatch").getByRole("button", { name: "Edit" }).click();
  await box(page, "Shift").selectOption("Second 14:00–23:00");
  await expect(box(page, "Starts")).toHaveValue("14:00");
  await box(page, "Name").fill("Late");
  await box(page, "Grace (minutes)").fill("5");
  await dialog(page).getByRole("button", { name: "Save" }).click();
  await expect(row(page, "Dispatch")).toContainText("Late 14:00–23:00");
  await expect(row(page, "Dispatch")).toContainText("15 min, 5 min");

  await main(page).getByRole("button", { name: "Change" }).click();
  await box(page, "Lunch break limit (minutes)").fill("200");
  await dialog(page).getByRole("button", { name: "Save" }).click();
  await expect(dialog(page)).toContainText("Enter 15 to 120 minutes.");
  await box(page, "Lunch break limit (minutes)").fill("30");
  await box(page, "Alert the reporting manager, in the daily digest").uncheck();
  await dialog(page).getByRole("button", { name: "Save" }).click();
  await expect(setting(page, "Lunch break limit")).toContainText("30 min");
  await expect(setting(page, "Over-break alert")).toContainText("Off");

  // An hour of today or yesterday that began before the shift did.
  const [device] = await sql<{ id: string }>(
    `insert into public.devices (entity_id, sequence, windows_name, windows_version, program_version, seat_state, location_id, area_id)
     select $1, 1, 'TEST-01', '10', '0.2.0', 'unassigned', home_location_id, area_id
     from public.users where id = $2 returning id`,
    [customer.id, person.id],
  );
  await sql(
    `with hour as (
       select u.*, (now() at time zone 'Asia/Kolkata')::date - 1 as day from public.users u where u.id = $2),
     minutes as (
       insert into public.activity_minutes (entity_id, device_id, person_id, location_id, area_id, minute_at, state, keys)
       select entity_id, $1, id, home_location_id, area_id,
         (day + time '07:40') at time zone 'Asia/Kolkata' + n * interval '1 minute', 'active', 40
       from hour, generate_series(0, 59) n)
     insert into app.days_to_sum (entity_id, person_id, day) select entity_id, id, day from hour`,
    [device!.id, person.id],
  );
  await sql("select public.jobs_run()");
  const [{ number } = { number: "" }] = await sql<{ number: string }>(
    "select user_number as number from public.users where id = $1",
    [person.id],
  );
  await page.goto(`/person-${number}`);
  await expect(main(page)).toContainText("07:40 to 08:40, 20m outside the shift");

  await page.goto("/mon-shifts");
  await row(page, "Dispatch").getByRole("button", { name: "Edit" }).click();
  await box(page, "Shift").selectOption("Early 08:00–17:00");
  await dialog(page).getByRole("button", { name: "Remove" }).click();
  await expect(dialog(page)).toContainText("Remove Early 08:00–17:00?");
  await dialog(page).getByRole("button", { name: "Remove" }).click();
  await expect(toast(page)).toHaveText("Removed");
  await expect(row(page, "Dispatch")).not.toContainText("Early");
  await page.goto(`/person-${number}`);
  await expect(main(page)).toContainText("20m outside the shift"); // A day that is over keeps its shift.
});

test("a Manager reads the shifts of their teams, and an Employee has no such page", async ({ page }) => {
  await openAsDemoPerson(page, "rahul.v", "/mon-shifts");
  await expect(row(page, "Sales")).toContainText("General 09:30–18:30");
  await expect(main(page).getByRole("button")).toHaveCount(0);
  await page.context().clearCookies();
  const employee = await (await newCustomer()).add("employee");
  await signIn(page, employee.username);
  await expect(page).toHaveURL(startOf("employee"));
  await page.goto("/mon-shifts");
  await expect(page).toHaveURL(startOf("employee"));
});
