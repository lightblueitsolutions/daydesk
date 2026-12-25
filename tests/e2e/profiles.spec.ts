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

/** Puts names on the open list, by hand. */
async function add(page: Page, names: string, group: string) {
  const popup = page.getByRole("dialog");
  await page.getByRole("button", { name: "Add app or website" }).click();
  await box(popup, "App or website, one on each line").fill(names);
  await box(popup, "Group").selectOption(group);
  await popup.getByRole("button", { name: "Add" }).click();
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

test("a list is filled by hand and from a template, and a name comes off again", async ({ page }) => {
  const customer = await newCustomer();
  const admin = await customer.add("admin", { firstName: "Divya" });
  await openAs(page, admin.username, "/mon-profiles");
  await expect(main(page)).toContainText("Nothing is marked yet, so every app and website counts as neutral.");
  const popup = page.getByRole("dialog");
  await add(page, " ", "Neutral");
  await expect(popup).toContainText("Enter an app or a website.");
  await popup.getByRole("button", { name: "Cancel" }).click();
  await popup.getByRole("button", { name: "Leave without saving" }).click();

  await add(page, "Marg ERP", "Productive");
  await expect(toast(page)).toHaveText("Marg ERP → Productive · shown data recalculated");
  await expect(row(page, "Marg ERP")).toContainText("App");
  await expect(main(page)).not.toContainText("Nothing is marked yet");
  await add(page, "https://www.youtube.com/feed\n\nfacebook.com", "Neutral");
  await expect(toast(page)).toHaveText("2 apps and websites → Neutral · shown data recalculated");
  await expect(row(page, "youtube.com")).toContainText("Website");

  // The template leaves what was chosen by hand.
  await page.getByRole("button", { name: "Use a template" }).click();
  await box(popup, "Template").selectOption("Pharmacy and clinic counter");
  await expect(popup.getByRole("group", { name: "What is in it" })).toContainText("1mg.com");
  await popup.getByRole("button", { name: "Add to the list" }).click();
  await expect(toast(page)).toContainText("3 stayed as they were · shown data recalculated");
  await expect(box(page, "Group for Microsoft Excel")).toHaveValue("productive");
  await expect(box(page, "Group for Marg ERP")).toHaveValue("productive");

  await page.getByRole("button", { name: "Remove Marg ERP" }).click();
  await expect(toast(page)).toHaveText("Marg ERP removed · now neutral · shown data recalculated");
  await expect(row(page, "Marg ERP")).toHaveCount(0);

  // Without a team there is no list to make for one, and the page says what to do.
  await page.getByRole("button", { name: "New team list" }).click();
  await expect(popup).toContainText("There are no teams yet.");
  await expect(popup.getByRole("link", { name: "Open teams" })).toHaveAttribute("href", "/set-teams");
});

test("a profile is made for chosen people, and User Master gives it too", async ({ page }) => {
  const { admin, person, team } = await withAnHourOnYouTube();
  await openAs(page, admin.username, "/mon-profiles");
  const popup = page.getByRole("dialog");
  const counts = async () => {
    const [says] = await sql(
      "select app.verdict_of(entity_id, id, 'Avid Editor', null) as is from public.users where id = $1",
      [person.id],
    );
    return says!.is;
  };
  await page.getByRole("button", { name: "New profile" }).click();
  await popup.getByRole("button", { name: "Create" }).click();
  await expect(popup).toContainText("Enter a name of 2 to 60 letters.");
  await box(popup, "Name").fill("Video editors");
  await box(popup, "Start from").selectOption("Template: Design and marketing");
  await popup.getByRole("button", { name: "Create" }).click();
  await expect(page.getByRole("tab", { name: "Video editors profile" })).toHaveAttribute("aria-selected", "true");
  await expect(main(page)).toContainText("Nobody has this profile yet.");
  await add(page, "Avid Editor", "Productive");
  await expect(row(page, "Avid Editor")).toContainText("Profile");
  expect(await counts()).toBe("neutral");

  // What the profile doesn't name depends on each person's team, so the page doesn't say a group for it.
  await add(page, "Avid Player", "Neutral");
  await page.getByRole("button", { name: "Remove Avid Player" }).click();
  await expect(toast(page)).toHaveText("Avid Player removed · shown data recalculated");
  await page.getByRole("tab", { name: "Company list" }).click();
  await add(page, "Zebra Sheets", "Unproductive");
  await expect(row(page, "Zebra Sheets")).toBeVisible();
  await page.getByRole("tab", { name: "Video editors profile" }).click();
  await expect(box(page, "Group for Zebra Sheets").locator("option:checked")).toHaveText("Not set here");
  await box(page, "Group for Zebra Sheets").selectOption("Unproductive");
  await expect(toast(page)).toHaveText("Zebra Sheets → Unproductive · shown data recalculated");
  await expect(page.getByRole("button", { name: "Remove Zebra Sheets" })).toBeVisible();

  // Whoever moves on while the people are on their way finds no pop-up on another list, or later.
  let arrive = () => {};
  const onTheWay = new Promise<void>((done) => (arrive = done));
  await page.route("**/mon-profiles*", async (route) => {
    if (route.request().method() === "POST") await onTheWay;
    await route.continue();
  });
  await page.getByRole("button", { name: "Choose people" }).click();
  await page.getByRole("tab", { name: "Company list" }).click();
  arrive();
  await expect(main(page)).toContainText("Company list · Whole company");
  await page.unroute("**/mon-profiles*");
  await page.getByRole("tab", { name: "Video editors profile" }).click();
  await expect(main(page)).toContainText("Nobody has this profile yet.");
  await expect(popup).toHaveCount(0);

  await page.getByRole("button", { name: "Choose people" }).click();
  await popup.getByRole("checkbox", { name: /^Divya/ }).check();
  await box(popup, "Search name or User ID").fill("karth");
  await popup.getByRole("checkbox", { name: /^Karthik/ }).check();
  await expect(popup).toContainText("2 picked");
  await popup.getByRole("button", { name: "Save" }).click();
  await expect(toast(page)).toHaveText("Saved · counts from today");
  await expect(main(page)).toContainText("Divya Test, Karthik Test");
  expect(await counts()).toBe("productive");

  await page.goto("/set-users");
  const edit = async () => {
    await page.getByRole("row").filter({ hasText: "Karthik Test" }).getByRole("button", { name: "Edit" }).click();
    return box(popup, "Productivity profile");
  };
  await expect(await edit()).toContainText("Video editors");
  await expect(box(popup, "Productivity profile").locator("option:checked")).toHaveText("Video editors");
  await box(popup, "Productivity profile").selectOption({ label: "None (team and company lists)" });
  await popup.getByRole("button", { name: "Save" }).click();
  await expect(toast(page)).toHaveText("Saved");
  expect(await counts()).toBe("neutral");

  await page.goto("/mon-profiles");
  await page.getByRole("tab", { name: "Video editors profile" }).click();
  await expect(main(page)).toContainText("People · 1");
  await page.getByRole("button", { name: "Rename" }).click();
  await box(popup, "Name").fill("Film team");
  await popup.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("tab", { name: "Film team profile" })).toHaveAttribute("aria-selected", "true");
  await page.getByRole("button", { name: "Remove profile" }).click();
  await expect(popup).toContainText("1 person follows their team lists and the company list again from today.");
  await popup.getByRole("button", { name: "Remove", exact: true }).click();
  await expect(page.getByRole("tab", { name: "Company list" })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("tab")).toHaveCount(1);

  // An address that someone kept from before still opens the team's list.
  await sql(
    "insert into public.productivity_groups (entity_id, team_id, verdict) select entity_id, id, 'neutral' from public.teams where id = $1",
    [team.id],
  );
  await page.goto(`/mon-profiles?team=${team.id}`);
  await expect(page.getByRole("tab", { name: "Creative team list" })).toHaveAttribute("aria-selected", "true");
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
