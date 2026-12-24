import { expect, test, type Page } from "./test";
import { box, flip, newCustomer, openAsDemoPerson, signIn, sql } from "./people";

const row = (page: Page, name: string) => page.getByRole("row", { name: new RegExp(`^${name}`) });
const toast = (page: Page) => page.locator(".toast.on");
const main = (page: Page) => page.locator("main");

async function openAs(page: Page, username: string, address: string) {
  await page.context().clearCookies();
  await signIn(page, username);
  await expect(page.getByRole("heading", { name: "Yesterday's summary" })).toBeVisible();
  await page.goto(address);
}

/** A customer whose one employee, in the team Creative, spent an hour of yesterday on YouTube. */
async function withAnHourOnYouTube() {
  const customer = await newCustomer();
  const admin = await customer.add("admin", { firstName: "Divya" });
  const person = await customer.add("employee", { firstName: "Karthik" });
  const [team] = await sql<{ id: string }>(
    "insert into public.teams (entity_id, name, manager_id) values ($1, 'Creative', $2) returning id",
    [customer.id, admin.id],
  );
  await sql("insert into public.team_members (entity_id, team_id, user_id) values ($1, $2, $3)", [
    customer.id,
    team!.id,
    person.id,
  ]);
  const [device] = await sql<{ id: string }>(
    `insert into public.devices (entity_id, sequence, windows_name, windows_version, program_version, seat_state, location_id, area_id)
     select $1, 1, 'TEST-01', '10', '0.2.0', 'unassigned', home_location_id, area_id
     from public.users where id = $2 returning id`,
    [customer.id, person.id],
  );
  await sql(
    `with hour as (
       select u.*, ((now() at time zone 'Asia/Kolkata')::date - 1 + time '10:00') at time zone 'Asia/Kolkata' as start
       from public.users u where u.id = $2),
     minutes as (
       insert into public.activity_minutes (entity_id, device_id, person_id, location_id, area_id, minute_at, state, keys)
       select entity_id, $1, id, home_location_id, area_id, start + n * interval '1 minute', 'active', 40
       from hour, generate_series(0, 59) n),
     apps as (
       insert into public.app_usage (entity_id, device_id, id, person_id, location_id, area_id, started_at, ended_at, app_name, site_host)
       select entity_id, $1, gen_random_uuid(), id, home_location_id, area_id, start, start + interval '1 hour', 'Google Chrome',
         'www.youtube.com' from hour)
     insert into app.days_to_sum (entity_id, person_id, day)
       select entity_id, id, (start at time zone 'Asia/Kolkata')::date from hour`,
    [device!.id, person.id],
  );
  await sql("select public.jobs_run()");
  return { customer, admin, person, team: team! };
}

test("a group that is changed shows in the reports at once, and a team's own list wins", async ({ page }) => {
  const { admin, person } = await withAnHourOnYouTube();
  await openAs(page, admin.username, "/mon-profiles");
  const share = async () => {
    const [day] = await sql(
      "select productive_min as p, unproductive_min as u from public.daily_summaries where person_id = $1",
      [person.id],
    );
    return day;
  };
  // The company's own list differs from nothing.
  await expect(row(page, "youtube.com").getByRole("cell").nth(3)).toHaveText("");
  await expect(page.getByRole("columnheader", { name: "Differs from company" })).toHaveCount(0);
  await expect(box(page, "Group for youtube.com")).toHaveValue("neutral");
  await box(page, "Group for youtube.com").selectOption("Unproductive");
  await expect(toast(page)).toHaveText("youtube.com → Unproductive · shown data recalculated");
  expect(await share()).toEqual({ p: 0, u: 60 });

  await page.getByRole("button", { name: "New team list" }).click();
  await box(page.getByRole("dialog"), "Team").selectOption("Creative");
  await page.getByRole("dialog").getByRole("button", { name: "Create" }).click();
  await expect(page.getByRole("tab", { name: "Creative team list" })).toHaveAttribute("aria-selected", "true");
  await expect(box(page, "Group for youtube.com")).toHaveValue("unproductive");
  await expect(main(page)).toContainText("by Divya Test");
  await box(page, "Group for youtube.com").selectOption("Productive");
  await expect(row(page, "youtube.com")).toContainText("Team list");
  expect(await share()).toEqual({ p: 60, u: 0 });

  await page.getByRole("tab", { name: "Company list" }).click();
  await expect(box(page, "Group for youtube.com")).toHaveValue("unproductive");
  // Every team has a list now.
  await expect(page.getByRole("button", { name: "New team list" })).toHaveCount(0);
});

test("an import names a row that failed, and takes the rest", async ({ page }) => {
  const { admin } = await withAnHourOnYouTube();
  await openAs(page, admin.username, "/mon-profiles");
  await page.getByRole("button", { name: "Import" }).click();
  const popup = page.getByRole("dialog", { name: "Import a productivity list" });
  const file = popup.getByLabel("Spreadsheet (.xlsx or .csv)");
  await popup.getByRole("button", { name: "Import" }).click();
  await expect(popup).toContainText("Choose a spreadsheet.");

  await file.setInputFiles("tests/files/productivity-list.xlsx");
  await popup.getByRole("button", { name: "Import" }).click();
  await expect(popup.getByRole("alert")).toContainText(
    "Import failed on row 5: unknown group. Everything else is imported: 2 rows · shown data recalculated.",
  );
  await popup.getByRole("button", { name: "Close" }).last().click();
  await expect(box(page, "Group for Tally Prime")).toHaveValue("productive");
  await expect(box(page, "Group for youtube.com")).toHaveValue("unproductive");

  await page.getByRole("button", { name: "Import" }).click();
  await file.setInputFiles({
    name: "list.csv",
    mimeType: "text/csv",
    buffer: Buffer.from("App or website,Group\nwww.youtube.com,Neutral\n"),
  });
  await popup.getByRole("button", { name: "Import" }).click();
  await expect(toast(page)).toHaveText("Imported 1 row · shown data recalculated");
  await expect(box(page, "Group for youtube.com")).toHaveValue("neutral");
});

test("a Manager reads the lists and changes nothing, and an Employee has no such page", async ({ page }) => {
  await openAsDemoPerson(page, "rahul.v", "/mon-profiles");
  await expect(row(page, "youtube.com")).toContainText("Unproductive");
  await expect(page.getByRole("tab")).toHaveText(["Company list", "Creative team list"]);
  await expect(main(page).getByRole("button")).toHaveCount(0);
  await expect(main(page).getByRole("combobox")).toHaveCount(0);
  await page.goto("/set-company");
  await expect(page).toHaveURL(/\/set-home$/);
});

test("each company default saves at once", async ({ page }) => {
  const customer = await newCustomer();
  const admin = await customer.add("admin", { firstName: "Divya" });
  await openAs(page, admin.username, "/set-company");
  const saved = async () => {
    await expect(toast(page)).toHaveText("Saved");
    await expect(toast(page)).toHaveCount(0, { timeout: 10_000 });
  };
  const idle = box(page, "Idle after, in minutes");
  await expect(idle).toHaveValue("5");
  await idle.fill("10");
  await idle.press("Enter");
  await saved();
  await flip(page.getByRole("switch", { name: "Discard idle time" }));
  await saved();
  await box(page, "Rounding").selectOption("15 min");
  await saved();
  await page.getByRole("button", { name: "Direct reportees" }).click();
  await saved();
  await flip(page.getByRole("switch", { name: "Live view sound" }));
  await expect(toast(page)).toHaveText("Live view sound switched on");

  await flip(page.getByRole("switch", { name: "Pause when idle" }));
  await saved();
  await flip(page.getByRole("switch", { name: "Check on" }));
  await saved();
  await box(page, "Safety stop, in hours").fill("12");
  await box(page, "Safety stop, in hours").press("Enter");
  await saved();
  await box(page, "Short limit, in minutes").fill("61");
  await box(page, "Short limit, in minutes").blur();
  await expect(toast(page)).toHaveText("Couldn't save. The short limit can be 1 to 60 minutes.");

  const limit = box(page, "Private time daily limit, in minutes");
  await limit.fill("5");
  await limit.blur();
  await expect(toast(page)).toHaveText("Couldn't save. The limit can be 10 to 240 minutes.");
  await expect(limit).toHaveValue("60");

  await page.reload();
  await expect(idle).toHaveValue("10");
  await expect(page.getByRole("switch", { name: "Discard idle time" })).toBeChecked();
  await expect(box(page, "Rounding")).toHaveValue("15");
  await expect(page.getByRole("button", { name: "Direct reportees" })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("switch", { name: "Live view sound" })).toBeChecked();
  await expect(page.getByRole("switch", { name: "Pause when idle" })).not.toBeChecked();
  await expect(page.getByRole("switch", { name: "Check on" })).not.toBeChecked();
  await expect(box(page, "Safety stop, in hours")).toHaveValue("12");
  await expect(box(page, "Short limit, in minutes")).toHaveValue("2");
});
