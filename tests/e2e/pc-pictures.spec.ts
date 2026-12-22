import { expect, test, type Browser, type Page } from "@playwright/test";
import {
  expectSamePart,
  expectSamePicture,
  holdStill,
  openPrototype,
  prototypeNow,
  type Theme,
} from "../pictures/compare";
import { expectEasyToUse } from "./easy-to-use";

// Tall enough for the four locations and the whole menu.
const desktop = { width: 1280, height: 1800 };
const phone = { width: 360, height: 740 };

/**
 * The prototype without what later milestones add: the download, set-up, the offline store, and the
 * sample PCs' idle time and Windows accounts, and the promise to keep 7 days on the PC (M6). A PC that isn't set up has no use or owner yet.
 */
async function openPrototypePage(browser: Browser, address: string, options: { theme: Theme; state?: string }) {
  const page = await openPrototype(browser, address, { ...options, viewport: desktop });
  await page.evaluate(() => {
    const line = document.querySelector(".page-head .muted");
    // Without its data, the page can't say how many seats are used either.
    const failed = document.querySelector(".ban.danger");
    if (failed && line) line.textContent = "Every PC, one panel per location.";
    for (const button of document.querySelectorAll(".page-head .btn, .stack .ban .btn, .empty .btn"))
      if (failed ? button.closest(".page-head") : !button.textContent?.startsWith("Request")) button.remove();
    for (const name of document.querySelectorAll(".kv dt"))
      if (name.textContent === "Offline store") {
        name.nextElementSibling?.remove();
        name.remove();
      }
    const online = [...document.querySelectorAll("td .badge.success")].find((badge) => badge.textContent === "Online");
    for (const badge of document.querySelectorAll("td .badge"))
      if (["Idle", "Not in work account"].includes(badge.textContent ?? "")) badge.replaceWith(online!.cloneNode(true));
    for (const row of document.querySelectorAll(".t tbody tr")) {
      const cell = (name: string) => row.querySelector(`[data-l="${name}"]`)!;
      if (/^\d+ accounts/.test(cell("Who")?.textContent ?? "")) cell("Who").textContent = "—";
      if (cell("Who")?.textContent === "Unassigned") cell("Use").textContent = cell("Ownership").textContent = "—";
    }
    if (location.hash === "#pc-PC-028") line?.remove();
    // 03-screens.md has the sentence without "Retry.", which the button beside it says.
    for (const words of document.querySelectorAll(".ban.danger b"))
      words.textContent = words.textContent!.replace(" Retry.", "");
    for (const words of document.querySelectorAll(".stack > .ban > span"))
      if (words.textContent?.startsWith("Offline"))
        words.textContent = words.textContent.replace(" (up to 7 days kept on the PC, encrypted)", "");
  });
  return page;
}

async function openProduct(page: Page, scene: string, theme: Theme, viewport = desktop) {
  await page.setViewportSize(viewport);
  await page.emulateMedia({ colorScheme: theme });
  await page.clock.setFixedTime(prototypeNow);
  await page.goto(`/fixtures/${scene}`);
  await holdStill(page);
}

/** A picture can hide a wrong word, so every word is compared too. */
async function expectSameWords(page: Page, prototype: Page, part: string) {
  const words = async (of: Page) =>
    (await of.locator(part).allInnerTexts()).map((text) => text.replace(/\s+/g, " ").trim());
  expect(await words(page)).toEqual(await words(prototype));
}

for (const theme of ["light", "dark"] as const) {
  test.describe(`${theme} view matches the prototype`, () => {
    test("All PCs", async ({ page, browser }) => {
      const prototype = await openPrototypePage(browser, "mon-pcs", { theme });
      await openProduct(page, "pcs", theme);
      await expectEasyToUse(page, "All PCs");
      await expectSamePicture(page, prototype, { page: "main.content", sidebar: ".tree", "top bar": "header.topbar" });
      await expectSameWords(page, prototype, "main.content :is(h1, h2, th, td, .chip, .ban)");
    });

    for (const state of ["loading", "empty", "error"]) {
      test(`All PCs, ${state}`, async ({ page, browser }) => {
        const prototype = await openPrototypePage(browser, "mon-pcs", { theme, state });
        await openProduct(page, `pcs-${state}`, theme);
        await expectSamePicture(page, prototype, { page: "main.content" });
        await expectSameWords(page, prototype, "main.content :is(.empty, .ban)");
      });
    }

    for (const [scene, number] of [
      ["clock", "PC-010"],
      ["offline", "PC-012"],
      ["stopped", "PC-016"],
      ["unassigned", "PC-028"],
      ["waiting", "PC-029"],
    ] as const) {
      test(`One PC, ${scene}`, async ({ page, browser }) => {
        const prototype = await openPrototypePage(browser, `pc-${number}`, { theme });
        await openProduct(page, `pc-${scene}`, theme);
        await expectEasyToUse(page, number);
        await expectSamePart(page, prototype, "head", ".page-head");
        // The other panels of the row come with later milestones, so this one stands first and isn't stretched.
        await prototype.addStyleTag({ content: ".g3{align-items:start}" });
        const health = "section.card:has(h2:text-is('Health'))";
        await expectSamePart(page, prototype, "health", health);
        await expectSameWords(page, prototype, `main.content .page-head, .stack > .ban, ${health}`);
        if (scene !== "stopped") await expectSamePart(page, prototype, "banner", ".stack > .ban");
      });
    }
  });
}

test("a phone shows each PC as a card, and nothing is cut off", async ({ page }) => {
  for (const scene of ["pcs", "pcs-empty", "pc-clock", "pc-unassigned"]) {
    await openProduct(page, scene, "light", phone);
    expect(await page.evaluate(() => document.documentElement.scrollWidth), scene).toBe(phone.width);
    await expectEasyToUse(page, scene);
  }
});
