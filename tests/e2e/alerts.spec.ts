import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "./test";
import { menuArea } from "./menu";
import { expectEasyToUse } from "./easy-to-use";
import { at, hash, newDevice, tell } from "./made-up-device";
import { as, office, press, toast, type Added } from "./office";
import { box, flip, sql } from "./people";

/** The office, with Kiran at a device of their own in Interactive mode. Mira is their reporting manager. */
async function withDevice() {
  const all = await office();
  await sql("update public.users set is_monitored = true, mode_override = 'interactive' where id = $1", [
    all.employee.id,
  ]);
  await sql("update public.users set reporting_manager_id = $2 where id = $1", [all.employee.id, all.manager.id]);
  return { ...all, device: await newDevice(all.customer, all.employee) };
}
const checkIn = (device: { key: string }) =>
  tell(device, "check-in", {
    settingsVersion: 0,
    programVersion: "0.3.0",
    pcClock: new Date().toISOString(),
    account: { name: "TEST-01\\kiran", fingerprint: hash("someone") },
  }) as Promise<{ commands?: { name: string; id: string; title: string; text: string }[] }>;
const wrongPasswords = (device: { key: string }, times: string[]) =>
  tell(device, "upload-batch", {
    batchId: randomUUID(),
    events: [],
    signIns: times.map((time) => ({ id: randomUUID(), at: at(time), account: hash("someone"), name: "kiran" })),
  });
const line = (page: Page, words: string | RegExp) => page.locator(".li").filter({ hasText: words });
const row = (page: Page, words: string) => page.getByRole("row").filter({ hasText: words });
const tab = (page: Page, name: RegExp) => page.getByRole("tab", { name });
const menu = (page: Page, name: RegExp) => page.getByRole("navigation").getByRole("link", { name }).first();

test("three wrong passwords on a device become an alert, which someone reads, notes and resolves", async ({
  browser,
}) => {
  const { admin, device } = await withDevice();
  await checkIn(device);
  await wrongPasswords(device, ["10:00", "10:02", "10:04"]);

  const page = await as(browser, admin, "/mon-home");
  await expect(menu(page, /^Alerts/)).toHaveText(/1/);
  await menu(page, /^Alerts/).click();
  await expect(page).toHaveURL(/mon-alerts$/);
  await expect(line(page, "Failed device sign-ins")).toHaveCount(1);
  await expectEasyToUse(page, "Alerts");

  await line(page, "Failed device sign-ins").click();
  const panel = page.getByRole("dialog", { name: "Failed device sign-ins" });
  await expect(panel).toContainText("3 failed sign-ins on");
  await expectEasyToUse(page, "One alert");
  await press(page, "Add a note");
  await box(page, "Note").fill("Kiran forgot the new password");
  await press(page, "Save");
  await expect(panel).toContainText("Kiran forgot the new password");
  await press(page, "Mark resolved");
  await expect(line(page, "Failed device sign-ins")).toHaveCount(0);
  await expect(menu(page, /^Alerts/)).not.toHaveText(/1/);
  await tab(page, /^Resolved/).click();
  await line(page, "Failed device sign-ins").click();
  await expect(page.getByRole("dialog")).toContainText("Kiran forgot the new password");
});

test("a link to an alert that is gone says so", async ({ browser }) => {
  const { admin } = await withDevice();
  const page = await as(browser, admin, `/mon-alerts?alert=${randomUUID()}`);
  await expect(page.getByRole("status").filter({ hasText: "This alert is gone." })).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("alerts are silenced for today, and Undo brings them back", async ({ browser }) => {
  const { admin, customer } = await withDevice();
  const page = await as(browser, admin, "/mon-alerts");
  await page.getByRole("button", { name: /^Silence/ }).click();
  await toast(page, /silenced/i);
  const silenced = () =>
    sql("select id from public.alert_silences where entity_id = $1 and undone_at is null", [customer.id]);
  expect(await silenced()).toHaveLength(1);
  await page.getByRole("button", { name: "Undo" }).first().click();
  await expect.poll(silenced).toEqual([]);
});

test("an Interactive person sees their alert on the device and disputes it, and their manager accepts", async ({
  browser,
}) => {
  const { manager, employee, device } = await withDevice();
  await checkIn(device);
  await wrongPasswords(device, ["10:00", "10:02", "10:04"]);

  const [shown] = (await checkIn(device)).commands!;
  expect(shown).toMatchObject({ name: "alert", title: "Failed device sign-ins", text: /3 failed sign-ins on DEV-/ });
  const from = await as(browser, employee, "/me-alerts");
  await expect(line(from, "Failed device sign-ins")).toHaveCount(1);
  // What waits for the person shows on Me, whichever area is open.
  await expect(menuArea(from, "Me").locator(".m-count")).toHaveText("1");
  await expectEasyToUse(from, "My alerts");

  await tell(device, "upload-batch", {
    batchId: randomUUID(),
    events: [],
    disputes: [{ id: randomUUID(), account: hash("someone"), alert: shown!.id, comment: "The keyboard was broken" }],
    idleAnswers: [
      {
        id: randomUUID(),
        account: hash("someone"),
        from: at("10:52"),
        to: at("11:06"),
        answer: "meeting",
        note: "Weekly stock review",
      },
    ],
  });
  await from.reload();
  await expect(from.getByText("The keyboard was broken")).toBeVisible();

  const page = await as(browser, manager, "/mon-alerts?tab=disputes");
  await expect(row(page, "The keyboard was broken")).toBeVisible();
  await expectEasyToUse(page, "Disputes");
  await row(page, "The keyboard was broken").getByRole("button", { name: "Accept" }).click();
  await expect(page.getByText("Accepted", { exact: true })).toBeVisible();
  await from.reload();
  await expect(from.getByText("Accepted", { exact: true })).toBeVisible();

  await test.step("their manager reads what they said about the idle time", async () => {
    await page.goto(`/person-${await numberOf(employee)}?day=${at("12:00").slice(0, 10)}`);
    const said = page.locator(".card").filter({ hasText: "What they said about idle time" });
    await expect(said.getByRole("row").nth(1)).toHaveText(/10:52–11:06.*14m.*Meeting.*Weekly stock review/);
    await expectEasyToUse(page, "A day with an answer");
  });
});
const numberOf = async (person: Added) =>
  (await sql<{ n: string }>("select user_number as n from public.users where id = $1", [person.id]))[0]!.n;

test("a person disputes on the site, and hears nothing on the device in Background mode", async ({ browser }) => {
  const { employee, device } = await withDevice();
  await checkIn(device);
  await wrongPasswords(device, ["10:00", "10:02", "10:04"]);
  const page = await as(browser, employee, "/me-alerts");
  await page
    .getByRole("button", { name: /dispute/i })
    .first()
    .click();
  await box(page.getByRole("dialog"), "Why is this alert wrong?").fill("I was at the bank");
  await page.getByRole("dialog").getByRole("button", { name: /send/i }).click();
  await expect(page.getByText("I was at the bank")).toBeVisible();
  await expect(page.getByText("Waiting", { exact: true })).toBeVisible();

  await sql("update public.users set mode_override = 'background' where id = $1", [employee.id]);
  await wrongPasswords(device, ["15:00", "15:02", "15:04"]);
  expect((await checkIn(device)).commands ?? []).toEqual([]);
  await page.goto("/me-alerts");
  await expect(page.getByText("I was at the bank")).toHaveCount(0);
});

test("an Admin changes an alert rule, and a Manager only reads them", async ({ browser }) => {
  const { admin, manager, employee, customer } = await withDevice();
  const page = await as(browser, admin, "/set-home");
  await page
    .getByRole("link", { name: /Alert Rules/ })
    .first()
    .click();
  await expect(page).toHaveURL(/mon-alertrules$/);
  const rule = page.getByRole("row", { name: /Long idle/ });
  await expect(rule).toContainText("Idle more than 30 min");
  await expectEasyToUse(page, "Alert Rules");
  await rule.getByRole("button", { name: /Edit/ }).click();
  await box(page.getByRole("dialog"), "Idle for more than, in minutes").fill("45");
  await page.getByRole("dialog").getByRole("button", { name: "Save" }).click();
  await expect(rule).toContainText("Idle more than 45 min");
  await flip(rule.getByRole("switch"));
  await expect
    .poll(() =>
      sql("select is_on, limit_value from public.alert_rules where entity_id = $1 and type = 'long_idle'", [
        customer.id,
      ]),
    )
    .toEqual([{ is_on: false, limit_value: 45 }]);

  const reads = await as(browser, manager, "/mon-alertrules");
  await expect(reads.getByRole("row", { name: /Long idle/ })).toBeVisible();
  await expect(reads.getByRole("button", { name: /Edit/ })).toHaveCount(0);
  const theirs = await as(browser, employee, "/mon-alerts");
  await expect(theirs.getByText(/don.t have access|not found/i).first()).toBeVisible();
  await theirs.goto("/mon-alertrules");
  await expect(theirs).toHaveURL(/work-my/);
});
