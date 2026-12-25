import { randomUUID } from "node:crypto";
import { expect, test, type Browser, type Page } from "./test";
import { expectEasyToUse } from "./easy-to-use";
import { at, hash, newDevice, tell } from "./made-up-device";
import { as, office, press, toast } from "./office";
import { openAsDemoPerson, sql } from "./people";
import { menuGroup, menuLink } from "./menu";

const panel = (page: Page, name: string) =>
  page.locator("section", { has: page.getByRole("heading", { name, exact: true }) });
const score = (page: Page, name: string) => page.getByRole("row", { name: new RegExp(name) }).getByRole("cell");

/** The office. A program at Kiran's device moved the mouse every 30 seconds for 45 minutes yesterday, and says so. */
async function withJiggler() {
  const all = await office();
  await sql("update public.users set is_monitored = true where id = $1", [all.employee.id]);
  const device = await newDevice(all.customer, all.employee);
  const send = (from: string, to: string) =>
    tell(device, "upload-batch", {
      batchId: randomUUID(),
      events: [],
      steadyInput: [
        {
          id: randomUUID(),
          account: hash("someone"),
          from: at(from),
          to: at(to),
          gap: 30,
          input: "clicks",
          app: "Notepad",
          tool: "Dwell Clicker 2",
        },
      ],
    });
  await send("10:00", "10:45");
  return { ...all, send };
}
const open = async (browser: Browser, person: Parameters<typeof as>[1]) => as(browser, person, "/mon-insights");

test("input that is too regular is a flag, until an Admin allows its app, and again when that is taken back", async ({
  browser,
}) => {
  const { admin, manager, send } = await withJiggler();
  const theirs = await open(browser, manager);
  await expect(panel(theirs, "Suspicious input")).toContainText(
    "Clicks every 30.0 s for 45m, with Notepad in front. Possible jiggler: Dwell Clicker 2.",
  );
  await expect(score(theirs, "Kiran Test")).toContainText(["Kiran Test", "35", "", "Fine Suspicious input"]);
  await expect(theirs.getByRole("button", { name: "Mark app as allowed" })).toHaveCount(0);

  const page = await open(browser, admin);
  await expectEasyToUse(page, "Anomalies and risk");
  await press(page, "Mark app as allowed");
  await toast(page, "Allowed: Dwell Clicker 2 won't be flagged");
  await expect(page.getByText("Clicks every")).toHaveCount(0);
  await expect(score(page, "Kiran Test")).toContainText(["Kiran Test", "0", "", "Fine"]);
  await send("12:00", "12:40");
  await page.reload();
  await expect(panel(page, "Suspicious input")).toContainText("No flags.");

  await press(page, "Flag Dwell Clicker 2 again");
  await toast(page, "Dwell Clicker 2 will be flagged again");
  await expect(page.getByText("Clicks every")).toHaveCount(2);
  await panel(page, "Suspicious input").getByRole("link", { name: "Open timeline" }).first().click();
  await expect(page).toHaveURL(/\/person-\d+\?day=/);
});

test("someone else at a device is a flag here and an urgent alert, and an Employee finds no such page", async ({
  browser,
}) => {
  const { customer, admin, employee } = await office();
  await sql("update public.users set is_monitored = true where id = $1", [employee.id]);
  const device = await newDevice(customer, employee);
  await sql(
    `insert into public.daily_summaries (entity_id, person_id, day, state, first_at, last_at, worked_min, neutral_min, keys, typing_keys,
       typing_min, time_zone)
     select $1, $2, d::date, 'complete', d + interval '9 hours', d + interval '18 hours', 400, 400, 20000, 17000, 100, 'Asia/Kolkata'
     from generate_series(current_date - 40, current_date - 3, interval '1 day') d`,
    [customer.id, employee.id],
  );
  await tell(device, "upload-batch", {
    batchId: randomUUID(),
    events: [],
    minutes: Array.from({ length: 40 }, (_, n) => ({
      at: new Date(Date.parse(at("11:00")) + n * 60_000).toISOString(),
      account: hash("someone"),
      state: "active",
      keys: 355,
      clicks: 0,
      mouse: false,
    })),
  });
  await sql("select app.job_summaries()");

  const page = await open(browser, admin);
  await expect(panel(page, "Possible other user")).toContainText("Typing 71 WPM vs usual 34 WPM (last 30 days)");
  await page.goto("/mon-alerts");
  await expect(page.locator(".li").filter({ hasText: "Possible other user" })).toContainText("Typing 71 WPM");

  const own = await open(browser, employee);
  await expect(own.getByRole("heading", { name: "Page not found" })).toBeVisible();
  await expect(own.locator(".side")).not.toContainText(/People|Anomalies/);
});

test("Demo Exports has its flags, from the menu", async ({ page }) => {
  // They count for 7 days, and the demo's own days are over.
  await sql(
    `update public.anomaly_flags set day = current_date - 1 from public.entities e
     where e.id = entity_id and e.org_id = '4820193756' and day > date '2026-12-01'`,
  );
  await sql("select app.count_risk(array(select distinct person_id from public.anomaly_flags))");
  await openAsDemoPerson(page, "arjun.m", "/mon-home");
  await menuGroup(page, "People").click();
  await menuLink(page, "Anomalies and risk").click();
  await expect(panel(page, "Other flags")).toContainText("Unusual app: movies.example (first time)");
  await expect(score(page, "Biju George")).toContainText(["Biju George", "65", "", "Review Suspicious input"]);
  await expect(score(page, "Nikhil Das")).toContainText(["Nikhil Das", "45", "", "Watch Possible other user"]);
});
