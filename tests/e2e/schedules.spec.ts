import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "./test";
import { expectEasyToUse } from "./easy-to-use";
import { newDevice } from "./made-up-device";
import { as, press, toast } from "./office";
import { box, newCustomer, openAsDemoPerson, sql, emailsTo } from "./people";
import { testCronSecret } from "./stand-ins";

const main = (page: Page) => page.locator("main").filter({ visible: true });
const lines = (page: Page) => main(page).locator("tbody tr");
const popup = (page: Page) => page.getByRole("dialog");

test("the email box finds people while someone types, and takes any whole address", async ({ page }) => {
  await openAsDemoPerson(page, "arjun.m", "/report-attendance?from=2026-12-15&to=2026-12-21");
  await press(page, "Schedule");
  await expect(box(page, "Report")).toHaveValue("attendance");
  const chips = popup(page).locator(".sc-chip");
  const options = popup(page).locator(".emopt");
  await expect(chips).toHaveText(["Arjun Menon"]);
  const to = page.getByRole("combobox", { name: "Send to" });

  await to.pressSequentially("varma ra");
  await expect(options).toHaveCount(1);
  await expect(options).toContainText("Rahul Varma");
  await expect(options.locator("b mark")).toHaveText(["Ra", "Varma"]);
  await expectEasyToUse(page, "The email box");
  await to.press("Enter");
  await expect(chips).toHaveText(["Arjun Menon", "Rahul Varma"]);
  await expect(page.getByText("This report will leave your company.")).toBeHidden();

  await to.fill("a");
  await expect(options).toHaveCount(8);
  await expect(popup(page).getByText(/^\d+ more\. Keep typing to narrow it\.$/)).toBeVisible();
  const second = await options.nth(1).locator("b").innerText();
  await to.press("ArrowDown");
  await expect(options.nth(1)).toHaveAttribute("aria-selected", "true");
  await to.press("Enter");
  await expect(chips.nth(2)).toHaveText(second);
  await to.press("Backspace");
  await expect(chips).toHaveCount(2);

  // Enter before the answer for these letters has come takes nobody from the list of the letters before.
  await to.fill("t");
  await expect(options).toHaveCount(8);
  await to.fill("thomas m");
  await to.press("Enter");
  await expect(chips).toHaveText(["Arjun Menon", "Rahul Varma", "Thomas Mathew"]);
  await to.press("Backspace");
  await expect(chips).toHaveCount(2);

  await to.fill("zzz");
  await expect(popup(page).getByText("No user matches. Type the full email address to use it.")).toBeVisible();
  // Escape closes the list, and the pop-up stays.
  await to.press("Escape");
  await expect(popup(page).locator(".emlist")).toBeHidden();
  await popup(page).getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("'zzz' is not a person or a full email address.")).toBeVisible();

  // An address that is left in the box goes with the form, so the warning is there already.
  await to.fill("auditor@outside.example");
  await expect(page.getByText("This report will leave your company.")).toBeVisible();
  await expect(options).toHaveText(/Use auditor@outside\.example\s*Not one of your users/);
  await options.click();
  await expect(chips.nth(2)).toContainText("outside address");
  await expect(page.getByText("This report will leave your company.")).toBeVisible();
  await to.fill("Auditor@outside.example");
  await expect(popup(page).getByText("Already added.")).toBeVisible();
  await to.fill("");
  await to.fill("one@outside.example; two@outside.example, half");
  await expect(chips).toHaveCount(5);
  await expect(page.getByText("Type a full email address, for example name@company.com.")).toBeVisible();
  await page.getByRole("button", { name: "Remove two@outside.example" }).click();
  await expect(chips).toHaveCount(4);

  // A colleague's address with a comma is the colleague, not someone outside.
  for (const other of ["one", "Auditor", "auditor"]) {
    const cross = page.getByRole("button", { name: `Remove ${other}@outside.example`, exact: true });
    if (await cross.count()) await cross.click();
  }
  const [sneha] = await sql<{ email: string }>(
    "select l.email from public.user_logins l join public.users u on u.id = l.user_id join public.entities e on e.id = u.entity_id where e.is_demo and u.first_name = 'Sneha'",
  );
  await to.fill(`${sneha!.email},`);
  await expect(chips.nth(2)).toHaveText(/^Sneha/);
  await expect(page.getByText("This report will leave your company.")).toBeHidden();
  await expect(
    popup(page).getByText("It covers everyone you can see. The filters on the page aren't used."),
  ).toBeVisible();
});

test("a scheduled report goes out by itself, inside the company and outside it", async ({ browser, request }) => {
  test.setTimeout(120_000);
  const customer = await newCustomer("Schedule Traders");
  const outside = `auditor-${customer.id.slice(0, 8)}@outside.test`;
  const owner = await customer.add("super_admin", { firstName: "Omana" });
  const lead = await customer.add("manager", { firstName: "Leela" });
  await newDevice(customer, await customer.add("employee", { firstName: "Asha" }));
  const page = await as(browser, owner, "/rep-schedules");
  await expect(main(page)).toContainText("No scheduled reports.");
  await main(page).getByRole("button", { name: "Schedule a report" }).first().click();
  await page.getByRole("button", { name: "Remove Omana Test" }).click();
  await popup(page).getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Add at least one person or email address.")).toBeVisible();
  const to = page.getByRole("combobox", { name: "Send to" });
  await to.fill("leela");
  await popup(page)
    .getByRole("option", { name: /Leela Test/ })
    .click();
  // A whole address that is left in the box counts.
  await to.fill(outside);
  await box(page, "Report").selectOption({ label: "Worked and idle time" });
  await box(page, "Format").selectOption({ label: "PDF" });
  await popup(page).getByRole("button", { name: "Save" }).click();
  await toast(page, "Scheduled");
  await expect(lines(page)).toHaveText(
    new RegExp(`Worked and idle time\\s*Daily 08:00\\s*Leela Test, ${outside.replaceAll(".", "\\.")}\\s*PDF`),
  );
  await expect(page.getByRole("link", { name: /Scheduled emails/ })).toContainText("1");
  await expectEasyToUse(page, "Scheduled emails");

  await sql("update public.report_schedules set next_at = now() where entity_id = $1", [customer.id]);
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

  const theirs = await as(browser, lead, "/me-profile");
  await theirs.getByRole("button", { name: /^Notifications/ }).click();
  const notice = theirs.getByRole("link", { name: "Your report is ready" });
  await expect(theirs.getByText("open it within 7 days")).toBeVisible();
  const [download] = await Promise.all([theirs.waitForEvent("download"), notice.click()]);
  expect(download.suggestedFilename()).toMatch(/^worked-\d{4}-\d\d-\d\d\.pdf$/);
  expect((await readFile(await download.path())).subarray(0, 5).toString()).toBe("%PDF-");

  // The minute's run of any test may send it.
  await expect
    .poll(async () => {
      await tick();
      return (await emailsTo(outside)).length;
    })
    .toBe(1);
  const link = new URL((await emailsTo(outside))[0]!.text.match(/https?:\/\/\S*\/shared\S+/)![0]);
  const visitor = await (await browser.newContext()).newPage();
  const [file] = await Promise.all([
    visitor.waitForEvent("download"),
    visitor.goto(link.pathname).catch(() => null), // The browser saves the file instead of opening a page.
  ]);
  expect((await readFile(await file.path())).subarray(0, 5).toString()).toBe("%PDF-");
  await sql("update public.export_jobs set ends_at = now() where entity_id = $1", [customer.id]);
  // A colleague who has no reports of their own is told the same.
  const [made] = await sql<{ id: string }>("select id from public.export_jobs where entity_id = $1", [customer.id]);
  const clerk = await as(browser, await customer.add("employee", { firstName: "Usha" }), `/rep-file-${made!.id}`);
  await expect(clerk.getByText("This link doesn't open a report any more.")).toBeVisible();
  await visitor.goto(link.pathname);
  await expect(visitor.getByText("This link doesn't open a report any more.")).toBeVisible();
  await expectEasyToUse(visitor, "A link that has ended");
  expect(
    await sql(
      "select before_after -> 'after' ->> 'outside_domain' as domain from public.audit_log where entity_id = $1 and action = 'Report sent outside'",
      [customer.id],
    ),
  ).toEqual([{ domain: "outside.test" }]);

  await page.reload();
  await page.getByRole("button", { name: "Remove Worked and idle time" }).click();
  await toast(page, "Schedule removed");
  await expect(main(page)).toContainText("No scheduled reports.");

  const none = await as(browser, await customer.add("employee", { firstName: "Tara" }), "/rep-schedules");
  await expect(none.getByRole("heading", { name: "Page not found" })).toBeVisible();
});
