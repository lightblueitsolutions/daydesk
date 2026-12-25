import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "./test";
import { expectEasyToUse } from "./easy-to-use";
import { hash, newDevice, send, take, tell } from "./made-up-device";
import { as, office, press, toast } from "./office";
import { box, emailsTo, flip, newestEmailTo, sql } from "./people";
import { testCronSecret } from "./stand-ins";

/** The office, with Kiran at a device of their own in Interactive mode. Mira is their reporting manager. */
async function withDevice() {
  const all = await office();
  await sql(
    "update public.users set is_monitored = true, mode_override = 'interactive', reporting_manager_id = $2 where id = $1",
    [all.employee.id, all.manager.id],
  );
  return { ...all, device: await newDevice(all.customer, all.employee) };
}
type Told = { id: string; type: string; do: object; [part: string]: unknown };
type Reply = { settings: { version: number; otherAccounts: { rules?: Told[] } } | null };
const checkIn = (device: { key: string }, settingsVersion = 0) =>
  tell(device, "check-in", {
    settingsVersion,
    programVersion: "0.3.0",
    pcClock: new Date().toISOString(),
    account: { name: "SHOTS-01\\kiran", fingerprint: hash("someone") },
  }) as Promise<Reply>;
const rulesOf = async (device: { key: string }) => (await checkIn(device)).settings!.otherAccounts.rules ?? [];

const row = (page: Page, words: string) => page.getByRole("row").filter({ hasText: words });
const action = (page: Page, name: string) => page.getByRole("checkbox", { name });
async function wholeCompany(page: Page) {
  const scope = page.locator(".scope");
  await scope.getByRole("button", { name: "Add" }).first().click();
  await scope.getByRole("button", { name: "Whole company", exact: true }).click();
  await scope.getByRole("checkbox", { name: "Whole company" }).check();
  await scope.getByRole("button", { name: "Add to Include" }).click();
  await expect(scope).toContainText("Applies to 5 people on 1 device");
}

test("a rule is made, reaches the device, fires with a picture and a clip, and tells the manager in its own words", async ({
  browser,
  request,
}) => {
  const { customer, admin, manager, device } = await withDevice();
  const before = (await checkIn(device)).settings!.version;
  const page = await as(browser, admin, "/mon-rules");
  await expect(page.getByText("No rules yet.")).toBeVisible();
  await page.getByRole("link", { name: "New rule" }).first().click();
  await expect(page).toHaveURL("/rule-new");

  await test.step("a rule that isn't complete says what is missing", async () => {
    await press(page, "Create rule");
    await expect(page.getByText("Pick a type (block 1).")).toBeVisible();
    await expectEasyToUse(page, "A rule that isn't complete");
    await press(page, "OK");
  });

  await box(page, "Rule name").fill("Shopping in work time");
  await page.getByRole("button", { name: /^Website or app used/ }).click();
  await box(page, "Site, app or category").fill("shop.example");
  await box(page, "For at least (minutes)").fill("3");
  await wholeCompany(page);
  for (const name of ["Take one screenshot", "Start a screen recording", "Warn the employee", "Email their reporting"])
    await action(page, name).check();
  await expect(
    page.getByText(/^When anyone in the company uses shop\.example for 3 min, take one screenshot/),
  ).toBeVisible();
  await press(page, "Create rule");
  await expect(page).toHaveURL("/mon-rules");
  await expect(row(page, "Shopping in work time")).toContainText("Never");
  await expectEasyToUse(page, "Rules");
  // The next new rule begins empty.
  await page.getByRole("link", { name: "New rule" }).first().click();
  await expect(box(page, "Rule name")).toHaveValue("");
  await page.getByRole("link", { name: "Cancel" }).click();
  await expect(page).toHaveURL("/mon-rules");

  const reply = await checkIn(device, before);
  const [told] = reply.settings!.otherAccounts.rules!;
  expect(told).toEqual({
    id: expect.any(String),
    type: "web",
    minutes: 3,
    sites: ["shop.example"],
    do: { screenshot: true, record: 2, warn: true },
  });

  await test.step("its message gets other words", async () => {
    await page.goto("/set-templates");
    await page.getByRole("button", { name: "From rules" }).click();
    await page.getByRole("link", { name: /Shopping in work time/ }).click();
    await expect(page).toHaveURL("/tpl-rule.RL-01");
    await box(page, "Subject").fill("{{display_name}} went shopping");
    await press(page, "Save");
    await toast(page, /saved/i);
  });

  const fire = randomUUID();
  const at = new Date().toISOString();
  await tell(device, "upload-batch", {
    batchId: randomUUID(),
    events: [],
    ruleFires: [{ id: fire, rule: told!.id, account: hash("someone"), at, what: "shop.example" }],
  });
  await take(device, "10:00", { at, reason: "rule", fire });
  const film = Buffer.from("not a real film, and nobody plays it here");
  const id = randomUUID();
  const place = await tell(device, "clip-link", {
    id,
    at,
    account: hash("someone"),
    seconds: 30,
    screen: 1,
    bytes: film.length,
    fire,
  });
  await send(place.clip, place.type, film);
  expect(await tell(device, "media-done", { id })).toEqual({ saved: true });
  await tell(device, "upload-batch", {
    batchId: randomUUID(),
    events: [],
    ruleAnswers: [{ id: randomUUID(), account: hash("someone"), fire, note: "Boxes for the samples" }],
  });

  await page.goto("/mon-alerts");
  await page.locator(".li").filter({ hasText: "Shopping in work time" }).click();
  const panel = page.getByRole("dialog", { name: "Shopping in work time" });
  await expect(panel).toContainText("Used shop.example for 3 min");
  await expect(panel).toContainText("Boxes for the samples");
  await expectEasyToUse(page, "An alert of a rule");
  await panel.getByRole("link", { name: "RL-01" }).click();
  await expect(page).toHaveURL("/rule-RL-01");

  const tick = () => request.get("/api/jobs", { headers: { authorization: `Bearer ${testCronSecret}` } });
  await expect
    .poll(async () => {
      await tick();
      return (await emailsTo(manager.email)).length;
    })
    .toBe(1);
  const letter = await newestEmailTo(manager.email);
  expect(letter.subject).toMatch(/^Kiran.* went shopping$/);
  const kept = await sql<{ shots: number; clips: number }>(
    `select (select count(*)::int from public.screenshots where entity_id = $1 and rule_id is not null) as shots,
       (select count(*)::int from public.recordings where entity_id = $1 and rule_id is not null and state = 'saved') as clips`,
    [customer.id],
  );
  expect(kept).toEqual([{ shots: 1, clips: 1 }]);
});

test("a rule is switched off, changed and deleted, and the device hears of each", async ({ browser }) => {
  const { admin, device } = await withDevice();
  const page = await as(browser, admin, "/rule-new");
  await box(page, "Rule name").fill("Drives");
  await page.getByRole("button", { name: /^USB device or printing/ }).click();
  await press(page, "USB storage");
  await wholeCompany(page);
  await action(page, "Take one screenshot").check();
  await press(page, "Create rule");
  await expect(row(page, "Drives").getByRole("switch")).toBeChecked();
  expect(await rulesOf(device)).toMatchObject([{ type: "usb", kinds: ["storage"], do: { screenshot: true } }]);

  const turn = page.getByRole("switch", { name: "Drives on" });
  await flip(turn);
  await toast(page, "Rule off");
  await expect(turn).not.toBeChecked();
  expect(await rulesOf(device)).toEqual([]);
  await flip(turn);
  await toast(page, /^Rule on/);

  await page.getByRole("link", { name: "Drives" }).click();
  await expect(page).toHaveURL("/rule-RL-01");
  await expect(box(page, "Rule name")).toHaveValue("Drives");
  await action(page, "Take one screenshot").uncheck();
  await action(page, "Take a screenshot every minute").check();
  await box(page, "Take a screenshot every minute, minutes").fill("4");
  await press(page, "Save rule");
  await expect(page).toHaveURL("/mon-rules");
  expect(await rulesOf(device)).toMatchObject([{ do: { screenshots: 4 } }]);

  await page.goto("/rule-RL-01");
  await press(page, "Delete");
  await expectEasyToUse(page, "Deleting a rule");
  await page
    .getByRole("dialog")
    .getByRole("button", { name: /^Delete/ })
    .click();
  await expect(page.getByText("No rules yet.")).toBeVisible();
  expect(await rulesOf(device)).toEqual([]);
  await page.goto("/rule-RL-01");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(/not found|isn't here|gone/i);
});

test("a manager reads the rules and changes nothing, and an employee has no such page", async ({ browser }) => {
  const { admin, manager, employee } = await withDevice();
  const from = await as(browser, admin, "/rule-new");
  await box(from, "Rule name").fill("Late starts");
  await from.getByRole("button", { name: /^Late start/ }).click();
  await wholeCompany(from);
  await action(from, "Push notification to their reporting manager").check();
  await press(from, "Create rule");
  await expect(row(from, "Late starts")).toBeVisible();

  const page = await as(browser, manager, "/mon-rules");
  await expect(row(page, "Late starts")).toBeVisible();
  await expect(page.getByRole("link", { name: "New rule" })).toHaveCount(0);
  await expect(page.getByRole("switch")).toHaveCount(0);
  await page.getByRole("link", { name: "Late starts" }).click();
  await expect(page.getByText("You can view this rule.")).toBeVisible();
  await expect(box(page, "Rule name")).toBeDisabled();
  await expect(page.getByRole("button", { name: "Save rule" })).toHaveCount(0);
  await page.goto("/rule-new");
  await expect(page.getByRole("button", { name: "Create rule" })).toHaveCount(0);

  const theirs = await as(browser, employee, "/mon-rules");
  await expect(theirs).not.toHaveURL(/mon-rules/);
});

test("an address typed for an email stays while other actions are ticked at once", async ({ browser }) => {
  const { admin, manager } = await withDevice();
  const page = await as(browser, admin, "/rule-new");
  await page.getByRole("button", { name: /^Website or app used/ }).click();
  await action(page, "Email to people or addresses").check();
  const who = page.locator(".empick");
  const type = who.getByRole("combobox");
  await type.fill("x@outside.example,");
  await action(page, "Warn the employee").check();
  await action(page, "Lock the device").check();
  await expect(who).toContainText("x@outside.example");
  for (const name of ["Warn the employee", "Lock the device"]) await expect(action(page, name)).toBeChecked();

  // One of someone here becomes that person.
  await type.fill(`${manager.email},`);
  await expect(who.getByTitle(manager.email)).toContainText("Mira");
  await expect(who.getByText("outside address")).toHaveCount(1);
});

test("a rule blocks a site from the first moment, and its manager hears of it when that wasn't possible", async ({
  browser,
  request,
}) => {
  const { admin, manager, device } = await withDevice();
  const page = await as(browser, admin, "/rule-new");
  await box(page, "Rule name").fill("No films");
  await page.getByRole("button", { name: /^Website or app used/ }).click();
  await box(page, "Site, app or category").fill("ex");
  await box(page, "For at least (minutes)").fill("0");
  await wholeCompany(page);
  await action(page, "Block the site or app").check();
  await expect(page.getByText("If it can't be blocked, their reporting manager is told at once.")).toBeVisible();
  await press(page, "Create rule");
  await expect(page.getByText("Type at least 3 letters of an app that is blocked (block 2).")).toBeVisible();
  await press(page, "OK");
  await box(page, "Site, app or category").fill("movies.example");
  await press(page, "Create rule");
  await expect(page).toHaveURL("/mon-rules");

  const [told] = await rulesOf(device);
  expect(told).toMatchObject({ minutes: 0, sites: ["movies.example"], do: { block: true } });
  const tried = (what: string, block: string) =>
    tell(device, "upload-batch", {
      batchId: randomUUID(),
      events: [],
      ruleFires: [
        { id: randomUUID(), rule: told!.id, account: hash("someone"), at: new Date().toISOString(), what, block },
      ],
    });
  await tried("movies.example", "done");
  await tried("movies.example", "failed");
  await tried("Tor Browser", "unseen");

  const theirs = await as(browser, manager, "/mon-alerts");
  for (const words of [
    "tried to open movies.example, which is blocked",
    "opened movies.example, which couldn't be blocked there",
    "used Tor Browser, where blocked sites can't be seen",
  ])
    await expect(theirs.locator(".li").filter({ hasText: new RegExp(words, "i") })).toHaveCount(1);
  // The one that worked needs nobody. The manager gets the two others at once.
  await expect
    .poll(async () => {
      await request.get("/api/jobs", { headers: { authorization: `Bearer ${testCronSecret}` } });
      return (await emailsTo(manager.email)).length;
    })
    .toBe(2);
  expect(await sql("select id from app.outbox where user_id = $1 and channel = 'email'", [manager.id])).toEqual([]);
});
