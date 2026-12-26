import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "./test";
import { hash, newDevice, tell } from "./made-up-device";
import { box, flip, newCustomer, openAsDemoPerson, signIn, sql } from "./people";

const row = (page: Page, name: string) => page.getByRole("row", { name: new RegExp(`^${name}`) });
const toast = (page: Page) => page.locator(".toast.on");
const main = (page: Page) => page.locator("main").filter({ visible: true });
/** What the open profile says, beside its blocks. A page that was left stays behind it, unseen. */
const summary = (page: Page) => page.locator("#rsum").filter({ visible: true });

async function openAs(page: Page, username: string, address: string) {
  await page.context().clearCookies();
  await signIn(page, username);
  await expect(page.getByRole("heading", { name: "Yesterday's summary" })).toBeVisible();
  await page.goto(address);
}

/** Puts names into the open profile, by hand. Nothing is saved yet. */
async function add(page: Page, names: string, group: string) {
  await box(page, "App or website, one on each line").fill(names);
  await box(page, "Group").selectOption(group);
  await page.getByRole("button", { name: "Add", exact: true }).first().click();
}

/** Picks one thing that the open profile is for. */
async function pick(page: Page, tab: string, name: RegExp) {
  const scope = page.locator("main .scope").filter({ visible: true });
  await scope.getByRole("button", { name: "Add" }).first().click();
  await scope.getByRole("button", { name: tab, exact: true }).click();
  await scope.getByRole("checkbox", { name }).check();
  await scope.getByRole("button", { name: "Add to Include" }).click();
}

const save = async (page: Page, words = "Saved · counts from today on") => {
  await page.getByRole("button", { name: /^(Save|Create profile)$/ }).click();
  await expect(toast(page)).toHaveText(words);
  await expect(page).toHaveURL("/mon-profiles");
};

/** A customer with one device, which many people use and nobody signs in to. */
async function withSharedDevice() {
  const customer = await newCustomer();
  const admin = await customer.add("admin", { firstName: "Divya" });
  const device = await newDevice(customer, admin);
  await sql("update public.devices set device_use = 'shared', person_id = null where id = $1", [device.id]);
  await sql("delete from public.device_assignments where device_id = $1 and ends_at is not null", [device.id]);
  await sql("update public.device_assignments set starts_at = now() - interval '30 days' where device_id = $1", [
    device.id,
  ]);
  return { admin, customer, device };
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

const shareOf = async (person: string) => {
  const [day] = await sql(
    "select productive_min as p, unproductive_min as u from public.daily_summaries where person_id = $1",
    [person],
  );
  return day;
};

test("a change counts from today on, or in earlier reports too when that is chosen, and the closest profile wins", async ({
  page,
}) => {
  const { admin, person } = await withAnHourOnYouTube();
  await openAs(page, admin.username, "/mon-profiles");
  await expect(row(page, "Company list")).toContainText("Nothing yet");

  // Nobody has to have opened it, and yesterday stays as it was.
  await page.getByRole("link", { name: /Company list/ }).click();
  await add(page, "https://www.youtube.com/feed\n\nMarg ERP", "Unproductive");
  await expect(row(page, "youtube.com")).toContainText("Website");
  await expect(row(page, "youtube.com")).toContainText("not saved yet");
  await expect(summary(page)).toContainText("For everyone and every device");
  await save(page);
  await expect(row(page, "Company list")).toContainText("2 unproductive");
  expect(await shareOf(person.id)).toEqual({ p: 0, u: 0 });

  // A profile of the team, in all reports.
  await page.getByRole("link", { name: "New profile" }).click();
  await box(page, "Profile name").fill("Film team");
  await page.getByRole("button", { name: /^Design and marketing/ }).click();
  await expect(box(page, "Group for youtube.com")).toHaveValue("neutral");
  await box(page, "Group for youtube.com").selectOption("Productive");
  await pick(page, "Teams", /Creative/);
  await expect(page.locator(".sc-res").filter({ visible: true })).toContainText("Applies to 1 person");
  await page.getByRole("button", { name: "All reports" }).click();
  await expect(summary(page)).toContainText("Reports that people have already seen can change.");
  await save(page, "Saved · reports are up to date");
  expect(await shareOf(person.id)).toEqual({ p: 60, u: 0 });
  await expect(row(page, "Film team")).toContainText("Team: Creative");
  await expect(row(page, "Film team")).toContainText("1 person");
  // The next new profile begins empty, and what someone cancels is gone.
  await page.getByRole("link", { name: "New profile" }).click();
  await expect(box(page, "Profile name")).toHaveValue("");
  await box(page, "Profile name").fill("Never mind");
  await expect(summary(page)).toContainText("For nobody yet: nothing yet");
  await page.getByRole("link", { name: "Cancel" }).click();
  await page.getByRole("link", { name: "New profile" }).click();
  await expect(box(page, "Profile name")).toHaveValue("");
  await page.getByRole("link", { name: "Cancel" }).click();

  // The page says who decides, and why.
  await box(page, "Person or device").fill("Karthik");
  await box(page, "App or website").fill("https://youtube.com/watch");
  await page.getByRole("button", { name: "Show", exact: true }).click();
  await expect(main(page).getByRole("status")).toContainText('Film team decides, because of "youtube.com".');
  await expect(row(page, "Company list Decides|Company list the company")).toHaveCount(1);

  // Without the profile the company's list counts again, and only from today unless one says otherwise.
  await page.getByRole("link", { name: /Film team/ }).click();
  await page.getByRole("button", { name: "Remove", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Remove", exact: true }).click();
  await expect(toast(page)).toHaveText("Profile removed");
  await expect(page).toHaveURL("/mon-profiles");
  await expect(row(page, "Film team")).toHaveCount(0); // Also not in the answer from before.
  expect(await shareOf(person.id)).toEqual({ p: 60, u: 0 });
});

test("a shared device has a profile, and what was used but is on no list is marked with one click", async ({
  page,
}) => {
  const { admin, customer } = await withAnHourOnYouTube();
  await sql(
    `insert into public.subscriptions (entity_id, plan, device_seats, work_seats, price, device_price, work_price, currency,
       term_start, term_end) values ($1, 'both', 2, 5, 'custom', 450, 90, 'INR', '2026-12-01', '2027-11-30')`,
    [customer.id],
  );
  await sql(
    "update public.devices set device_use = 'shared', ownership = 'company', seat_state = 'ok' where entity_id = $1",
    [customer.id],
  );
  await openAs(page, admin.username, "/mon-profiles");
  await expect(page.locator(".kpi").filter({ hasText: "Shared devices without a profile" })).toContainText("1");
  await expect(row(page, "youtube.com")).toContainText("1h 00m");
  await box(page, "Group for youtube.com").selectOption("Neutral");
  await expect(toast(page)).toHaveText("youtube.com → Neutral");
  await expect(main(page)).toContainText("Everything that was used in the last 30 days is on a list");

  await page.getByRole("link", { name: "New profile" }).click();
  await page.getByRole("button", { name: "Create profile" }).click();
  const popup = page.getByRole("dialog");
  await expect(popup).toContainText("Give the profile a name (block 1).");
  await popup.getByRole("button", { name: "OK" }).click();
  await box(page, "Profile name").fill("Billing counter");
  await add(page, "youtube.com", "Unproductive");
  await add(page, "Marg ERP", "Productive");
  await page.getByRole("button", { name: "Remove Marg ERP" }).click();
  await expect(row(page, "Marg ERP")).toHaveCount(0);
  await box(page, "Everything that is not on this list").selectOption("Unproductive");
  await pick(page, "Devices", /DEV-001/);
  await expect(page.locator(".sc-res").filter({ visible: true })).toContainText("and 1 device");
  await expect(summary(page)).toContainText("Device: DEV-001");
  await save(page);
  await expect(row(page, "Billing counter")).toContainText("1 unproductive, everything else unproductive");
  await expect(page.locator(".kpi").filter({ hasText: "Shared devices without a profile" })).toContainText("0");
  const says = async (app: string) => {
    await box(page, "Person or device").fill("DEV-001");
    await box(page, "App or website").fill(app);
    await page.getByRole("button", { name: "Show", exact: true }).click();
    return main(page).getByRole("status").filter({ hasText: "decides" });
  };
  await expect(await says("Solitaire")).toContainText('Billing counter decides, because of "everything else".');
});

test("a rule flags what a profile marks unproductive on a shared device, and the two lead to each other", async ({
  page,
}) => {
  const { admin, customer, device } = await withSharedDevice();
  await openAs(page, admin.username, "/mon-profiles");
  await page.getByRole("link", { name: "New profile" }).click();
  await box(page, "Profile name").fill("Billing counter");
  await add(page, "youtube.com", "Unproductive");
  await pick(page, "Devices", /DEV-001/);
  await save(page);

  await page.getByRole("link", { name: /Billing counter/ }).click();
  await expect(main(page)).toContainText("No rule names this profile yet.");
  await page.getByRole("link", { name: "New rule with it" }).click();
  await expect(page).toHaveURL(/\/rule-new\?profile=/);
  await expect(box(page, "Productivity profile").locator("option:checked")).toHaveText("Billing counter");
  await box(page, "Rule name").fill("YouTube at the counter");
  await box(page, "For at least (minutes)").fill("0");
  await pick(page, "Devices", /DEV-001/);
  await expect(page.locator(".sc-res").filter({ visible: true })).toContainText("1 device");
  // Nobody has a name on a shared device, so not every kind of rule works there.
  const aboutPeople = main(page).getByText(
    "This kind of rule is about people. It never fires on the shared device here.",
  );
  await expect(aboutPeople).toHaveCount(0);
  await main(page)
    .getByRole("button", { name: /^Late start or early finish/ })
    .click();
  await expect(aboutPeople).toBeVisible();
  await main(page)
    .getByRole("button", { name: /^Used something outside the profile/ })
    .click();
  await expect(aboutPeople).toHaveCount(0);
  await box(page, "Productivity profile").selectOption("Billing counter");
  await box(page, "For at least (minutes)").fill("0");
  await main(page).getByRole("checkbox", { name: "Email their reporting manager" }).check();
  await expect(summary(page)).toContainText(
    'When anyone at Device: DEV-001 opens something that the profile "Billing counter" marks unproductive, email their reporting manager.',
  );
  await page.getByRole("button", { name: "Create rule" }).click();
  await expect(page).toHaveURL("/mon-rules");
  const listed = page.getByRole("row").filter({ hasText: "YouTube at the counter" });
  await expect(listed).toContainText("1 device");
  await expect(listed).toContainText("Never");

  // As if it had been made a while ago: a rule says nothing of before that.
  await sql("update public.rules set active_since = now() - interval '1 hour' where entity_id = $1", [customer.id]);
  const from = new Date(Date.now() - 60_000);
  await tell(device, "upload-batch", {
    batchId: randomUUID(),
    events: [],
    apps: [
      {
        ...{
          id: randomUUID(),
          account: hash("counter"),
          app: "Google Chrome",
          address: "https://www.youtube.com/watch?v=1",
        },
        ...{ from: from.toISOString(), to: new Date(from.getTime() + 30_000).toISOString() },
      },
    ],
  });
  await page.goto("/mon-alerts");
  await expect(main(page)).toContainText("YouTube at the counter");
  await expect(main(page)).toContainText("youtube.com, which a productivity profile marks unproductive");

  await page.goto("/mon-profiles");
  await page.getByRole("link", { name: /Billing counter/ }).click();
  await expect(main(page).getByRole("link", { name: "YouTube at the counter" })).toBeVisible();
  // It can't go while the rule needs it.
  await main(page).getByRole("button", { name: "Remove", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Remove" }).click();
  await expect(page.getByRole("dialog")).toContainText("A rule uses this profile.");
});

test("a rule tries first and then blocks what isn't on the profile, and someone at the device asks for an app and gets it", async ({
  page,
}) => {
  const { admin, customer, device } = await withSharedDevice();
  await openAs(page, admin.username, "/mon-profiles");
  await page.getByRole("link", { name: "New profile" }).click();
  await box(page, "Profile name").fill("Billing counter");
  await add(page, "Tally", "Productive");
  await add(page, "youtube.com", "Unproductive");
  await pick(page, "Devices", /DEV-001/);
  await save(page);

  await page.goto("/rule-new");
  await main(page)
    .getByRole("button", { name: /^Used something outside the profile/ })
    .click();
  await box(page, "Rule name").fill("Only billing at the counter");
  await box(page, "What to watch for").selectOption("outside");
  await box(page, "For at least (minutes)").fill("0");
  await pick(page, "Devices", /DEV-001/);
  await main(page).getByRole("checkbox", { name: "Block the site or app" }).check();
  // It begins with a trial by itself.
  await expect(main(page).getByRole("button", { name: "Try it first" })).toHaveAttribute("aria-pressed", "true");
  await expect(summary(page)).toContainText("On trial: none of this is done yet");
  await page.getByRole("button", { name: "Create rule" }).click();
  await expect(page).toHaveURL("/mon-rules");
  const listed = page.getByRole("row").filter({ hasText: "Only billing at the counter" });
  await expect(listed).toContainText("On trial");

  type Told = { settings: { otherAccounts: { rules?: { id: string; type: string; do: object }[] } } };
  const told = async () => {
    const message = { settingsVersion: 0, programVersion: "0.2.0", pcClock: new Date().toISOString() };
    const reply = (await tell(device, "check-in", message)) as Told;
    return reply.settings.otherAccounts.rules ?? [];
  };
  const judged = async () => {
    const items = [{ app: "Tally" }, { site: "youtube.com" }, { app: "Stamp Album" }];
    const reply = (await tell(device, "judge", { account: hash("counter"), items })) as {
      answers: { app?: string; site?: string; answer: string; state?: string }[];
    };
    return reply.answers.map(({ app, site, answer, state }) => [app ?? site, answer, state].filter(Boolean).join(" "));
  };
  expect(await told()).toEqual([]);
  expect(await judged()).toEqual([]);

  // What was used in the meantime stands on the rule's page, and nobody was told.
  await sql("update public.rules set active_since = now() - interval '1 hour' where entity_id = $1", [customer.id]);
  const from = new Date(Date.now() - 60_000);
  const times = { from: from.toISOString(), to: new Date(from.getTime() + 30_000).toISOString() };
  await tell(device, "upload-batch", {
    batchId: randomUUID(),
    events: [],
    apps: [{ id: randomUUID(), account: hash("counter"), app: "Stamp Album", ...times }],
  });
  await listed.getByRole("link").first().click();
  await expect(main(page).getByRole("row").filter({ hasText: "Stamp Album" })).toContainText("1 device");
  await expect(main(page).getByRole("row").filter({ hasText: "Tally" })).toHaveCount(0);
  expect(await sql("select 1 from public.alerts where entity_id = $1", [customer.id])).toEqual([]);

  await main(page).getByRole("button", { name: "For real" }).click();
  await page.getByRole("button", { name: "Save rule" }).click();
  await expect(page).toHaveURL("/mon-rules");
  await expect(listed).not.toContainText("On trial");
  expect(await told()).toMatchObject([{ type: "profile", do: { block: true, ask: true } }]);
  expect(await judged()).toEqual(["Stamp Album ask", "youtube.com block"]);

  // The window came, and "Ask for it" was pressed.
  const rule = (await told())[0]!.id;
  const [fire, account] = [randomUUID(), hash("counter")];
  await tell(device, "upload-batch", {
    batchId: randomUUID(),
    events: [],
    ruleFires: [{ id: fire, rule, account, at: new Date().toISOString(), what: "Stamp Album", block: "ask" }],
    ruleAnswers: [{ id: randomUUID(), account, fire, ask: true, note: "For the parcels" }],
  });
  await page.goto("/mon-profiles");
  await expect(main(page).getByRole("heading", { name: "Asked for · 1 waiting" })).toBeVisible();
  const request = main(page).getByRole("row").filter({ hasText: "For the parcels" });
  await expect(request).toContainText("Someone at a shared device");
  await request.getByRole("button", { name: "Allow" }).click();
  const popup = page.getByRole("dialog");
  await expect(popup.getByLabel("Put it on").locator("option:checked")).toHaveText("Billing counter");
  await popup.getByLabel("As").selectOption("neutral");
  await popup.getByRole("button", { name: "Allow" }).click();
  await expect(toast(page)).toHaveText("Allowed · it opens there within a minute");
  await expect(request).toContainText("Allowed by Divya");
  expect(await judged()).toEqual(["youtube.com block"]);
  await main(page)
    .getByRole("link", { name: /Billing counter/ })
    .first()
    .click();
  await expect(main(page).getByRole("row").filter({ hasText: "Stamp Album" })).toBeVisible();
});

test("one sheet fills several profiles, and names the rows that can't be read", async ({ page }) => {
  const { admin, customer } = await withAnHourOnYouTube();
  // This company has a word of its own for a team.
  await sql("insert into public.terminology (entity_id, word, singular, plural) values ($1, 'team', 'Crew', 'Crews')", [
    customer.id,
  ]);
  await openAs(page, admin.username, "/mon-profiles");
  const popup = page.getByRole("dialog");
  await page.getByRole("button", { name: "Download a sheet" }).click();
  await box(popup, "Start with").selectOption("Pharmacy and clinic counter");
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    popup.getByRole("link", { name: "Download" }).click(),
  ]);
  expect(download.suggestedFilename()).toMatch(/\.xlsx$/);
  await expect(popup).toHaveCount(0);

  await page.getByRole("button", { name: "Upload a sheet" }).click();
  const file = popup.getByLabel("Spreadsheet (.xlsx or .csv)");
  await popup.getByRole("button", { name: "Upload" }).click();
  await expect(popup).toContainText("Choose a spreadsheet.");
  // The sheet goes straight back in as it is.
  await file.setInputFiles({
    name: "Sheet.xlsx",
    mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    buffer: await readFile(await download.path()),
  });
  await popup.getByRole("button", { name: "Upload" }).click();
  await expect(popup.getByRole("status")).toContainText("apps and websites");
  await popup.getByRole("button", { name: "Close" }).last().click();

  await page.getByRole("button", { name: "Upload a sheet" }).click();
  await file.setInputFiles({
    name: "list.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(
      [
        "Profile,Applies to,Kind,App or website,Group",
        "Billing,Crew: Creative,,Marg ERP,Productive",
        "Billing,,Name contains,game,Unproductive",
        "Billing,,,youtube.com,Bad",
        "Billing,crew: Nobody,,facebook.com,Neutral",
        "Company list,,,tally.example,Productive",
        ",,,notes.example,Neutral",
        "Nobody's,,,Paint,Neutral",
      ].join("\n"),
    ),
  });
  await popup.getByRole("button", { name: "Upload" }).click();
  await expect(popup.getByRole("status")).toContainText("Billing (new): 3 apps and websites");
  await expect(popup.getByRole("status")).toContainText("Company list: 1 app or website");
  await expect(popup.getByRole("status")).toContainText("Nobody's (new): 1 app or website. It applies to nobody yet");
  const notSaved = popup.getByRole("alert").filter({ hasText: "Not saved from these rows" });
  await expect(notSaved).toContainText('Row 4: the group is "Bad". Write Productive, Neutral or');
  await expect(notSaved).toContainText('Row 7: no profile is filled in for "notes.example".');
  // In the company's own word for a team. What is in the row is saved all the same.
  const whom = popup.getByRole("alert").filter({ hasText: "What is in it was saved" });
  await expect(whom).toContainText('Row 5: nothing here is called "Crew: Nobody".');
  await popup.getByRole("button", { name: "Close" }).last().click();
  await expect(row(page, "Billing")).toContainText("Crew: Creative");

  // A list of a profile takes a sheet, a template and another list too. What is there stays.
  await page.getByRole("link", { name: /Billing/ }).click();
  await page.getByRole("button", { name: "Add from a sheet" }).click();
  await file.setInputFiles("tests/files/productivity-list.xlsx");
  await popup.getByRole("button", { name: "Add" }).click();
  await expect(popup.getByRole("alert")).toContainText('Not read: row 5: has the group "great"');
  await popup.getByRole("button", { name: "Close" }).last().click();
  await expect(main(page)).toContainText("Tally Prime");
  await page.getByRole("button", { name: "Add a template" }).click();
  await box(popup, "Template").selectOption("Pharmacy and clinic counter");
  await expect(popup.getByRole("group", { name: "What is in it" })).toContainText("1mg.com");
  await popup.getByRole("button", { name: "Add" }).click();
  await expect(toast(page)).toContainText("not saved yet");
  await page.getByRole("button", { name: "Copy from another list" }).click();
  await popup.getByRole("button", { name: "Add" }).click();
  await expect(popup).toHaveCount(0);
  await box(page, "Search in this list").fill("marg");
  await expect(box(page, "Group for Marg ERP")).toHaveValue("productive");
  await save(page);
});

test("two Admins at the same time: each saves only what they changed, and an editor opens with what is saved by then", async ({
  page,
}) => {
  const { admin, customer } = await withAnHourOnYouTube();
  await openAs(page, admin.username, "/profile-new");
  await box(page, "Profile name").fill("Front desk");
  await add(page, "Paint", "Neutral");
  await save(page);
  /** What someone else does meanwhile. */
  const renamed = (name: string) =>
    sql("update public.productivity_profiles set name = $2 where entity_id = $1", [customer.id, name]);
  await page.getByRole("link", { name: /Front desk/ }).click();
  await expect(box(page, "Profile name")).toHaveValue("Front desk");
  await add(page, "Notepad", "Neutral");
  await renamed("Reception");
  await save(page);
  await expect(row(page, "Reception")).toContainText("2 neutral");
  // Opened once more after another change, it shows that change, and not the draft that was left.
  await page.getByRole("link", { name: /Reception/ }).click();
  await box(page, "Profile name").fill("Never mind");
  await page.getByRole("link", { name: "Cancel" }).click();
  await renamed("Welcome desk");
  // By either name: the list may have heard of it already.
  await page.getByRole("link", { name: /Reception|Welcome desk/ }).click();
  await expect(box(page, "Profile name")).toHaveValue("Welcome desk");
});

test("User Master gives a person a profile of their own, and an old address still opens a list", async ({ page }) => {
  const { admin, person, team, customer } = await withAnHourOnYouTube();
  await openAs(page, admin.username, "/profile-new");
  const popup = page.getByRole("dialog");
  const counts = async () => {
    const [says] = await sql(
      "select app.verdict_of(entity_id, id, 'Avid Editor', null) as is from public.users where id = $1",
      [person.id],
    );
    return says!.is;
  };
  await box(page, "Profile name").fill("Video editors");
  await add(page, "Avid Editor", "Productive");
  await pick(page, "People", /^Divya/);
  await save(page);
  expect(await counts()).toBe("neutral");

  await page.goto("/set-users");
  const give = async (option: string) => {
    await page.getByRole("row").filter({ hasText: "Karthik Test" }).getByRole("button", { name: "Edit" }).click();
    await box(popup, "Productivity profile").selectOption({ label: option });
    await popup.getByRole("button", { name: "Save" }).click();
    await expect(toast(page)).toHaveText("Saved");
    await expect(popup).toHaveCount(0);
  };
  await give("Video editors");
  expect(await counts()).toBe("productive");
  await page.goto("/mon-profiles");
  await expect(row(page, "Video editors")).toContainText("Divya Test, Karthik Test");
  await page.goto("/set-users");
  await give("None of their own");
  expect(await counts()).toBe("neutral");

  // A team's list from before 25 December 2026 is a profile with the ID of the team.
  await sql("insert into public.productivity_profiles (id, entity_id, name) values ($1, $2, 'Creative')", [
    team.id,
    customer.id,
  ]);
  await page.goto(`/mon-profiles?team=${team.id}`);
  await expect(page).toHaveURL(`/profile-${team.id}`);
  await expect(page.getByRole("heading", { name: "Creative", level: 1 })).toBeVisible();
});

test("a Manager reads the profiles and changes nothing, and an Employee has no such page", async ({ page }) => {
  await openAsDemoPerson(page, "rahul.v", "/mon-profiles");
  await expect(row(page, "Company list")).toContainText("productive");
  await expect(row(page, "Creative")).toContainText("Team: Creative");
  await expect(main(page).getByRole("button")).toHaveCount(0);
  await expect(main(page).getByRole("combobox")).toHaveCount(0);
  await page.getByRole("link", { name: /Creative/ }).click();
  await expect(row(page, "youtube.com")).toContainText("Productive");
  await expect(page.getByRole("button", { name: /Save|Remove/ })).toHaveCount(0);
  // Reading a long list needs the search and the pages, also for someone who can't change it.
  await box(page, "Search in this list").fill("youtu");
  await expect(row(page, "youtube.com")).toBeVisible();
  await expect(main(page).getByRole("table").getByRole("row")).toHaveCount(2);
  await main(page).getByRole("button", { name: /^All / }).click();
  await expect(box(page, "Everything that is not on this list")).toBeDisabled();
  await expect(box(page, "Profile name")).toBeDisabled();
  await page.goto("/profile-new");
  await expect(page.getByRole("heading", { name: "Page not found" })).toBeVisible();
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
