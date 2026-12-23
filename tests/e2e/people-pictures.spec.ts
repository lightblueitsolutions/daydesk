import { expect, test, type Browser } from "@playwright/test";
import {
  expectSamePart,
  expectSamePicture,
  expectSameWords,
  openPrototype,
  openScene,
  type Theme,
} from "../pictures/compare";
import { expectEasyToUse } from "./easy-to-use";

const desktop = { width: 1280, height: 1500 };
const phone = { width: 360, height: 740 };

/**
 * The prototype without what later milestones add: downloads, the links to other screens, the marks of
 * alerts on the bar, the limit of Private time, and that a PC is idle.
 */
async function openPrototypePage(browser: Browser, address: string, options: { theme: Theme; state?: string }) {
  const page = await openPrototype(browser, address, { ...options, viewport: desktop });
  await page.evaluate(() => {
    for (const extra of document.querySelectorAll(".page-head .btn, .empty .btn, .ch a, .sbar .pin"))
      if (!["Custom", "Screenshots"].includes(extra.textContent!)) extra.remove();
    for (const note of document.querySelectorAll(".kpi .small"))
      if (note.textContent?.startsWith("limit")) note.textContent = "";
    for (const badge of document.querySelectorAll(".li .badge.warning"))
      badge.outerHTML = '<span class="badge success"><i class="mk success"></i>Online</span>';
    // 03-screens.md has the sentence without "Retry.", which the button beside it says.
    for (const words of document.querySelectorAll(".ban.danger b"))
      words.textContent = words.textContent!.replace(" Retry.", "");
  });
  return page;
}

for (const theme of ["light", "dark"] as const) {
  test.describe(`${theme} view matches the prototype`, () => {
    test("People", async ({ page, browser }) => {
      const prototype = await openPrototypePage(browser, "mon-people", { theme });
      await openScene(page, "people", theme, desktop);
      await expectEasyToUse(page, "People");
      await expectSamePicture(page, prototype, { page: "main.content", sidebar: ".tree", "top bar": "header.topbar" });
      await expectSameWords(page, prototype, "main.content :is(h1, h2, th, td, .ban)");
    });

    for (const state of ["loading", "empty", "error"]) {
      test(`People, ${state}`, async ({ page, browser }) => {
        const prototype = await openPrototypePage(browser, "mon-people", { theme, state });
        await openScene(page, `people-${state}`, theme, desktop);
        await expectSamePicture(page, prototype, { page: "main.content" });
        await expectSameWords(page, prototype, "main.content :is(.empty, .ban)");
      });
    }

    test("Typing and mouse", async ({ page, browser }) => {
      const prototype = await openPrototypePage(browser, "mon-input", { theme });
      await openScene(page, "typing", theme, desktop);
      await expectEasyToUse(page, "Typing and mouse");
      await expectSamePicture(page, prototype, { page: "main.content", sidebar: ".tree", "top bar": "header.topbar" });
      await expectSameWords(page, prototype, "main.content :is(h1, h2, th, td, .page-head, .hrow)");
    });

    for (const state of ["loading", "empty", "error"]) {
      test(`Typing and mouse, ${state}`, async ({ page, browser }) => {
        const prototype = await openPrototypePage(browser, "mon-input", { theme, state });
        await openScene(page, `typing-${state}`, theme, desktop);
        await expectSamePicture(page, prototype, { page: "main.content" });
        await expectSameWords(page, prototype, "main.content :is(.empty, .ban)");
      });
    }

    for (const [scene, number] of [
      ["person", "40128634"],
      ["person-offline", "40128782"],
    ] as const) {
      test(`One person's day, ${scene}`, async ({ page, browser }) => {
        const prototype = await openPrototypePage(browser, `person-${number}`, { theme });
        await openScene(page, scene, theme, desktop);
        await expectEasyToUse(page, scene);
        const words =
          "main.content :is(h1, h2, th, td, .page-head p, .overline, .kpi, .axis, .legend, .li, .kv, .empty)";
        await expectSamePicture(page, prototype, { page: "main.content", "top bar": "header.topbar" });
        await expectSameWords(page, prototype, words);
        for (const tab of ["Keyboard", "Mouse"]) {
          for (const one of [page, prototype]) await one.getByRole("tab", { name: tab }).click();
          await expectSamePart(page, prototype, tab, ".stack > .card");
          await expectSameWords(page, prototype, ".stack > .card p");
        }
      });
    }
  });
}

test("a phone shows each person as a card, and nothing is cut off", async ({ page }) => {
  for (const scene of [
    "people",
    "people-empty",
    "person",
    "person-offline",
    "typing",
    "typing-mouse-only",
    "typing-empty",
  ]) {
    await openScene(page, scene, "light", phone);
    expect(await page.evaluate(() => document.documentElement.scrollWidth), scene).toBe(phone.width);
    await expectEasyToUse(page, scene);
    const cut = await page
      .locator("td.wrap")
      .evaluateAll((cells) =>
        cells.filter((cell) => cell.scrollWidth > cell.clientWidth).map((cell) => cell.textContent),
      );
    expect(cut, scene).toEqual([]);
  }
});
