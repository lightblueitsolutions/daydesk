import { expect, test, type Page } from "@playwright/test";
import { appPages, recordPages } from "@/modules/sign-in/addresses";
import { openAsDemoPerson } from "./people";
import { deadButtons, notCards, tooSmall, tooWide, widths } from "./phone";

// Every page of the product at the three widths (06-build-plan.md M29, 03-screens.md section 11).
const height = 740;
const resize = async (page: Page, width: number) => {
  await page.setViewportSize({ width, height });
  // Two frames, so that the page has its new shape.
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
};
const open = async (page: Page, address: string) => {
  await resize(page, 1280);
  await page.goto(address);
  await expect(page.locator("main h1").filter({ visible: true }).first(), address).toBeVisible();
  await page.waitForLoadState("networkidle");
};
async function expectFits(page: Page, address: string) {
  expect.soft(await deadButtons(page), `${address}: buttons without a job`).toEqual([]);
  for (const width of widths) {
    await resize(page, width);
    expect.soft(await tooWide(page), `${address} at ${width} px scrolls sideways`).toEqual([]);
    if (width > 900) continue;
    expect.soft(await tooSmall(page.locator("main")), `${address} at ${width} px: too small to tap`).toEqual([]);
    if (width < 640) expect.soft(await notCards(page), `${address}: tables as cards`).toEqual([]);
  }
}

const PARTS = 4;
for (let part = 0; part < PARTS; part++)
  test(`every page works on a computer, a tablet and a phone, ${part + 1} of ${PARTS}`, async ({ page }) => {
    test.setTimeout(180_000);
    await openAsDemoPerson(page, "arjun.m", "/mon-home");
    const links = new Set<string>();
    for (const address of appPages.filter((_, place) => place % PARTS === part)) {
      await open(page, address);
      await expectFits(page, address);
      for (const link of await page
        .locator("main a[href^='/']")
        .evaluateAll((all) => all.map((one) => one.getAttribute("href")!)))
        links.add(link);
    }
    // One page of each kind of record that these pages lead to.
    for (const start of Object.keys(recordPages)) {
      const link = [...links].find((one) => one.startsWith(start));
      if (!link || start === "/rep-file-") continue;
      await open(page, link);
      await expectFits(page, link);
      for (const further of await page
        .locator("main a[href^='/']")
        .evaluateAll((all) => all.map((one) => one.getAttribute("href")!)))
        links.add(further);
    }
    // No link leads nowhere.
    const left = [...links].filter((link) => !/\/(download|template)\b/.test(link));
    const nowhere: string[] = [];
    await Promise.all(
      Array.from({ length: 4 }, async () => {
        for (let link = left.pop(); link; link = left.pop()) {
          const answer = await page.request.get(link);
          if (!answer.ok() || (await answer.text()).includes(">Page not found<")) nowhere.push(link);
        }
      }),
    );
    expect(nowhere).toEqual([]);
  });

// What opens when each button is pressed. One of each kind of record, because their buttons aren't on any list.
const records = [
  "/pc-PC-001",
  "/person-40128338",
  "/task-P001-TSK-003",
  "/project-P001",
  "/tpl-alert.raised",
  "/rule-new",
];
for (let part = 0; part < PARTS; part++)
  test(`every pop-up fills a phone and can be tapped, ${part + 1} of ${PARTS}`, async ({ page }) => {
    test.setTimeout(240_000);
    await openAsDemoPerson(page, "arjun.m", "/mon-home");
    // This only looks: nothing that a button wants to save or to ask leaves the browser.
    await page.route("**/*", (route) => (route.request().method() === "POST" ? route.abort() : route.fallback()));
    const popup = page.locator("dialog[open]");
    let popups = 0;
    for (const address of [...appPages, ...records].filter((_, place) => place % PARTS === part)) {
      const start = async () => {
        await open(page, address);
        await resize(page, 360);
      };
      await start();
      // By what they say, without the names and numbers of their rows: one of each.
      const named = await page.locator("main button:enabled").evaluateAll((all) =>
        all.map((one, place) => {
          one.setAttribute("data-place", String(place));
          const words = one.getAttribute("aria-label") ?? one.textContent ?? "";
          return one.checkVisibility() ? words.replace(/\d.*| (of|for|from) .*/, "").slice(0, 25) : "";
        }),
      );
      const places = [...new Set(named)].filter(Boolean).map((name) => named.indexOf(name));
      for (const place of places.slice(0, 15)) {
        const button = page.locator(`main button[data-place="${place}"]`);
        // An earlier button can have changed the page, such as a filter.
        if (!(await button.isVisible()) || !(await button.isEnabled())) continue;
        const where = `${address}: ${named[place]}`;
        await button.click();
        await resize(page, 360);
        if (await popup.count()) {
          popups++;
          expect
            .soft(await popup.last().locator(".box").first().boundingBox(), where)
            .toMatchObject({ x: 0, y: 0, width: 360 });
          expect.soft(await tooSmall(popup.last()), where).toEqual([]);
          await page.keyboard.press("Escape");
        } else expect.soft(await tooSmall(page.locator("main")), where).toEqual([]);
        expect.soft(await tooWide(page), where).toEqual([]);
        if ((await popup.count()) || new URL(page.url()).pathname !== address) await start();
      }
    }
    expect(popups).toBeGreaterThan(5);
  });
