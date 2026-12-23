import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import sharp from "sharp";
import { signedLink } from "@/lib/file-store/sign";
import { at, hash, newPc, send, tell } from "./made-up-pc";
import { box, newCustomer, signIn, sql } from "./people";
import { fileStore } from "./stand-ins";

// From the PC to the screen: the addresses of the Windows program, the file store's stand-in and the page.

/** Black lines on white, as sharp as text. */
const picture = async (width: number) => {
  const height = Math.round((width * 9) / 16);
  const raw = Buffer.from(Array.from({ length: width * height }, (_, n) => (Math.floor(n / width) % 8 < 4 ? 20 : 250)));
  return sharp(raw, { raw: { width, height, channels: 1 } })
    .webp()
    .toBuffer();
};
/** Does all that the Windows program does for one screenshot. */
async function take(pc: { key: string }, time: string, more: object = {}) {
  const [whole, small] = await Promise.all([picture(1280), picture(320)]);
  const id = randomUUID();
  const place = await tell(pc, "upload-link", {
    id,
    kind: "screenshot",
    at: at(time),
    account: hash("someone"),
    screen: 1,
    bytes: whole.length,
    smallBytes: small.length,
    blurred: false,
    reason: "schedule",
    ...more,
  });
  await send(place.picture, place.type, whole);
  await send(place.small, place.type, small);
  expect(await tell(pc, "media-done", { id })).toEqual({ saved: true });
}

const shown = (page: Page) => page.locator("main .shots > button img");
const loaded = (image: HTMLImageElement) => image.complete && image.naturalWidth > 0;

test("a PC's screenshots can be looked at hour by hour, opened, replayed and blurred", async ({ page }) => {
  const customer = await newCustomer("Picture Traders");
  const owner = await customer.add("super_admin", { firstName: "Omana" });
  const person = await customer.add("employee", { firstName: "Asha" });
  const pc = await newPc(customer, person);
  await tell(pc, "upload-batch", {
    batchId: randomUUID(),
    events: [],
    minutes: [],
    apps: [
      {
        id: randomUUID(),
        account: hash("someone"),
        from: at("10:00"),
        to: at("10:30"),
        app: "Tally",
        title: "Day Book",
      },
    ],
  });
  await take(pc, "10:05:10");
  await take(pc, "10:10:10");
  await take(pc, "12:00:10");

  const [who] = await sql<{ user_number: string }>("select user_number from public.users where id = $1", [person.id]);
  await signIn(page, owner.username);
  await page.waitForURL(/me-profile/);
  await page.goto(`/person-${who!.user_number}`);
  await page.getByRole("link", { name: "Screenshots" }).last().click();
  await expect(page.getByRole("heading", { name: /^Asha Test · .* · 10:00–11:00$/ })).toBeVisible();
  await expect(page.getByText("2 screenshots · PC-001")).toBeVisible();
  await expect(shown(page)).toHaveCount(2);
  await expect.poll(() => shown(page).first().evaluate(loaded)).toBe(true);

  // Another hour, by its button and by the step. An hour without any says why.
  await page.getByRole("button", { name: "12:00" }).click();
  await expect(shown(page)).toHaveCount(1);
  await expect(page).toHaveURL(/hour=12/);
  await page.getByRole("button", { name: "Previous hour" }).click();
  await expect(page.getByText("No screenshot: screen locked, PC asleep, break or Private time.")).toBeVisible();
  await page.getByRole("button", { name: "Previous hour" }).click();
  await expect(shown(page)).toHaveCount(2);

  // The replay goes from one to the next by itself, and stops at the last.
  await page.getByRole("button", { name: "Play this hour" }).click();
  await expect(page.getByRole("dialog", { name: "Screenshot · 10:05" })).toBeVisible();
  await expect(page.getByRole("dialog", { name: "Screenshot · 10:10" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Play again" })).toBeVisible();
  // Back to the hour before, with the replay still open: it closes, because these are other pictures.
  await page.goBack();
  await expect(page).toHaveURL(/hour=11/);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.getByRole("button", { name: "Previous hour" }).click();
  await expect(shown(page)).toHaveCount(2);

  // A picture that can't be fetched says so, and can be tried again.
  await page.route(`${fileStore.FILE_STORE_ADDRESS}/**`, (route) => route.abort());
  await page.locator("main").getByRole("button", { name: /10:05/ }).click();
  await expect(page.getByRole("dialog").getByText("Couldn't load this picture.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Blur this screenshot" })).toHaveCount(0);
  await page.unroute(`${fileStore.FILE_STORE_ADDRESS}/**`);
  await page.getByRole("dialog").getByRole("button", { name: "Try again" }).click();
  await expect.poll(() => page.getByRole("dialog").locator("img").evaluate(loaded)).toBe(true);
  await page.getByRole("dialog").getByRole("button", { name: "Close" }).last().click();

  // One picture, whole.
  await page.locator("main").getByRole("button", { name: /10:05/ }).click();
  const open = page.getByRole("dialog", { name: "Screenshot · 10:05" });
  await expect(open).toContainText("PC-001 · Tally");
  await expect(open).toContainText("Tally — Day Book");
  await expect.poll(() => open.locator("img").evaluate((image: HTMLImageElement) => image.naturalWidth)).toBe(1280);
  const [before] = await sql<{ file_path: string; thumb_path: string }>(
    "select file_path, thumb_path from public.screenshots where entity_id = $1 order by taken_at limit 1",
    [customer.id],
  );

  await open.getByRole("button", { name: "Blur this screenshot" }).click();
  const blur = page.getByRole("dialog", { name: "Blur this screenshot?" });
  await blur.getByRole("button", { name: "Blur", exact: true }).click();
  await expect(blur.getByText("A reason is required.")).toBeVisible();
  await box(blur, "Reason (saved to the audit trail)").fill("Bank password visible");
  await blur.getByRole("button", { name: "Blur", exact: true }).click();
  await expect(page.getByText("Screenshot blurred · reason saved to the audit trail")).toBeVisible();
  await expect(page.locator("main .shot.blur")).toHaveCount(1);

  // The copy can't be read, and the original is gone from the store.
  await page.locator("main").getByRole("button", { name: /10:05/ }).click();
  await expect.poll(() => open.locator("img").evaluate((image: HTMLImageElement) => image.naturalWidth)).toBe(1280);
  await expect(open.getByRole("button", { name: "Blur this screenshot" })).toHaveCount(0);
  const copy = await fetch((await open.locator("img").getAttribute("src"))!);
  const { stdev } = (await sharp(Buffer.from(await copy.arrayBuffer())).stats()).channels[0]!;
  expect(stdev).toBeLessThan(5);
  const status = async (path: string) =>
    (
      await fetch(
        signedLink({
          method: "GET",
          address: `${fileStore.FILE_STORE_ADDRESS}/files/${path}`,
          key: fileStore.CLOUDFLARE_R2_ACCESS_KEY_ID,
          secret: fileStore.CLOUDFLARE_R2_SECRET_ACCESS_KEY,
          region: "auto",
          seconds: 60,
        }),
      )
    ).status;
  await expect.poll(() => status(before!.file_path)).toBe(404);
  await expect.poll(() => status(before!.thumb_path)).toBe(404);
});

test("a role without the right is told so, and a reader without it finds no button", async ({ page }) => {
  const customer = await newCustomer("Closed Traders");
  const admin = await customer.add("admin", { firstName: "Divya" });
  const person = await customer.add("employee", { firstName: "Asha" });
  await newPc(customer, person);
  const [who] = await sql<{ user_number: string }>("select user_number from public.users where id = $1", [person.id]);
  await signIn(page, admin.username);
  await page.waitForURL(/me-profile/);
  await page.goto(`/person-${who!.user_number}`);
  await expect(page.getByRole("heading", { name: "Asha Test" })).toBeVisible();
  await expect(page.locator("main").getByRole("link", { name: "Screenshots" })).toHaveCount(0);
  await page.goto("/mon-shots");
  await expect(page.getByText("Your role doesn't have this right")).toBeVisible();
  await expect(page.getByRole("link", { name: "Open Role Master" })).toBeVisible();
});
