import { expect, test } from "@playwright/test";
import { expectSamePicture, expectSameWords, openPrototype, openScene } from "../pictures/compare";
import { expectEasyToUse } from "./easy-to-use";

const desktop = { width: 1280, height: 900 };
const phone = { width: 360, height: 740 };
const approver = "40128338";

for (const theme of ["light", "dark"] as const) {
  test.describe(`${theme} view matches the prototype`, () => {
    for (const [scene, person] of [
      ["uninstall", undefined],
      ["uninstall-mine", approver],
    ] as const) {
      test(scene, async ({ page, browser }) => {
        const prototype = await openPrototype(browser, "mon-uninstall", { theme, person, viewport: desktop });
        await openScene(page, scene, theme, desktop);
        await expectEasyToUse(page, scene);
        await expectSamePicture(page, prototype, { page: "main.content" });
        await expectSameWords(page, prototype, "main.content :is(h1, h2, .page-head p, th:not(:last-child), td)");
      });
    }

    for (const [state, words] of [
      ["empty", ".empty"],
      ["loading", ".note"],
    ] as const) {
      test(`uninstall, ${state}`, async ({ page, browser }) => {
        const prototype = await openPrototype(browser, "mon-uninstall", { theme, state, viewport: desktop });
        await openScene(page, `uninstall-${state}`, theme, desktop);
        // The way back out of the prototype's own demo.
        await prototype.evaluate(() => document.querySelector(".empty .btn")?.remove());
        await expectSameWords(page, prototype, `main.content :is(h1, ${words})`);
      });
    }

    test("Approve uninstall", async ({ page, browser }) => {
      const prototype = await openPrototype(browser, "mon-uninstall", { theme, person: approver, viewport: desktop });
      await openScene(page, "uninstall-mine", theme, desktop);
      for (const one of [prototype, page]) await one.getByRole("button", { name: "Approve with code" }).click();
      await expectEasyToUse(page, "Approve uninstall");
      await expectSameWords(page, prototype, ":is(dialog, [role=dialog]) :is(h2, p, label)");
    });
  });
}

test("on a phone nothing is cut off, and every way that a request can end has its words", async ({ page }) => {
  for (const scene of ["uninstall", "uninstall-mine", "uninstall-odd", "uninstall-empty", "uninstall-error"]) {
    await openScene(page, scene, "light", phone);
    expect(await page.evaluate(() => document.documentElement.scrollWidth), scene).toBe(phone.width);
    await expectEasyToUse(page, scene);
  }
  await openScene(page, "uninstall-odd", "dark", desktop);
  await expectEasyToUse(page, "uninstall-odd, dark");
  await expect(page.getByText("You can see attempts only.")).toBeVisible();
  await expect(page.getByRole("row", { name: /UN-13/ })).toContainText("Not approved (not answered in time)");
});
