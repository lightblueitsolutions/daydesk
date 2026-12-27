import { expect, test, type Page } from "./test";
import { readFile } from "node:fs/promises";
import readExcelFile from "read-excel-file/node";
import { expectEasyToUse } from "./easy-to-use";
import { as, press, toast } from "./office";
import { emailsTo, newCustomer, sql } from "./people";

const main = (page: Page) => page.locator("main").filter({ visible: true });
const lines = (page: Page) => main(page).locator("tbody tr");
const button = (page: Page) => page.getByRole("button", { name: "Choose a filled spreadsheet" });
/** Waits until the page's scripts run: before that, the button opens nothing. */
const ready = (page: Page) =>
  expect(async () => {
    const opened = page.waitForEvent("filechooser", { timeout: 1_000 });
    await Promise.all([opened, button(page).click()]);
  }).toPass();
async function choose(page: Page, name: string, rows: (string | number)[][]) {
  const opened = page.waitForEvent("filechooser");
  await button(page).click();
  const buffer = Buffer.from(rows.map((row) => row.join(",")).join("\n"));
  await (await opened).setFiles({ name, mimeType: "text/csv", buffer });
}

test("12 bad rows of 100 are shown, and the 88 good users are imported and invited", async ({ browser }) => {
  test.setTimeout(120_000);
  const customer = await newCustomer("Import Traders");
  const owner = await customer.add("super_admin", { firstName: "Omana" });
  const page = await as(browser, owner, "/set-import");
  await ready(page);
  await expectEasyToUse(page, "Import");

  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("link", { name: "Template for Users" }).click(),
  ]);
  expect(download.suggestedFilename()).toBe("daydesk-users.xlsx");
  const [sheet] = await readExcelFile(await readFile(await download.path()));
  const heads = sheet!.data[0]!.map(String);

  const [place] = await sql<{ name: string }>("select name from public.areas where entity_id = $1 limit 1", [
    customer.id,
  ]);
  const mark = customer.id.slice(0, 8);
  const row = (n: number) =>
    heads.map((head) => {
      const bad = n > 88;
      if (head === "Name") return n === 90 ? "" : `Person Number${n}`;
      if (head === "Username") return n === 89 ? owner.username : `p${n}.${mark}`;
      if (head === "Email") return bad && n > 95 ? "nowhere" : `p${n}.${mark}@import.test`;
      if (head === "Role") return "Employee";
      if (head === "Location") return bad && n > 90 && n < 96 ? "Kollam" : "";
      return head === "Area" ? place!.name : "";
    });
  await choose(page, "wrong.csv", [
    ["Name", "Email"],
    ["Asha", "asha@import.test"],
  ]);
  await expect(main(page)).toContainText('This file has no column "Username" or "Role" or "Area".');

  await choose(page, "users.csv", [heads, ...Array.from({ length: 100 }, (_, n) => row(n + 1))]);
  await expect(main(page).locator(".ban")).toHaveText(
    "12 rows have problems. Fix them and upload again, or import only the 88 good rows.",
  );
  await expect(lines(page).first()).toHaveText(/^90\s*Person Number89.*Duplicate username \(product-wide\)$/);
  await expect(lines(page).nth(2)).toContainText('Unknown location "Kollam"');
  await expect(lines(page).nth(12)).toContainText("OK");
  await expect(lines(page)).toHaveCount(50);
  await press(page, "Show 50 more of 100");
  await expect(lines(page)).toHaveCount(100);
  await expectEasyToUse(page, "Import, preview");
  const many = async () =>
    (
      await sql<{ many: number }>("select count(*)::int as many from public.users where entity_id = $1", [customer.id])
    )[0]!.many;
  expect(await many()).toBe(1);

  await press(page, "Import 88 good rows");
  await toast(page, "88 rows imported");
  await expect(main(page)).toContainText(
    "Imported 88 users. Invitations go out by email. 12 rows skipped. Fix them and upload only those.",
  );
  await expect(lines(page)).toHaveCount(12);
  await expect(lines(page).first()).toContainText("Duplicate username (product-wide)");
  await expectEasyToUse(page, "Import, done");
  expect(await many()).toBe(89);
  await expect.poll(() => emailsTo(`p88.${mark}@import.test`).then((all) => all.length), { timeout: 30_000 }).toBe(1);
  const [email] = await emailsTo(`p1.${mark}@import.test`);
  const link = /\/invite\/[\w-]+/.exec(email!.text)![0];
  const theirs = await (await browser.newContext()).newPage();
  await theirs.goto(link);
  await expect(theirs.locator("input[name=username]")).toHaveValue(`p1.${mark}`);
});

test("an app list goes on the company's list, and people without the right find no page", async ({ browser }) => {
  const customer = await newCustomer("List Traders");
  const page = await as(browser, await customer.add("admin", { firstName: "Asif" }), "/set-import");
  await ready(page);
  await page.getByLabel("What is in the spreadsheet").selectOption({ label: "App lists" });
  await choose(page, "apps.csv", [
    ["App or website", "Group"],
    ["Abacus", "Productive"],
    ["games.example", "Unproductive"],
  ]);
  await expect(main(page)).toContainText("All 2 rows are good.");
  await press(page, "Import 2 good rows");
  await expect(main(page)).toContainText("Imported 2 rows.");
  await press(page, "Import more");
  await page.goto("/profile-company");
  await expect(page.locator(".pf-row").filter({ hasText: "Abacus" })).toHaveCount(1);

  const none = await as(browser, await customer.add("manager", { firstName: "Mira" }), "/set-import");
  await expect(none.getByRole("heading", { name: "Page not found" })).toBeVisible();
  expect((await none.request.get("/set-import/template?kind=users")).status()).toBe(404);
});
