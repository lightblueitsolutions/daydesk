import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "./test";
import { expectEasyToUse } from "./easy-to-use";
import { menuGroup, menuLink } from "./menu";
import { at, hash, newDevice, picture, send, take, tell } from "./made-up-device";
import { newCustomer, signIn, sql } from "./people";

// What a device read on its screens and what was printed on it, from the device to the page.

const allow = (person: { id: string }, right: string) =>
  sql(
    `insert into public.role_permissions (entity_id, role_id, permission)
     select entity_id, role_id, $2 from public.users where id = $1`,
    [person.id, right],
  );
const start = async (page: Page, name: string) => {
  const customer = await newCustomer(name);
  const owner = await customer.add("super_admin", { firstName: "Omana" });
  const admin = await customer.add("admin", { firstName: "Divya" });
  const device = await newDevice(customer, await customer.add("employee", { firstName: "Asha" }));
  return {
    device,
    admin,
    as: async (person: { username: string }) => {
      await signIn(page, person.username);
      await page.waitForURL(/mon-home/);
    },
    owner,
  };
};
const loaded = (image: HTMLImageElement) => image.complete && image.naturalWidth > 0;

test("text on a screenshot is found, and opens the picture with the words marked", async ({ page }) => {
  const { device, as, owner } = await start(page, "Text Traders");
  await take(device, "10:05:10", {}, "ICEGATE\nShipping bill SB-77120\nSubmission failed, retry");
  await take(device, "10:10:10", {}, "Packing list");
  await take(device, "10:15:10");
  await as(owner);
  await menuGroup(page, "Screens").click();
  await menuLink(page, "Screen text").click();
  const box = page.getByRole("searchbox", { name: "Search screen text" });
  await box.fill("nothing like it");
  await box.press("Enter");
  await expect(page.getByText("No screen text matches.")).toBeVisible();
  await box.fill("shipping bill sb-771");
  await page.getByRole("button", { name: "Search", exact: true }).last().click();
  await expect(page.getByRole("heading", { name: 'Results for "shipping bill sb-771"' })).toBeVisible();
  const row = page.getByRole("main").getByRole("row", { name: /DEV-001/ });
  await expect(row).toHaveCount(1);
  await expect(row).toContainText("Asha Test");
  await expect(row).toContainText("ICEGATE · Shipping bill SB-77120 · Submission failed, retry");
  await expect(row.locator("b")).toHaveText("Shipping bill SB-771");

  await row.getByRole("button").click();
  const open = page.getByRole("dialog", { name: /^Screenshot · .* 10:05$/ });
  await expect.poll(() => open.locator("img").evaluate(loaded)).toBe(true);
  await expect(open.getByRole("region", { name: "Screen text" }).locator("b")).toHaveText("Shipping bill SB-771");
  await expectEasyToUse(page, "An opened result");
  await page.keyboard.press("Escape");
  await expect(open).toHaveCount(0);

  // The same text from the screenshot itself, and one that the device couldn't read.
  await page.goto(`/mon-shots?day=${at("10:05").slice(0, 10)}`);
  const shots = page.locator("main .shots > button");
  await expect(shots).toHaveCount(3);
  await shots.first().click();
  await page.getByRole("button", { name: "Screen text" }).click();
  await expect(page.getByRole("dialog").getByText("Submission failed, retry")).toBeVisible();
  await page.keyboard.press("Escape");
  await shots.last().click();
  await page.getByRole("button", { name: "Screen text" }).click();
  await expect(page.getByText("Screen text not available for this screenshot.")).toBeVisible();
});

test("someone who may read screen text but not open pictures gets the text alone", async ({ page }) => {
  const { device, as, admin } = await start(page, "Half Traders");
  await take(device, "10:05:10", {}, "Shipping bill");
  await as(admin);
  await page.goto("/mon-ocr?q=bill");
  await expect(page.getByText("Your role doesn't have this right")).toBeVisible();
  await allow(admin, "screen_text.view");
  await page.reload();
  await page
    .getByRole("main")
    .getByRole("row", { name: /DEV-001/ })
    .getByRole("button")
    .click();
  const open = page.getByRole("dialog");
  await expect(open.getByText("Your role can't open screenshots, only the text that was read on them.")).toBeVisible();
  await expect(open.locator("b").last()).toHaveText("bill");
  await expect(open.locator("img")).toHaveCount(0);
});

test("a print job is listed with its details, and its pages open", async ({ page }) => {
  const { device, as, owner } = await start(page, "Print Traders");
  const print = {
    id: randomUUID(),
    at: at("10:14:05"),
    account: hash("someone"),
    document: "Shipping bill SB-77120.pdf",
    printer: "Port-Laser-01",
    pages: 2,
    copies: 3,
    colour: false,
    app: "Adobe Acrobat",
    pageImages: true,
  };
  await as(owner);
  await page.goto("/mon-print");
  await expect(page.getByText("No print jobs in this period.")).toBeVisible();
  const other = { ...print, id: randomUUID(), at: at("10:20"), document: "Label.docx", pageImages: false };
  await tell(device, "upload-batch", { batchId: randomUUID(), events: [], prints: [print, other] });
  await page.reload();
  const row = page.getByRole("main").getByRole("row", { name: /SB-77120/ });
  await expect(row).toContainText("Not sent by the device yet.");
  await expect(page.getByRole("main").getByRole("row", { name: /Label/ })).toContainText(
    "Page image not available for this printer.",
  );

  const image = await picture(600);
  const id = randomUUID();
  const place = await tell(device, "page-link", { id, print: print.id, page: 1, bytes: image.length });
  await send(place.picture, place.type, image);
  expect(await tell(device, "media-done", { id })).toEqual({ saved: true });
  await page.reload();
  for (const words of ["Asha Test", "Port-Laser-01", "B/W", "Adobe Acrobat"]) await expect(row).toContainText(words);
  await row.getByRole("button", { name: "View pages" }).click();
  const open = page.getByRole("dialog", { name: "Shipping bill SB-77120.pdf" });
  await expect(open).toContainText("2 pages");
  await expect.poll(() => open.getByRole("img", { name: "Page 1" }).evaluate(loaded)).toBe(true);
  await expect(open.getByText("The device hasn't sent 1 page yet.")).toBeVisible();
  await expectEasyToUse(page, "The pages of a print job");
});

test("without the right to page images the log shows, with a lock", async ({ page }) => {
  const { device, as, admin } = await start(page, "Closed Traders");
  const print = { id: randomUUID(), at: at("10:14"), account: hash("someone"), document: "Note.txt", printer: "Laser" };
  await tell(device, "upload-batch", {
    batchId: randomUUID(),
    events: [],
    prints: [{ ...print, pages: 1, copies: 1, colour: true, app: "Notepad", pageImages: true }],
  });
  await as(admin);
  await page.goto("/mon-print");
  const row = page.getByRole("main").getByRole("row", { name: /Note\.txt/ });
  await expect(row).toContainText("Sensitive right");
  await expect(row.getByRole("button")).toHaveCount(0);
});

test("what a device notes of its devices, network and sign-ins stands on its pages and on the device's own", async ({
  page,
}) => {
  const { device, as, owner } = await start(page, "Noted Traders");
  const entry = (time: string, more: object) => ({ id: randomUUID(), account: hash("someone"), at: at(time), ...more });
  const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();
  const upload = (logs: object) => tell(device, "upload-batch", { batchId: randomUUID(), events: [], ...logs });
  const copied = (text: string) => ({ clipboard: [entry("11:31", { text })] });
  const connection = { id: randomUUID(), account: hash("someone"), from: ago(2), kind: "wifi", name: "SHOP-5G" };
  // The program says that it is running before it sends anything, and an open connection counts only while it does.
  await tell(device, "check-in", { settingsVersion: null, programVersion: "0.3.0", pcClock: new Date().toISOString() });
  const early = copied("before it was on");
  expect(await upload(early)).toEqual({ refused: [early.clipboard[0]!.id] });
  expect(
    await upload({
      usb: [entry("11:12", { device: "SanDisk Ultra 64 GB", event: "plugged_in" })],
      scans: [entry("10:02", { scanner: "Port-Laser-01", app: "Windows Scan", file: "Scan_1.pdf" })],
      network: [connection],
      signIns: ["09:10", "09:12", "09:14"].map((time) => entry(time, { name: "SHOP\\asha" })),
    }),
  ).toEqual({ refused: [] });

  await as(owner);
  await page.goto("/mon-peripherals");
  const row = (name: RegExp) => page.getByRole("main").getByRole("row", { name });
  for (const words of ["Asha Test", "DEV-001", "Plugged in"]) await expect(row(/SanDisk/)).toContainText(words);
  await page.getByRole("tab", { name: "Scans" }).click();
  await expect(page).toHaveURL(/show=scans/);
  await expect(row(/Port-Laser-01/)).toContainText("Scan_1.pdf");
  await page.getByRole("tab", { name: "Scans" }).press("ArrowRight");
  await page.getByRole("link", { name: "Open company settings" }).click();
  await page.locator("label.sw", { has: page.getByRole("switch", { name: "Clipboard logging" }) }).click();
  await expect(page.locator(".toast")).toHaveText("Clipboard logging switched on");
  await sql(
    "update public.entities set clipboard_since = now() - interval '3 days' where id = (select entity_id from public.devices where id = $1)",
    [device.id],
  );
  expect(await upload(copied("Invoice DEX/2026/1187"))).toEqual({ refused: [] });
  await page.goto("/mon-peripherals?show=clipboard");
  await expect(row(/Asha Test/)).toContainText("Invoice DEX/2026/1187");
  await expectEasyToUse(page, "Clipboard");

  await page.goto("/mon-network");
  for (const words of ["Wi-Fi", "Asha Test", "Connected now", "so far"])
    await expect(row(/SHOP-5G/)).toContainText(words);
  await upload({ network: [{ ...connection, to: ago(1) }] });
  await page.reload();
  const cell = (place: number) =>
    row(/SHOP-5G/)
      .getByRole("cell")
      .nth(place);
  for (const place of [-3, -2]) await expect(cell(place)).toHaveText(/^\d\d [A-Z][a-z]{2} \d{4}\d\d:\d\d$/);
  await expect(cell(-1)).toHaveText(/^(\d+h )?\d+m( \d\ds)?$/);
  await page.goto("/mon-signins");
  await expect(row(/SHOP.asha/)).toContainText("3");
  expect(
    await sql("select count from public.alerts where device_id = $1 and type = 'failed_signins'", [device.id]),
  ).toEqual([{ count: 3 }]);
  await page.goto("/mon-location");
  await expect(page.getByText("Location snapshots are switched off for the company.")).toBeVisible();

  await page.goto("/device-DEV-001");
  await expect(row(/SHOP-5G/)).toBeVisible();
  for (const words of ["USB SanDisk Ultra 64 GB plugged in", "3 failed Windows sign-ins"])
    await expect(row(new RegExp(words))).toBeVisible();
});

test("where a device is stands on its page once the company switches that on", async ({ page }) => {
  const { device, as, owner } = await start(page, "Placed Traders");
  await sql(
    "update public.entities set location_since = now() - interval '3 days' where id = (select entity_id from public.devices where id = $1)",
    [device.id],
  );
  const minute = { at: at("09:31"), account: hash("someone"), state: "active", keys: 40, clicks: 0, mouse: false };
  await tell(device, "upload-batch", { batchId: randomUUID(), events: [], minutes: [minute] });
  await as(owner);
  await page.goto("/mon-location");
  // What comes later than it was noted could have been sent from anywhere.
  await expect(page.getByRole("main").getByRole("row", { name: /Asha Test/ })).toContainText("Unknown");
});
