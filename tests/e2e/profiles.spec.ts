import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import readExcelFile from "read-excel-file/node";
import { excelFile } from "../../src/lib/files/excel";
import { expect, test, type Page } from "./test";
import { hash, newDevice, tell } from "./made-up-device";
import { box, flip, newCustomer, openAsDemoPerson, signIn, sql } from "./people";

const toast = (page: Page) => page.locator(".toast.on");
/** A page that was left stays behind the open one, unseen. */
const main = (page: Page) => page.locator("main").filter({ visible: true });
/** A counter, a team or a profile on the page of all of them. */
const place = (page: Page, name: string) =>
  main(page)
    .locator(".pf-place")
    .filter({ has: page.locator("b", { hasText: name }) });
/** The answers about one app, website or kind of website on the open profile. */
const about = (page: Page, name: string) => main(page).getByRole("group", { name, exact: true });
const line = (page: Page, name: string) =>
  main(page)
    .locator(".pf-row")
    .filter({ has: page.getByRole("group", { name, exact: true }) });
const answer = (page: Page, name: string, verdict: string) =>
  about(page, name).getByRole("button", { name: verdict, exact: true }).click();
const expectAnswer = (page: Page, name: string, verdict: string) =>
  expect(about(page, name).getByRole("button", { name: verdict, exact: true })).toHaveAttribute("aria-pressed", "true");
/** How the last 30 days would look. */
const beside = (page: Page) => page.locator("#rsum").filter({ visible: true });

async function openAs(page: Page, username: string, address: string) {
  await page.context().clearCookies();
  await signIn(page, username);
  await expect(page.getByRole("heading", { name: "Yesterday's summary" })).toBeVisible();
  await page.goto(address);
}

/** Types a name that nobody has used yet, and answers for it. */
async function add(page: Page, name: string, verdict: string) {
  await expect(main(page).getByRole("heading", { name: "Add something that isn't here" })).toBeVisible();
  await box(page, "App or website").fill(name);
  await main(page).getByRole("button", { name: "Add", exact: true }).click();
  await answer(page, name, verdict);
}
/** Finds one person, device or place in the first step. */
async function tick(page: Page, name: string) {
  const find = main(page).getByLabel(/^Person, device, /);
  await find.fill(name);
  await find.press("Enter");
  await expect(main(page).getByRole("button", { name: new RegExp(`^${name}`), pressed: true })).toBeVisible();
}
const next = (page: Page) =>
  main(page)
    .getByRole("button", { name: /^Next: / })
    .click();
const everything = (page: Page) =>
  main(page)
    .getByRole("button", { name: /^Everything / })
    .click();
const save = async (page: Page, words: string | RegExp) => {
  await main(page).getByRole("button", { name: "Save", exact: true }).click();
  await expect(toast(page)).toHaveText(words);
  await expect(page).toHaveURL("/mon-profiles");
};
const ofToday = (name: string) => `${name} is saved · it counts from today on`;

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

/** What the one team, one counter or one person gets for an app. */
async function check(page: Page, where: string, app: string) {
  await box(page, "Where").selectOption({ label: where });
  await box(page, "App or website").fill(app);
  await main(page).getByRole("button", { name: "Check", exact: true }).click();
  return main(page).getByRole("status");
}

test("a team is set up in three steps with what it really used, for today or for earlier reports too, and the closest profile wins", async ({
  page,
}) => {
  const { admin, person } = await withAnHourOnYouTube();
  await openAs(page, admin.username, "/mon-profiles");
  await expect(place(page, "Creative")).toContainText("Not set up");
  await expect(place(page, "Creative")).toContainText("Team, 1 person");

  // The whole company first. DayDesk suggests, and nobody has to have opened a name before.
  await main(page).getByRole("link", { name: "Answer 1 new for Whole company" }).click();
  await everything(page);
  await expectAnswer(page, "youtube.com", "Unproductive");
  await expect(line(page, "youtube.com")).toContainText("1h 00m");
  await expect(line(page, "youtube.com")).toContainText("see the kinds of website below");
  await answer(page, "Video and music", "Unproductive"); // Pressed again, a suggestion goes.
  await expect(line(page, "youtube.com")).toHaveClass(/open/);
  await answer(page, "youtube.com", "Unproductive");
  await expect(line(page, "youtube.com")).toContainText("Your own answer for this one");
  await add(page, "Marg ERP", "Productive");
  await expect(line(page, "Marg ERP")).toContainText("not used yet");
  await next(page);
  await expect(main(page)).toContainText("Productive: Marg ERP");
  await save(page, ofToday("Whole company"));
  await expect(place(page, "Whole company")).toContainText("0% productive, 100% unproductive");
  // Yesterday stays as it was.
  expect(await shareOf(person.id)).toEqual({ p: 0, u: 0 });

  // The team, in all reports.
  await main(page).getByRole("link", { name: "Set up Creative" }).click();
  await expect(page.getByRole("heading", { name: "Set up Creative", level: 1 })).toBeVisible();
  await everything(page);
  await expect(line(page, "youtube.com")).toContainText("Unproductive for Whole company");
  await answer(page, "youtube.com", "Productive");
  await expect(beside(page)).toContainText("1h 00m · 100%");
  await main(page).getByText("More choices").filter({ visible: true }).click();
  await box(page, "Past reports").selectOption("Work out all reports again");
  await expect(main(page)).toContainText("Reports that people have already seen can change.");
  await next(page);
  await expect(main(page)).toContainText("For Creative, in all reports:");
  await box(page, "Name").fill("Film team");
  await save(page, "Film team is saved · reports are up to date");
  expect(await shareOf(person.id)).toEqual({ p: 60, u: 0 });
  await expect(place(page, "Creative")).toContainText('1 person. Profile "Film team"');
  await expect(place(page, "Creative")).toContainText("100% productive");

  // What someone leaves is gone.
  await main(page).getByRole("link", { name: "Set up a profile" }).click();
  await main(page)
    .getByRole("button", { name: /^Creative/ })
    .click();
  await expect(main(page).getByRole("button", { name: /^Creative/ })).toContainText('Moves here from "Film team"');
  await main(page).getByRole("link", { name: "Cancel" }).click();
  await main(page).getByRole("link", { name: "Set up a profile" }).click();
  await expect(main(page).getByRole("button", { name: /^Creative/ })).toHaveAttribute("aria-pressed", "false");
  await expect(main(page).getByRole("button", { name: /^Next: / })).toBeDisabled();
  await main(page).getByRole("link", { name: "Cancel" }).click();

  // The page says who decides, and why.
  await expect(await check(page, "Creative", "https://youtube.com/watch")).toHaveText(
    'youtube.com is productive for Creative. The profile "Film team" says so.',
  );
  await expect(await check(page, "Whole company", "youtube.com")).toHaveText(
    "youtube.com is unproductive for the whole company. The whole company's answer counts.",
  );
  await box(page, "Where").selectOption("A person or a device");
  await box(page, "Person or device").fill("Karthik");
  await main(page).getByRole("button", { name: "Check", exact: true }).click();
  await expect(main(page).getByRole("status")).toContainText("youtube.com is productive for Karthik Test");

  // Without the profile the whole company's answer counts again, and only from today unless one says otherwise.
  await main(page).getByRole("link", { name: "Open Film team" }).click();
  await main(page).getByRole("button", { name: "Remove", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Remove", exact: true }).click();
  await expect(toast(page)).toHaveText("Profile removed");
  await expect(page).toHaveURL("/mon-profiles");
  await expect(place(page, "Creative")).toContainText("Not set up");
  expect(await shareOf(person.id)).toEqual({ p: 60, u: 0 });
});

test("a counter with shared computers stands first, and what nobody has decided can count as unproductive", async ({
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
  await expect(main(page)).toContainText("1 area with shared computers isn't set up.");
  await expect(main(page).locator(".pf-place").first()).toContainText("Sales (Head Office)");
  await main(page).getByRole("link", { name: "Set up Sales (Head Office)" }).click();
  await everything(page);
  await expect(line(page, "youtube.com")).toContainText("1h 00m");
  await expect(main(page)).toContainText("What is work at Sales (Head Office)?");
  await main(page).getByText("More choices").filter({ visible: true }).click();
  await box(page, "An app or website that nobody has decided about").selectOption("Counts as unproductive");
  await next(page);
  await expect(main(page)).toContainText("Everything else: unproductive.");
  await box(page, "Name").fill("");
  await main(page).getByRole("button", { name: "Save", exact: true }).click();
  const popup = page.getByRole("dialog");
  await expect(popup).toContainText("Give the profile a name.");
  await popup.getByRole("button", { name: "OK" }).click();
  await box(page, "Name").fill("Billing counter");
  await save(page, ofToday("Billing counter"));
  await expect(place(page, "Sales (Head Office)")).toContainText('1 computer. Profile "Billing counter"');
  await expect(main(page)).not.toContainText("set up.");
  await expect(await check(page, "Sales (Head Office)", "Solitaire")).toHaveText(
    'Solitaire is unproductive at Sales (Head Office). The profile "Billing counter" says so, because of everything else.',
  );
});

test("the last step makes the rule too, and it flags what is unproductive on a shared device", async ({ page }) => {
  const { admin, customer, device } = await withSharedDevice();
  await openAs(page, admin.username, "/profile-new");
  await tick(page, "DEV-001");
  await next(page);
  await add(page, "youtube.com", "Unproductive");
  await next(page);
  await main(page)
    .getByRole("radio", { name: /^Tell me/ })
    .check();
  await box(page, "Name").fill("Billing counter");
  await save(page, ofToday("Billing counter"));

  await main(page).getByRole("link", { name: "Open Billing counter" }).click();
  await next(page);
  await main(page).getByRole("link", { name: "Billing counter: tell me" }).click();
  await expect(page).toHaveURL(/\/rule-/);
  // It follows whatever counts there, also when someone moves the device to another profile.
  await expect(box(page, "Productivity profile").locator("option:checked")).toHaveText("Whichever applies to them");
  await expect(box(page, "For at least (minutes)")).toHaveValue("10");
  await box(page, "For at least (minutes)").fill("0");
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
  await expect(beside(page)).toContainText('something that the profile "Billing counter" marks unproductive');
  await page.getByRole("button", { name: "Save rule" }).click();
  await expect(page).toHaveURL("/mon-rules");
  const listed = page.getByRole("row").filter({ hasText: "Billing counter: tell me" });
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
  await expect(main(page)).toContainText("Billing counter: tell me");
  await expect(main(page)).toContainText("youtube.com, which a productivity profile marks unproductive");

  // It can't go while the rule needs it.
  await page.goto("/mon-profiles");
  await main(page).getByRole("link", { name: "Open Billing counter" }).click();
  await main(page).getByRole("button", { name: "Remove", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Remove" }).click();
  await expect(page.getByRole("dialog")).toContainText("A rule uses this profile.");
});

/** Ticks one thing that a rule is for. */
async function pick(page: Page, tab: string, name: RegExp) {
  const scope = main(page).locator(".scope");
  await scope.getByRole("button", { name: "Add" }).first().click();
  await scope.getByRole("button", { name: tab, exact: true }).click();
  await scope.getByRole("checkbox", { name }).check();
  await scope.getByRole("button", { name: "Add to Include" }).click();
}

test("a rule tries first and then blocks what isn't on the profile, and someone at the device asks for an app and gets it", async ({
  page,
}) => {
  const { admin, customer, device } = await withSharedDevice();
  await openAs(page, admin.username, "/profile-new");
  await tick(page, "DEV-001");
  await next(page);
  await add(page, "Tally", "Productive");
  await add(page, "youtube.com", "Unproductive");
  await next(page);
  await box(page, "Name").fill("Billing counter");
  await save(page, ofToday("Billing counter"));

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
  await expect(beside(page)).toContainText("On trial: none of this is done yet");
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
  const request = main(page).locator(".ban").filter({ hasText: "For the parcels" });
  await expect(request).toContainText("Someone at a shared computer asks to use Stamp Album on DEV-001");
  await request.getByRole("button", { name: "Allow" }).click();
  const popup = page.getByRole("dialog");
  await expect(popup.getByLabel("Put it on").locator("option:checked")).toHaveText("Billing counter");
  await popup.getByLabel("As").selectOption("neutral");
  await popup.getByRole("button", { name: "Allow" }).click();
  await expect(toast(page)).toHaveText("Allowed · it opens there within a minute");
  await expect(request).toHaveCount(0);
  await main(page).getByText("Answered in the last 7 days (1)").click();
  await expect(main(page)).toContainText("Allowed by Divya");
  expect(await judged()).toEqual(["youtube.com block"]);
  await main(page).getByRole("link", { name: "Open Billing counter" }).click();
  await everything(page);
  await expectAnswer(page, "Stamp Album", "Neutral");
});

/** The same spreadsheet again, as Excel would save it. */
async function bookOf(tabs: { name: string; rows: string[][] }[]) {
  async function* each(rows: string[][]) {
    for (const row of rows) yield row.map((words) => ({ words }));
  }
  const parts: Uint8Array[] = [];
  const book = excelFile(
    tabs.map(({ name, rows: [heads, ...rows] }) => ({
      ...{ name, columns: heads!.map((head) => ({ head, width: 20 })) },
      rows: each(rows),
    })),
  );
  for await (const part of book) parts.push(part);
  return Buffer.concat(parts);
}

test("the sheet comes filled, and going back in it saves every column at once, after what was read is shown", async ({
  page,
}) => {
  const { admin, person } = await withAnHourOnYouTube();
  await openAs(page, admin.username, "/mon-profiles");
  await main(page).getByRole("link", { name: "One sheet for all areas" }).click();
  await expect(main(page).getByRole("columnheader", { name: "Creative" })).toBeVisible();
  await expect(main(page).getByRole("row").filter({ hasText: "youtube.com" }).first()).toContainText("1h 00m");
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    main(page).getByRole("link", { name: "Download the sheet" }).click(),
  ]);
  expect(download.suggestedFilename()).toMatch(/\.xlsx$/);
  const tabs = (await readExcelFile(await readFile(await download.path()))).map(({ sheet, data }) => ({
    name: sheet,
    rows: data.map((row) => row.map((cell) => String(cell ?? ""))),
  }));
  const { rows } = tabs[0]!;
  const column = rows[0]!.indexOf("Creative");
  rows.find(([name]) => name === "youtube.com")![column] = "Productive";
  rows.push(
    rows[0]!.map((_, at) => (at === 0 ? "https://www.portal.example/login" : at === column ? "prodctive" : "")),
  );
  const upload = (buffer: Buffer, name: string, mimeType: string) =>
    main(page).getByLabel("The filled sheet").setInputFiles({ name, mimeType, buffer });
  await upload(await bookOf(tabs), "Filled.xlsx", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
  const popup = page.getByRole("dialog");
  await expect(popup).toContainText("One cell isn't clear:");
  await expect(popup).toContainText(`Row ${rows.length}, Creative, says "prodctive"`);
  await popup.getByLabel("portal.example, Creative").selectOption("Productive");
  await popup.getByLabel("Past reports").selectOption("Work out all reports again");
  await popup.getByRole("button", { name: /^Save \d+ answers$/ }).click();
  await expect(toast(page)).toHaveText("2 profiles are saved · reports are up to date");
  await expect(page).toHaveURL("/mon-profiles");
  expect(await shareOf(person.id)).toEqual({ p: 60, u: 0 });
  await main(page).getByRole("link", { name: "Open Creative" }).click();
  await everything(page);
  await expectAnswer(page, "portal.example", "Productive");
  await expectAnswer(page, "youtube.com", "Productive");

  // One team alone has one yellow column. A file without one says so.
  await main(page).getByRole("link", { name: "Fill it in Excel instead" }).click();
  await expect(main(page).getByRole("columnheader", { name: "Is it work here?" })).toBeVisible();
  await upload(Buffer.from("App or website,Is it work here?\nPaint,\n"), "empty.csv", "text/csv");
  await expect(main(page).getByRole("alert")).toContainText("There is no answer in this file yet.");
  await upload(Buffer.from("App or website,Is it work here?\nPaint,No\n"), "one.csv", "text/csv");
  await expect(popup).toContainText("1 answer was read, for Creative.");
  await popup.getByRole("button", { name: "Save 1 answer" }).click();
  await expect(toast(page)).toHaveText(ofToday("Creative"));
});

test("a sheet from before 27 December 2026 still fills several profiles, and names the rows that can't be read", async ({
  page,
}) => {
  const { admin, customer } = await withAnHourOnYouTube();
  // This company has a word of its own for a team.
  await sql("insert into public.terminology (entity_id, word, singular, plural) values ($1, 'team', 'Crew', 'Crews')", [
    customer.id,
  ]);
  await openAs(page, admin.username, "/profile-sheet");
  const popup = page.getByRole("dialog");
  await main(page)
    .getByLabel("The filled sheet")
    .setInputFiles({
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
  await expect(popup).toContainText("This is a sheet of the older kind, with 7 rows.");
  await popup.getByRole("button", { name: "Save 7 rows" }).click();
  await expect(popup.getByRole("status")).toContainText("Billing (new): 3 apps and websites");
  await expect(popup.getByRole("status")).toContainText("Whole company: 1 app or website");
  await expect(popup.getByRole("status")).toContainText("Nobody's (new): 1 app or website. It applies to nobody yet");
  const notSaved = popup.getByRole("alert").filter({ hasText: "Not saved from these rows" });
  await expect(notSaved).toContainText('Row 4: the group is "Bad". Write Productive, Neutral or');
  await expect(notSaved).toContainText('Row 7: no profile is filled in for "notes.example".');
  // In the company's own word for a team. What is in the row is saved all the same.
  const whom = popup.getByRole("alert").filter({ hasText: "What is in it was saved" });
  await expect(whom).toContainText('Row 5: nothing here is called "Crew: Nobody".');
  await popup.getByRole("button", { name: "Close" }).last().click();
  await page.goto("/mon-profiles");
  await expect(place(page, "Creative")).toContainText('Profile "Billing"');
  await expect(place(page, "Nobody's")).toContainText("For nobody yet");
});

test("two Admins at the same time: each saves only what they changed, and an editor opens with what is saved by then", async ({
  page,
}) => {
  const { admin, customer } = await withAnHourOnYouTube();
  await openAs(page, admin.username, "/mon-profiles");
  await main(page).getByRole("link", { name: "Set up Creative" }).click();
  await add(page, "Paint", "Neutral");
  await next(page);
  await box(page, "Name").fill("Front desk");
  await save(page, ofToday("Front desk"));
  /** What someone else does meanwhile. */
  const renamed = (name: string) =>
    sql("update public.productivity_profiles set name = $2 where entity_id = $1", [customer.id, name]);
  await main(page).getByRole("link", { name: "Open Front desk" }).click();
  await everything(page);
  await expectAnswer(page, "Paint", "Neutral");
  await add(page, "Notepad", "Neutral");
  await renamed("Reception");
  await next(page);
  await save(page, ofToday("Reception"));
  // Opened once more after another change, it shows that change, and not the draft that was left.
  await main(page).getByRole("link", { name: "Open Reception" }).click();
  await everything(page);
  await expectAnswer(page, "Notepad", "Neutral");
  await next(page);
  await box(page, "Name").fill("Never mind");
  await main(page).getByRole("link", { name: "Productivity Profiles" }).click();
  await renamed("Welcome desk");
  // By either name: the list may have heard of it already.
  await main(page)
    .getByRole("link", { name: /Open (Reception|Welcome desk)/ })
    .click();
  await next(page);
  await expect(box(page, "Name")).toHaveValue("Welcome desk");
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
  await tick(page, "Divya");
  await next(page);
  await add(page, "Avid Editor", "Productive");
  await next(page);
  await box(page, "Name").fill("Video editors");
  await save(page, ofToday("Video editors"));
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
  await expect(place(page, "Divya Test and Karthik Test")).toContainText('Profile "Video editors"');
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
  await expect(place(page, "Whole company")).toContainText("productive");
  await expect(main(page).getByRole("button")).toHaveCount(0);
  await expect(main(page).getByRole("combobox")).toHaveCount(0);
  await expect(main(page).getByRole("link", { name: /Set up|sheet/ })).toHaveCount(0);
  await main(page).getByRole("link", { name: "Open Creative" }).click();
  await expect(page.getByRole("heading", { name: "Creative", level: 1 })).toBeVisible();
  await expectAnswer(page, "youtube.com", "Productive");
  await expect(about(page, "youtube.com").getByRole("button", { name: "Neutral" })).toBeDisabled();
  await expect(main(page).getByRole("button", { name: /Save|Remove|Next|Add/ })).toHaveCount(0);
  await expect(main(page)).toContainText("Productive: ");
  for (const address of ["/profile-new", "/profile-sheet"]) {
    await page.goto(address);
    await expect(page.getByRole("heading", { name: "Page not found" })).toBeVisible();
  }
  expect((await page.request.get("/mon-profiles/sheet?for=all")).status()).toBe(404);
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
