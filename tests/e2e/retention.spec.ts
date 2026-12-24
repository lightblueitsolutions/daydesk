import { expect, test, type Page } from "./test";
import { signedLink } from "@/lib/file-store/sign";
import { expectEasyToUse } from "./easy-to-use";
import { newDevice, take } from "./made-up-device";
import { as, press, toast } from "./office";
import { box, newCustomer, openAsDemoPerson, sql } from "./people";
import { fileStore, testCronSecret } from "./stand-ins";

/** A link to a file, straight from the store. */
const stored = (path: string) =>
  signedLink({
    method: "GET",
    address: `${fileStore.FILE_STORE_ADDRESS}/${fileStore.CLOUDFLARE_R2_BUCKET}/${path}`,
    key: fileStore.CLOUDFLARE_R2_ACCESS_KEY_ID,
    secret: fileStore.CLOUDFLARE_R2_SECRET_ACCESS_KEY,
    region: "auto",
    seconds: 60,
  });

const keep = (page: Page, what: string) => page.locator("main").getByLabel(`Keep ${what}`);
const screenshots = "Screenshots and their screen text (OCR)";

test("a shorter period says what it deletes, and the night deletes the file and then the row", async ({
  browser,
  request,
}) => {
  test.setTimeout(90_000);
  const customer = await newCustomer("Archive Traders");
  const owner = await customer.add("super_admin", { firstName: "Omana" });
  const device = await newDevice(customer, owner);
  await take(device, "10:00");
  await take(device, "11:00");
  const shots = () =>
    sql<{ id: string; file_path: string; thumb_path: string }>(
      "select id, file_path, thumb_path from public.screenshots where entity_id = $1 order by taken_at",
      [customer.id],
    );
  const [old, recent] = await shots();
  await sql("select app.make_slices((now() - interval '26 months')::date, (now() - interval '26 months')::date)");
  await sql("update public.screenshots set taken_at = now() - interval '26 months 2 days' where id = $1", [old!.id]);

  const page = await as(browser, owner, "/set-retention");
  await expectEasyToUse(page, "Data Retention");
  await expect(keep(page, screenshots)).toHaveValue("36");
  await expect(keep(page, screenshots).locator("option")).toHaveText([
    "1 year",
    "2 years",
    "3 years",
    "4 years",
    "5 years",
  ]);
  await keep(page, "Recordings").selectOption("1 year");
  await toast(page, "Saved");

  await keep(page, screenshots).selectOption("1 year");
  const popup = page.getByRole("dialog", { name: "Shorten retention?" });
  await expect(popup).toContainText("This will delete 14 months of screenshots tonight.");
  await expectEasyToUse(page, "Shorten retention");
  await press(page, "Shorten");
  await expect(popup).toContainText("Type DELETE in capitals.");
  await box(page, "Type DELETE to confirm").fill("delete");
  await press(page, "Shorten");
  await expect(popup).toContainText("Type DELETE in capitals.");
  await expect(keep(page, screenshots)).toHaveValue("36");
  await box(page, "Type DELETE to confirm").fill("DELETE");
  await press(page, "Shorten");
  await toast(page, "Saved · older data deletes tonight");
  await expect(keep(page, screenshots)).toHaveValue("12");
  expect(await shots()).toHaveLength(2);

  // The pages speak of the chosen periods.
  await page.goto("/mon-recordings");
  await expect(page.locator(".page-head").filter({ visible: true })).toContainText("Kept 1 year (retention).");
  await page.goto("/mon-shots?day=2023-01-10");
  await expect(page.locator("main").filter({ visible: true })).toContainText(
    "Screenshots older than 1 year are deleted under your retention setting.",
  );

  await page.goto(`/mon-shots?day=${new Date(Date.now() - 86_400_000).toISOString().slice(0, 10)}`);
  await sql("select app.job_retention()");
  await expect
    .poll(async () => {
      await request.get("/api/jobs", { headers: { authorization: `Bearer ${testCronSecret}` } });
      return (await shots()).map(({ id }) => id);
    })
    .toEqual([recent!.id]);
  // Both files of the old one are gone from the store, and those of the other are there.
  const answers = (shot: typeof old) =>
    Promise.all([shot!.file_path, shot!.thumb_path].map(async (path) => (await fetch(stored(path))).status));
  expect(await answers(old)).toEqual([404, 404]);
  expect(await answers(recent)).toEqual([200, 200]);
});

test("someone with the right to see the periods can't change them", async ({ page }) => {
  await openAsDemoPerson(page, "arjun.m", "/set-retention");
  await expect(page.locator("main select")).toHaveCount(6);

  const customer = await newCustomer("Archive Readers");
  const admin = await customer.add("admin", { firstName: "Latha" });
  await sql(
    `insert into public.role_permissions (entity_id, role_id, permission)
     select entity_id, role_id, 'retention.view' from public.users where id = $1`,
    [admin.id],
  );
  const own = await as(page.context().browser()!, admin, "/set-retention");
  await expect(own.locator("main .ban")).toHaveText(
    "Retention is a sensitive right your role doesn't have. You can see the settings only.",
  );
  await expect(own.locator("main select")).toHaveCount(0);
  await expect(own.locator("main tbody tr")).toHaveCount(8);
  await expect(own.locator("main tbody tr").nth(1)).toContainText("6 months");
});
