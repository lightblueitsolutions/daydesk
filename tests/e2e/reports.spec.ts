import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import readExcelFile from "read-excel-file/node";
import { expectEasyToUse } from "./easy-to-use";
import { at, hash, newPc, tell } from "./made-up-pc";
import { as, office, press, toast } from "./office";
import { box, newCustomer, openAsDemoPerson, sql } from "./people";
import { testCronSecret } from "./stand-ins";

const main = (page: Page) => page.locator("main").filter({ visible: true });
const lines = (page: Page) => main(page).locator("tbody tr");
const week = "from=2026-12-15&to=2026-12-21";

/** Chooses the kind of file, and answers with what the browser saved. */
async function fetched(page: Page, button: string, format?: "xlsx" | "pdf") {
  await press(page, button);
  if (format) await box(page, "Format").selectOption(format);
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("dialog").getByRole("button", { name: "Download", exact: true }).click(),
  ]);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  return { name: download.suggestedFilename(), file: await readFile(await download.path()) };
}
async function wordsOfPdf(file: Buffer) {
  const pdf = await getDocument({ data: new Uint8Array(file), verbosity: 0 }).promise;
  const pages = await Promise.all(
    Array.from({ length: pdf.numPages }, async (_, n) => (await (await pdf.getPage(n + 1)).getTextContent()).items),
  );
  return pages.flat().flatMap((item) => ("str" in item && item.str.trim() ? [item.str.trim()] : []));
}
/** The words in each row of the table that is on the page, without the initials. */
const shown = (page: Page) =>
  lines(page).evaluateAll((rows) =>
    rows.map((row) =>
      [...row.children].map((cell) => {
        const said = (cell as HTMLElement).innerText.split("\n").map((part) => part.trim());
        return said.filter((part) => part && !/^[A-Z]{1,2}$/.test(part));
      }),
    ),
  );
/** 38h 10m as Excel has it, a part of a day. */
const inMinutes = (value: unknown) =>
  Math.round(value instanceof Date ? (value.getTime() - Date.UTC(1899, 11, 31)) / 60_000 : Number(value) * 1440);
const words = (minutes: number) =>
  minutes < 60 ? `${minutes}m` : `${Math.floor(minutes / 60)}h ${String(minutes % 60).padStart(2, "0")}m`;

test("a report is filtered by person, team, place, project, task and day, and says so when nothing fits", async ({
  page,
}) => {
  await openAsDemoPerson(page, "arjun.m", "/rep-list");
  await expect(main(page).locator("a.card")).toHaveCount(18);
  await main(page)
    .getByRole("link", { name: /^Attendance/ })
    .click();
  await expect(page).toHaveURL(/report-attendance/);

  await page.goto(`/report-attendance?${week}`);
  await expect(lines(page).first()).toBeVisible();
  const everyone = await lines(page).count();
  expect(everyone).toBeGreaterThan(20);
  await expect(main(page).locator(".page-head")).toContainText("15–21 Dec 2026");

  await box(page, "Location").selectOption({ label: "Mumbai Branch" });
  await press(page, "Apply filters");
  await expect(page).toHaveURL(/location=/);
  await expect.poll(() => lines(page).count()).toBeLessThan(everyone);
  await expect(lines(page).filter({ hasNotText: "Mumbai Branch" })).toHaveCount(0);
  await expect(lines(page).first()).toBeVisible();
  const branch = await lines(page).count();

  // Only the areas of that place are left.
  const areas = await box(page, "Area").locator("option").allInnerTexts();
  expect(areas.slice(1).every((area) => area.startsWith("Mumbai Branch › "))).toBe(true);
  await box(page, "Area").selectOption({ label: "Mumbai Branch › Sales" });
  await press(page, "Apply filters");
  await expect(page).toHaveURL(/area=/);
  await expect.poll(() => lines(page).count()).toBeLessThan(branch);

  await page.goto(`/report-attendance?${week}`);
  await box(page, "Team").selectOption({ label: "Accounts" });
  await press(page, "Apply filters");
  await expect(page).toHaveURL(/team=/);
  await expect(lines(page).filter({ hasText: "Thomas Mathew" })).toHaveCount(1);
  await expect(lines(page).filter({ hasText: "Rahul Varma" })).toHaveCount(0);

  // One person: day by day.
  await page.goto(`/report-attendance?${week}`);
  await box(page, "Person").selectOption({ label: "Rahul Varma" });
  await box(page, "From").fill("2026-12-18");
  await press(page, "Apply filters");
  await expect(main(page).locator("thead")).toContainText("First activity");
  await expect(lines(page).first()).toContainText("Dec 2026");
  expect(await lines(page).count()).toBeLessThanOrEqual(4);

  await box(page, "From").fill("2026-12-22");
  await press(page, "Apply filters");
  await expect(main(page)).toContainText("Choose the first day or a later one.");
  await box(page, "From").fill("2025-01-01");
  await press(page, "Apply filters");
  await expect(main(page)).toContainText("Choose a year at most.");

  await page.goto("/report-tasktime?from=2026-01-01&to=2026-12-21");
  await box(page, "Project").selectOption({ index: 1 });
  await expect.poll(() => box(page, "Task").locator("option").count()).toBeGreaterThan(1);
  await box(page, "Task").selectOption({ index: 1 });
  const chosen = (await box(page, "Task").locator("option:checked").innerText()).split(" ")[0]!;
  await press(page, "Apply filters");
  await expect(page).toHaveURL(new RegExp(`task=${chosen}`));
  await expect(main(page)).toContainText(/No rows for these filters\.|1 row/);
  for (const line of await lines(page).all()) await expect(line).toContainText(chosen);

  await page.goto("/report-attendance?from=2024-01-01&to=2024-01-02&location=11111111-1111-4111-8111-111111111111");
  await expect(main(page)).toContainText("No rows for these filters.");
  await page.goto("/report-nothing");
  await expect(main(page)).toContainText("doesn't exist");
});

test("the Excel and the PDF of a report say what the screen says", async ({ page }) => {
  await openAsDemoPerson(page, "arjun.m", `/report-attendance?${week}`);
  await expect(lines(page).first()).toBeVisible();
  const screen = await shown(page);
  expect(screen.length).toBeGreaterThan(20);

  const excel = await fetched(page, "Excel");
  expect(excel.name).toBe("attendance-2026-12-15-to-2026-12-21.xlsx");
  const [head, ...rows] = (await readExcelFile(excel.file))[0]!.data;
  expect(head).toEqual(["Person", "Designation", "Location", "Days worked", "Worked", "Productive"]);
  expect(
    rows.map(([person, title, place, days, worked, productive]) => [
      title ? [person, title] : [person],
      [place],
      [`${days} ${days === 1 ? "day" : "days"}`],
      [typeof worked === "string" ? worked : words(inMinutes(worked))],
      [typeof productive === "string" ? productive : `${Math.round(Number(productive) * 100)}%`],
    ]),
  ).toEqual(screen);

  const pdf = await fetched(page, "PDF");
  expect(pdf.name).toBe("attendance-2026-12-15-to-2026-12-21.pdf");
  const said = (await wordsOfPdf(pdf.file)).join(" ").replace(/\s+/g, " ");
  expect(said).toContain("Attendance");
  expect(said).toContain("15–21 Dec 2026");
  for (const row of screen) expect(said).toContain(row.flat().join(" "));

  // A file that can't be made says so in the pop-up, and the page stays.
  await page.route("**/report/attendance/download*", (route) => route.fulfill({ status: 500 }));
  await press(page, "Excel");
  await page.getByRole("dialog").getByRole("button", { name: "Download", exact: true }).click();
  await expect(page.getByRole("dialog")).toContainText("Couldn't make the file. Try again.");
  await page.unroute("**/report/attendance/download*");
  await press(page, "Cancel");

  // Both are in the audit trail.
  const kept = await sql(
    `select before_after from public.audit_log where action = 'Report downloaded' and detail like 'attendance%' order by created_at desc limit 2`,
  );
  expect(kept).toHaveLength(2);
});

test("a report of more than 100,000 rows is made in the background and emailed", async ({ browser, request }) => {
  test.setTimeout(120_000);
  const customer = await newCustomer("Large Traders");
  const owner = await customer.add("super_admin", { firstName: "Omana" });
  const asha = await customer.add("employee", { firstName: "Asha" });
  const pc = await newPc(customer, asha);
  await sql(
    `insert into public.print_jobs (entity_id, pc_id, sent_id, person_id, location_id, area_id, printed_at, document, printer, pages,
       copies, is_colour, has_images)
     select p.entity_id, p.id, gen_random_uuid(), $2, p.location_id, p.area_id, $3::timestamptz + n * interval '0.1 second',
       'Packing list ' || n, 'Office', 1, 1, false, false from public.pcs p, generate_series(1, 100001) n where p.id = $1`,
    [pc.id, asha.id, at("10:00")],
  );
  const page = await as(browser, owner, "/report-prints");
  await expect(main(page)).toContainText("This report is large. We'll email it to you.");
  await expect(main(page)).toContainText("1,00,001 rows");
  await press(page, "Excel");
  await expectEasyToUse(page, "A large report");
  await press(page, "Email it to me");
  await toast(page, /We'll email/);

  const tick = () => request.get("/api/jobs", { headers: { authorization: `Bearer ${testCronSecret}` } });
  await expect
    .poll(
      async () => {
        expect((await tick()).status()).toBe(200);
        return (await sql("select state from public.export_jobs where entity_id = $1", [customer.id]))[0]?.state;
      },
      { timeout: 60_000 },
    )
    .toBe("ready");

  await page.reload();
  await page.getByRole("button", { name: /^Notifications/ }).click();
  const notice = page.getByRole("link", { name: "Your report is ready" });
  const [download] = await Promise.all([page.waitForEvent("download"), notice.click()]);
  expect(download.suggestedFilename()).toMatch(/^prints-.*\.xlsx$/);
  const file = await readFile(await download.path());
  expect(file.subarray(0, 2).toString()).toBe("PK");
  expect(file.length).toBeGreaterThan(1_000_000);

  // The link is for the person who asked, and for 24 hours.
  const [job] = await sql<{ id: string }>("select id from public.export_jobs where entity_id = $1", [customer.id]);
  const other = await as(browser, await customer.add("super_admin", { firstName: "Vimal" }), `/rep-file-${job!.id}`);
  await expect(main(other)).toContainText("That file isn't there any more.");
  await sql("update public.export_jobs set ends_at = now() - interval '1 minute' where id = $1", [job!.id]);
  await page.goto(`/rep-file-${job!.id}`);
  await expect(main(page)).toContainText("That file isn't there any more.");
});

test("a target is set for a team, and only then its column shows in a report", async ({ browser }) => {
  const { customer, admin, manager, employee } = await office();
  await sql("update public.users set title = 'Export Executive' where id = $1", [employee.id]);
  const pc = await newPc(customer, employee);
  await tell(pc, "upload-batch", {
    ...{ batchId: crypto.randomUUID(), events: [], apps: [] },
    minutes: Array.from({ length: 45 }, (_, n) => ({
      at: new Date(Date.parse(at("10:00")) + n * 60_000).toISOString(),
      ...{ account: hash("someone"), state: "active", keys: 40, clicks: 0, mouse: false },
    })),
  });
  await sql("select app.job_summaries()");
  const page = await as(browser, admin, "/report-productivity");
  await expect(lines(page).filter({ hasText: "Kiran Test" })).toHaveCount(1);
  await expect(main(page).locator("thead")).not.toContainText("Target");

  await page.goto("/mon-targets");
  await expect(main(page)).toContainText("No targets set. Columns stay hidden until you add one.");
  await page.getByRole("button", { name: "Add a target" }).first().click();
  await box(page, "For").selectOption({ label: "A role (task targets only)" });
  await expect(box(page, "Worked hours a week")).toHaveCount(0);
  await box(page, "For").selectOption({ label: "A team" });
  await box(page, "Who").selectOption({ label: "Export desk" });
  await box(page, "Worked hours a week").fill("45");
  await box(page, "Productive hours a week").fill("60");
  await box(page, "Task-completion target (optional)").fill("many");
  await press(page, "Save");
  await expect(page.getByText("no more than the worked hours")).toBeVisible();
  await box(page, "Productive hours a week").fill("32");
  await press(page, "Save");
  await expect(page.getByText(/^Write it like/)).toBeVisible();
  await box(page, "Task-completion target (optional)").fill("20 tasks a month");
  await press(page, "Save");
  await toast(page, "Target saved · shown on reports from today");
  await expect(main(page)).toContainText("(target 45h worked, 32h productive)");
  await expect(lines(page).filter({ hasText: "Kiran Test" })).toHaveCount(1);
  await expect(lines(page).filter({ hasText: "20 tasks a month" })).toContainText("Export desk");
  await expectEasyToUse(page, "Targets");

  // The boxes start with what the team has.
  await page.getByRole("button", { name: "Add a target" }).first().click();
  await box(page, "For").selectOption({ label: "A team" });
  await expect(box(page, "Worked hours a week")).toHaveValue("45");
  await press(page, "Cancel");

  await page.goto("/report-productivity");
  await expect(main(page).locator("thead")).toContainText("Target");
  await expect(lines(page).filter({ hasText: "Kiran Test" })).toContainText("32h 00m");

  // An employee has no reports, and no menu line for them.
  const theirs = await as(browser, employee, "/work-my");
  await expect(theirs.locator(".tree")).not.toContainText("Standard reports");
  await theirs.goto("/report-productivity");
  await expect(main(theirs)).toContainText("doesn't exist");
  expect((await theirs.request.get("/report/productivity/download?format=xlsx")).status()).toBe(404);
  const leads = await as(browser, manager, "/rep-scorecard");
  await expect(lines(leads).filter({ hasText: "Kiran Test" })).toHaveCount(1);
});

test("the summary, People, one person's day and the scorecard can be downloaded", async ({ page }) => {
  await openAsDemoPerson(page, "arjun.m", "/mon-people?day=2026-12-21");
  await expect(lines(page).first()).toBeVisible();
  const people = await fetched(page, "Download", "pdf");
  expect(people.name).toBe("people-activity-2026-12-21.pdf");
  expect((await wordsOfPdf(people.file)).join(" ")).toContain("Rahul Varma");

  await main(page).getByRole("link", { name: "Rahul Varma" }).first().click();
  await expect(page).toHaveURL(/person-/);
  const person = await fetched(page, "Download");
  expect(person.name).toMatch(/^activity-\d{8}-2026-12-21\.xlsx$/);
  expect(person.file.subarray(0, 2).toString()).toBe("PK");

  await page.goto("/rep-scorecard");
  await expect(lines(page).first()).toBeVisible();
  const card = await fetched(page, "PDF");
  expect((await wordsOfPdf(card.file)).join(" ")).toContain("Weekly scorecard");

  await page.goto("/mon-home");
  await expect(main(page).getByRole("link", { name: "Working now" })).toBeVisible();
});
