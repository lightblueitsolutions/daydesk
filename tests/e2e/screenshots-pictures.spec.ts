import { expect, test, type Browser, type Page } from "./test";
import {
  expectSamePart,
  expectSamePicture,
  expectSameWords,
  openPrototype,
  openScene,
  type Theme,
} from "../pictures/compare";
import { expectEasyToUse } from "./easy-to-use";
import { expectOneList } from "./phone";
import { menuParts } from "./menu";

const desktop = { width: 1280, height: 1100 };
const phone = { width: 360, height: 740 };

/** The prototype without the buttons of an empty page. */
async function openPrototypePage(browser: Browser, options: { theme: Theme; state?: string; person?: string }) {
  const page = await openPrototype(browser, "mon-shots", { ...options, viewport: desktop });
  await page.evaluate(() => {
    for (const button of document.querySelectorAll(".empty .btn")) button.remove();
  });
  return page;
}
/** The prototype draws its screenshots, and the product has real ones, so what is on them isn't compared. */
const withoutPictures = (pages: Page[]) =>
  Promise.all(pages.map((page) => page.addStyleTag({ content: ".sh-body>*{visibility:hidden}" })));

for (const theme of ["light", "dark"] as const) {
  test.describe(`${theme} view matches the prototype`, () => {
    test("Screenshots", async ({ page, browser }) => {
      const prototype = await openPrototypePage(browser, { theme });
      await openScene(page, "shots", theme, desktop);
      await expectEasyToUse(page, "Screenshots");
      await withoutPictures([page, prototype]);
      await expectSamePicture(page, prototype, { page: "main.content", ...menuParts, "top bar": "header.topbar" });
      await expectSameWords(
        page,
        prototype,
        "main.content :is(h1, h2, .page-head p, .btn, .hours, .axis, .muted, .shot)",
      );
    });

    test("Export screenshots", async ({ page, browser }) => {
      const prototype = await openPrototypePage(browser, { theme });
      await openScene(page, "shots", theme, desktop);
      await prototype.locator('.page-head [data-act="export-media"]').click();
      await page.locator(".page-head").getByRole("button", { name: "Export" }).click();
      await expectEasyToUse(page, "Export screenshots");
      await expectSamePart(page, prototype, "pop-up", ".ov.on .box");
    });

    for (const [state, words] of [
      ["empty", ".empty"],
      ["loading", ".note"],
    ] as const) {
      test(`Screenshots, ${state}`, async ({ page, browser }) => {
        const prototype = await openPrototypePage(browser, { theme, state });
        // The prototype leaves out the description while it loads or fails.
        await openScene(page, `shots-${state}`, theme, desktop);
        await expectSameWords(page, prototype, `main.content :is(h1, ${words})`);
      });
    }

    test("Screenshots, for a role without the right", async ({ page, browser }) => {
      // In the prototype every role that can have the right has it.
      const prototype = await openPrototype(browser, "mon-shots", { theme, person: "40128338", viewport: desktop });
      await prototype.evaluate("S.sens = {}; rerender()");
      await openScene(page, "shots-right", theme, desktop);
      await expectEasyToUse(page, "Right missing");
      await expectSamePicture(page, prototype, { page: "main.content" });
      await expectSameWords(page, prototype, "main.content :is(h1, .empty)");
    });
  });
}

test("a phone shows one picture under the other, and nothing is cut off", async ({ page }) => {
  for (const scene of ["shots", "shots-odd", "shots-off", "shots-empty", "shots-error", "shots-right"]) {
    await openScene(page, scene, "light", phone);
    expect(await page.evaluate(() => document.documentElement.scrollWidth), scene).toBe(phone.width);
    if (scene === "shots") await expectOneList(page.locator(".shots > *"));
    await expectEasyToUse(page, scene);
  }
});
