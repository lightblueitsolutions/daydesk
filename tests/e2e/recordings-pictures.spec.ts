import { expect, test, type Browser } from "@playwright/test";
import { expectSamePicture, expectSameWords, openPrototype, openScene, type Theme } from "../pictures/compare";
import { expectEasyToUse } from "./easy-to-use";

const desktop = { width: 1280, height: 900 };
const phone = { width: 360, height: 740 };

/** The prototype without Export (M28) and the way to the rules (M13), and with the rule's name left out as long as there are no rules. */
async function openPrototypePage(browser: Browser, options: { theme: Theme; state?: string }) {
  const page = await openPrototype(browser, "mon-recordings", { ...options, viewport: desktop });
  await page.evaluate(() => {
    for (const button of document.querySelectorAll(".t .btn.icon, .empty .btn")) button.remove();
    for (const cell of document.querySelectorAll('.t td[data-l="Why"]'))
      cell.textContent = cell.textContent!.replace(/^Rule: .*/, "Rule");
  });
  return page;
}

for (const theme of ["light", "dark"] as const) {
  test.describe(`${theme} view matches the prototype`, () => {
    test("Recordings", async ({ page, browser }) => {
      const prototype = await openPrototypePage(browser, { theme });
      await openScene(page, "recordings", theme, desktop);
      await expectEasyToUse(page, "Recordings");
      await expectSamePicture(page, prototype, { page: "main.content", sidebar: ".tree", "top bar": "header.topbar" });
      await expectSameWords(page, prototype, "main.content :is(h1, h2, .page-head p, th:not(:last-child), td)");
    });

    for (const [state, words] of [
      ["empty", ".empty"],
      ["loading", ".note"],
    ] as const) {
      test(`Recordings, ${state}`, async ({ page, browser }) => {
        const prototype = await openPrototypePage(browser, { theme, state });
        await openScene(page, `recordings-${state}`, theme, desktop);
        await expectSameWords(page, prototype, `main.content :is(h1, ${words})`);
      });
    }

    test("Recordings, for a role without the right", async ({ page, browser }) => {
      const prototype = await openPrototype(browser, "mon-recordings", {
        theme,
        person: "40128338",
        viewport: desktop,
      });
      await prototype.evaluate("S.sens = {}; rerender()");
      await openScene(page, "recordings-right", theme, desktop);
      await expectSamePicture(page, prototype, { page: "main.content" });
      await expectSameWords(page, prototype, "main.content :is(h1, .empty)");
    });
  });
}

test("a phone shows the clips as one list, and nothing is cut off", async ({ page }) => {
  for (const scene of ["recordings", "recordings-odd", "recordings-empty", "recordings-error", "recordings-right"]) {
    await openScene(page, scene, "light", phone);
    expect(await page.evaluate(() => document.documentElement.scrollWidth), scene).toBe(phone.width);
    await expectEasyToUse(page, scene);
  }
});

test("one that is being made or that failed says so in the place of Play", async ({ page }) => {
  await openScene(page, "recordings-odd", "light", desktop);
  await expectEasyToUse(page, "Recordings, odd");
  await expect(page.getByRole("row", { name: /REC-306/ })).toContainText("Recording now");
  await expect(page.getByRole("row", { name: /REC-305/ })).toContainText("Recording failed: PC went offline.");
  await expect(page.getByRole("row", { name: /REC-304/ })).toContainText("Recording failed.");
  await expect(page.getByRole("button", { name: "Play" })).toHaveCount(3);
  await expect(page.getByText("1 to 50 of 54")).toBeVisible();
});
