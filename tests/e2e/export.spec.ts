import { execFileSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import { expect, test, type APIRequestContext, type Page } from "./test";
import { expectEasyToUse } from "./easy-to-use";
import { newDevice, take } from "./made-up-device";
import { as, press, toast } from "./office";
import { box, emailsTo, newCustomer, signIn, sql } from "./people";
import { testCronSecret } from "./stand-ins";

const tick = (request: APIRequestContext) =>
  request.get("/api/jobs", { headers: { authorization: `Bearer ${testCronSecret}` } });
/** Runs the scheduler until this company's export is there. */
async function untilReady(request: APIRequestContext, company: string) {
  await expect
    .poll(
      async () => {
        await tick(request);
        const [job] = await sql("select state from public.export_jobs where entity_id = $1 and kind = 'all_data'", [
          company,
        ]);
        return job?.state;
      },
      { timeout: 60_000 },
    )
    .toBe("ready");
}

/** What is in the zip file, and the words of some of its texts. */
const READ = `import sys,zipfile,json,io
z=zipfile.ZipFile(sys.argv[1])
assert z.testzip() is None
def words(n):
    b=z.read(n)
    if n.endswith('.txt'): return b.decode()
    if not n.endswith('.xlsx'): return len(b)
    x=zipfile.ZipFile(io.BytesIO(b))
    assert x.testzip() is None
    return x.read('xl/worksheets/sheet1.xml').decode()
print(json.dumps({n:words(n) for n in z.namelist()}))`;
async function save(page: Page, how = () => page.getByRole("link", { name: "Save part 1" }).click()) {
  const [download] = await Promise.all([page.waitForEvent("download"), how()]);
  const read = execFileSync("python3", ["-I", "-c", READ, await download.path()], { encoding: "utf8", maxBuffer: 1e8 });
  return { name: download.suggestedFilename(), files: JSON.parse(read) as Record<string, string | number> };
}

test("a Super Admin gets everything that the company has, in one zip file", async ({ browser, request }) => {
  test.setTimeout(120_000);
  const customer = await newCustomer("Archive & Sons");
  const owner = await customer.add("super_admin", { firstName: "Omana" });
  const admin = await customer.add("admin", { firstName: "Arun" });
  const other = await newCustomer("Other Traders");
  await other.add("super_admin", { firstName: "Stranger" });
  const device = await newDevice(customer, owner);
  await take(device, "10:00", {}, "Invoice 77 for the ship");
  await take(device, "11:00");

  const theirs = await as(browser, admin, "/set-export");
  await expect(theirs).not.toHaveURL(/set-export/);

  const page = await as(browser, owner, "/set-org");
  await page.locator(".setrow").filter({ hasText: "Export all data" }).getByRole("link", { name: "Open" }).click();
  await expect(page).toHaveURL("/set-export");
  await expect(page.locator("dd").first()).toHaveText("Less than 1 MB · 1 part");
  await press(page, "Export all data");
  await toast(page, "Export started · email with a 24-hour link when ready");
  await expect(page.locator("main")).toContainText("Export running since");
  await expect(page.getByRole("button", { name: "Export all data" })).toHaveCount(0);
  await expectEasyToUse(page, "Export running");
  await untilReady(request, customer.id);
  await expect
    .poll(async () => {
      // The next tick sends what the last one wrote.
      await tick(request);
      return (await emailsTo(owner.email)).map(({ subject }) => subject);
    })
    .toEqual(["Your DayDesk export is ready"]);

  await page.reload();
  await expect(page.locator("main")).toContainText("You can save these files until");
  await expectEasyToUse(page, "Export ready");
  const { name, files } = await save(page);
  expect(name).toMatch(/^ArchiveSons-export-\d{1,2}[A-Z][a-z]{2}\d{4}-part1\.zip$/);
  const names = Object.keys(files);
  const shots = names.filter((file) => /^Screenshots\/\d{4}-\d\d-\d\d\/DEV-001\/1\d-00-00 screen 1\.webp$/.test(file));
  expect(shots).toHaveLength(2);
  expect(files[shots[0]!.replace(".webp", ".txt")]).toContain("Invoice 77");
  expect(names.filter((file) => /^Reports\/Attendance \d{4}\.xlsx$/.test(file))).toHaveLength(1);
  expect(names).toEqual(
    expect.arrayContaining(["Records/People.xlsx", "Records/Audit trail.xlsx", "Work data/Tasks.xlsx"]),
  );
  expect(files["Records/People.xlsx"]).toContain("Omana");
  expect(files["Records/Audit trail.xlsx"]).toContain("Started full company export");
  expect(JSON.stringify(files)).not.toContain("Stranger");
  expect(names).not.toContain("Files that are missing.txt");

  // The link is for this company's Super Admin only, and it ends.
  const address = (await page.getByRole("link", { name: "Save part 1" }).getAttribute("href"))!;
  await theirs.goto(address);
  await expect(theirs).not.toHaveURL(/save-export|files/);
  await sql("update public.export_jobs set ends_at = now() where entity_id = $1", [customer.id]);
  await page.goto(address);
  await expect(page.locator("main")).toContainText("That file isn't there any more. Start a new export.");
});

test("the Super Admin of a locked company can still take the data with them", async ({ page, request }) => {
  test.setTimeout(120_000);
  const customer = await newCustomer("Locked Traders");
  const owner = await customer.add("super_admin", { firstName: "Omana" });
  await sql("update public.entities set status = 'locked', locked_at = now() where id = $1", [customer.id]);
  await signIn(page, owner.username);
  await expect(page).toHaveURL("/locked");
  await page.getByRole("button", { name: "Export all data" }).click();
  await toast(page, "Export started · email with a 24-hour link when ready");
  await expect(page.locator("main:visible")).toContainText("Export running since");
  await untilReady(request, customer.id);
  await page.goto("/set-export");
  await expect(page).toHaveURL("/locked");
  await expectEasyToUse(page, "Locked, with an export");
  expect((await save(page)).name).toMatch(/^LockedTraders-export-/);
});

test("whoever has the right exports a day's screenshots, and the audit trail has it", async ({ browser, request }) => {
  test.setTimeout(120_000);
  const customer = await newCustomer("Picture Traders");
  const owner = await customer.add("super_admin", { firstName: "Omana" });
  const admin = await customer.add("admin", { firstName: "Arun" });
  await sql(
    `insert into public.role_permissions (entity_id, role_id, permission)
     select entity_id, role_id, 'screenshots.view' from public.users where id = $1`,
    [admin.id],
  );
  const device = await newDevice(customer, owner);
  await take(device, "10:00");
  await take(device, "10:10");
  await take(device, "11:00");

  const day = new Date(Date.now() + 5.5 * 3_600_000 - 86_400_000).toISOString().slice(0, 10);
  const [who] = await sql<{ id: string }>("select user_number as id from public.users where id = $1", [owner.id]);
  const theirs = await as(browser, admin, `/mon-shots?who=${who!.id}&day=${day}`);
  await expect(theirs.locator("main")).toContainText("Day replay");
  await expect(theirs.getByRole("button", { name: "Export" })).toHaveCount(0);

  const page = await as(browser, owner, `/mon-shots?who=${who!.id}&day=${day}&hour=10`);
  const start = async (what: string, format: string) => {
    await press(page, "Export");
    const popup = page.getByRole("dialog", { name: "Export screenshots" });
    await expect(popup).toContainText("Every export is written to the audit trail.");
    await expectEasyToUse(page, "Export screenshots");
    await box(page, "What").selectOption(what);
    await box(page, "Format").selectOption(format);
    await popup.getByRole("button", { name: "Export" }).click();
    await toast(page, "Export started · you will get an email link valid 24 hours");
    await expect(popup).toHaveCount(0);
  };
  const newest = async (format: string) => {
    let id = "";
    await expect
      .poll(
        async () => {
          await tick(request);
          const [job] = await sql<{ id: string; state: string }>(
            "select id, state from public.export_jobs where entity_id = $1 and format = $2",
            [customer.id, format],
          );
          id = job!.id;
          return job!.state;
        },
        { timeout: 30_000 },
      )
      .toBe("ready");
    return `/rep-file-${id}`;
  };
  await start("This hour (screenshots)", "Zip of images");
  const address = await newest("zip");
  const { name, files } = await save(page, () => page.goto(address).then(undefined, () => undefined));
  expect(name).toMatch(/^screenshots-\d{4}-\d\d-\d\d\.zip$/);
  expect(Object.keys(files)).toEqual([
    `Screenshots/${day}/DEV-001/10-00-00 screen 1.webp`,
    `Screenshots/${day}/DEV-001/10-10-00 screen 1.webp`,
  ]);

  await start("This day (screenshots)", "PDF contact sheet");
  const sheet = await newest("pdf");
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.goto(sheet).then(undefined, () => undefined),
  ]);
  const pdf = await readFile(await download.path(), "latin1");
  expect(pdf.startsWith("%PDF-")).toBe(true);
  expect(pdf.match(/\/Subtype \/Image/g)).toHaveLength(3);

  // A day later the link in the email says what became of it.
  await sql("update public.export_jobs set ends_at = now() - interval '1 second' where entity_id = $1", [customer.id]);
  await page.goto(sheet);
  await expect(page.locator("body")).toContainText("This file can't be opened any more. It stays for 24 hours");
  await expectEasyToUse(page, "An export that ended");
  await page.getByRole("link", { name: "Screenshots page" }).click();
  await expect(page).toHaveURL(/\/mon-shots/);

  await page.goto("/set-audit");
  await expect(page.locator("main")).toContainText(
    /Exported 2 screenshots of Omana Test \(.*, 10:00–11:00\) as a zip of images/,
  );
  await expect(page.locator("main")).toContainText(
    /Exported 3 screenshots of Omana Test \(.*\) as a PDF contact sheet/,
  );
});
