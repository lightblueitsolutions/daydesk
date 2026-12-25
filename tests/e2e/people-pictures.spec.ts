import { expect, test, type Browser } from "./test";
import {
  expectSamePart,
  expectSamePicture,
  expectSameWords,
  openPrototype,
  openScene,
  type Theme,
} from "../pictures/compare";
import { expectEasyToUse } from "./easy-to-use";
import { menuParts } from "./menu";

const desktop = { width: 1280, height: 1500 };
const phone = { width: 360, height: 740 };

/** The prototype without the way out of its own demo, with every device online, and with the marks of alerts at their times. */
async function openPrototypePage(browser: Browser, address: string, options: { theme: Theme; state?: string }) {
  const page = await openPrototype(browser, address, { ...options, viewport: desktop });
  await page.evaluate(() => {
    for (const button of document.querySelectorAll(".empty .btn"))
      if (button.textContent === "Back to normal view") button.remove();
    // It puts each of them 20 minutes after the start of the day. The bar goes from 07:00 to 23:00.
    const alerts = ["09:52", "14:31"].map((time) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3)));
    document.querySelectorAll<HTMLElement>(".sbar .pin").forEach((pin, place) => {
      pin.style.left = `${((alerts[place]! - 420) / 960) * 100}%`;
    });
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
      await expectSamePicture(page, prototype, { page: "main.content", ...menuParts, "top bar": "header.topbar" });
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
      await expectSamePicture(page, prototype, { page: "main.content", ...menuParts, "top bar": "header.topbar" });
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
        await expectSameWords(page, prototype, "main.content .ch a");
        await expect(page.locator(".sbar .pin")).toHaveCount(await prototype.locator(".sbar .pin").count());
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
  await openScene(page, "person", "light", phone);
  await expect(page.locator(".note.marks")).toHaveText("Alerts: 09:52 Late login, 14:31 Unproductive apps");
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
