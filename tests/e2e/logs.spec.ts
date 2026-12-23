import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { expectEasyToUse } from "./easy-to-use";
import { at, hash, newPc, picture, send, take, tell } from "./made-up-pc";
import { newCustomer, signIn, sql } from "./people";

// What a PC read on its screens and what was printed on it, from the PC to the page.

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
  const pc = await newPc(customer, await customer.add("employee", { firstName: "Asha" }));
  return {
    pc,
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
  const { pc, as, owner } = await start(page, "Text Traders");
  await take(pc, "10:05:10", {}, "ICEGATE\nShipping bill SB-77120\nSubmission failed, retry");
  await take(pc, "10:10:10", {}, "Packing list");
  await take(pc, "10:15:10");
  await as(owner);
  await page.getByRole("link", { name: "Screen text" }).click();
  const box = page.getByRole("searchbox", { name: "Search screen text" });
  await box.fill("nothing like it");
  await box.press("Enter");
  await expect(page.getByText("No screen text matches.")).toBeVisible();
  await box.fill("shipping bill sb-771");
  await page.getByRole("button", { name: "Search", exact: true }).last().click();
  await expect(page.getByRole("heading", { name: 'Results for "shipping bill sb-771"' })).toBeVisible();
  const row = page.getByRole("main").getByRole("row", { name: /PC-001/ });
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

  // The same text from the screenshot itself, and one that the PC couldn't read.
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
  const { pc, as, admin } = await start(page, "Half Traders");
  await take(pc, "10:05:10", {}, "Shipping bill");
  await as(admin);
  await page.goto("/mon-ocr?q=bill");
  await expect(page.getByText("Your role doesn't have this right")).toBeVisible();
  await allow(admin, "screen_text.view");
  await page.reload();
  await page
    .getByRole("main")
    .getByRole("row", { name: /PC-001/ })
    .getByRole("button")
    .click();
  const open = page.getByRole("dialog");
  await expect(open.getByText("Your role can't open screenshots, only the text that was read on them.")).toBeVisible();
  await expect(open.locator("b").last()).toHaveText("bill");
  await expect(open.locator("img")).toHaveCount(0);
});

test("a print job is listed with its details, and its pages open", async ({ page }) => {
  const { pc, as, owner } = await start(page, "Print Traders");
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
  await tell(pc, "upload-batch", { batchId: randomUUID(), events: [], prints: [print, other] });
  await page.reload();
  const row = page.getByRole("main").getByRole("row", { name: /SB-77120/ });
  await expect(row).toContainText("Not sent by the PC yet.");
  await expect(page.getByRole("main").getByRole("row", { name: /Label/ })).toContainText(
    "Page image not available for this printer.",
  );

  const image = await picture(600);
  const id = randomUUID();
  const place = await tell(pc, "page-link", { id, print: print.id, page: 1, bytes: image.length });
  await send(place.picture, place.type, image);
  expect(await tell(pc, "media-done", { id })).toEqual({ saved: true });
  await page.reload();
  for (const words of ["Asha Test", "Port-Laser-01", "B/W", "Adobe Acrobat"]) await expect(row).toContainText(words);
  await row.getByRole("button", { name: "View pages" }).click();
  const open = page.getByRole("dialog", { name: "Shipping bill SB-77120.pdf" });
  await expect(open).toContainText("2 pages");
  await expect.poll(() => open.getByRole("img", { name: "Page 1" }).evaluate(loaded)).toBe(true);
  await expect(open.getByText("The PC hasn't sent 1 page yet.")).toBeVisible();
  await expectEasyToUse(page, "The pages of a print job");
});

test("without the right to page images the log shows, with a lock", async ({ page }) => {
  const { pc, as, admin } = await start(page, "Closed Traders");
  const print = { id: randomUUID(), at: at("10:14"), account: hash("someone"), document: "Note.txt", printer: "Laser" };
  await tell(pc, "upload-batch", {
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
