import { expect, test, type Browser } from "@playwright/test";
import { expectSamePicture, expectSameWords, openPrototype, openScene, type Theme } from "../pictures/compare";
import { expectEasyToUse } from "./easy-to-use";

const desktop = { width: 1280, height: 2100 };
const phone = { width: 360, height: 740 };

/**
 * The prototype without the button for scheduled emails (M28), and with the days of a report in boxes that open the
 * browser's calendar, as every other day in DayDesk. The scorecard has no menu line of its own area there.
 */
async function openPrototypePage(browser: Browser, address: string, theme: Theme, state?: string) {
  const page = await openPrototype(browser, address, { theme, state, viewport: desktop });
  await page.evaluate(() => {
    for (const button of document.querySelectorAll(".empty .btn"))
      if (button.textContent === "Back to normal view") button.remove();
    for (const button of document.querySelectorAll(".page-head .btn"))
      if (button.textContent === "Schedule") button.remove();
    for (const [name, day] of [
      ["From", "2026-12-15"],
      ["To", "2026-12-21"],
    ] as const) {
      const box = document.createElement("input");
      Object.assign(box, { type: "date", className: "inp", value: day });
      document.querySelector(`select[aria-label="${name}"]`)?.replaceWith(box);
    }
  });
  return page;
}

const states = ["loading", "empty", "error"];
const screens = [
  { name: "Standard reports", address: "rep-list", scene: "report-list" },
  { name: "One report", address: "report-attendance", scene: "report", states: ["loading"] },
  { name: "Weekly scorecard", address: "rep-scorecard", scene: "scorecard" },
  { name: "Targets", address: "mon-targets", scene: "targets", sidebar: true },
];

for (const theme of ["light", "dark"] as const) {
  test.describe(`${theme} view matches the prototype`, () => {
    for (const { name, address, scene, sidebar, states: own = states } of screens) {
      test(name, async ({ page, browser }) => {
        const prototype = await openPrototypePage(browser, address, theme);
        await openScene(page, scene, theme, desktop);
        await expectEasyToUse(page, name);
        await expectSamePicture(page, prototype, {
          page: "main.content",
          // The prototype gives reports a menu of their own. Here they stand in the menus of both modules.
          ...(sidebar && { sidebar: ".tree", "top bar": "header.topbar" }),
        });
        await expectSameWords(page, prototype, "main.content :is(h1, h2, th, td, .page-head p, .card p, label, .ts)");
      });

      for (const state of own)
        test(`${name}, ${state}`, async ({ page, browser }) => {
          const prototype = await openPrototypePage(browser, address, theme, state);
          await openScene(page, `${scene}-${state}`, theme, desktop);
          await expectSamePicture(page, prototype, { page: "main.content" });
          await expectSameWords(page, prototype, "main.content :is(.empty, .ban)");
        });
    }

    test("Add a target", async ({ page, browser }) => {
      const prototype = await openPrototypePage(browser, "mon-targets", theme);
      await openScene(page, "targets", theme, desktop);
      for (const one of [page, prototype]) await one.getByRole("button", { name: "Add a target" }).click();
      await expectEasyToUse(page, "Add a target");
      await expectSameWords(page, prototype, ":is(dialog, .ov) :is(h2, label)");
    });
  });
}

test("a phone shows each of them without cutting anything off", async ({ page }) => {
  for (const scene of [
    ...["report-list", "report-list-gone", "report-list-empty", "report", "report-odd", "report-large", "report-empty"],
    ...["scorecard", "scorecard-empty", "targets", "targets-odd", "targets-empty"],
  ]) {
    await openScene(page, scene, "light", phone);
    expect(await page.evaluate(() => document.documentElement.scrollWidth), scene).toBe(phone.width);
    await expectEasyToUse(page, scene);
  }
});
