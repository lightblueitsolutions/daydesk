import { expect, test } from "@playwright/test";
import { expectSamePicture, expectSameWords, openPrototype, openScene } from "../pictures/compare";
import { expectEasyToUse } from "./easy-to-use";

const desktop = { width: 1280, height: 900 };
const phone = { width: 360, height: 740 };
const whole = { page: "main.content", sidebar: ".tree", "top bar": "header.topbar" };

for (const theme of ["light", "dark"] as const) {
  test.describe(`${theme} view matches the prototype`, () => {
    test("Screen text", async ({ page, browser }) => {
      const prototype = await openPrototype(browser, "mon-ocr", { theme, viewport: desktop });
      // Its badge for the sensitive right stands on no other page of the product.
      await prototype.evaluate(() => document.querySelector(".page-head .row")!.replaceChildren());
      await openScene(page, "screen-text", theme, desktop);
      await expectEasyToUse(page, "Screen text");
      await expectSamePicture(page, prototype, whole);
      await expectSameWords(page, prototype, "main.content :is(h1, h2, .page-head p, .stack > .row, th, td, td b)");
    });

    test("Screen text, for a role without the right", async ({ page, browser }) => {
      const prototype = await openPrototype(browser, "mon-ocr", { theme, person: "40128338", viewport: desktop });
      await prototype.evaluate("S.sens = {}; rerender()");
      await openScene(page, "screen-text-right", theme, desktop);
      await expectSamePicture(page, prototype, { page: "main.content" });
      await expectSameWords(page, prototype, "main.content :is(h1, .empty)");
    });

    test("Print jobs", async ({ page, browser }) => {
      const prototype = await openPrototype(browser, "mon-print", { theme, viewport: desktop });
      await openScene(page, "prints", theme, desktop);
      await expectEasyToUse(page, "Print jobs");
      await expectSamePicture(page, prototype, whole);
      await expectSameWords(page, prototype, "main.content :is(h1, h2, .page-head p, th, td)");
    });

    test("Print jobs, without the right to page images", async ({ page, browser }) => {
      const prototype = await openPrototype(browser, "mon-print", { theme, person: "40128338", viewport: desktop });
      await prototype.evaluate("S.sens = {}; rerender()");
      await openScene(page, "prints-locked", theme, desktop);
      await expectSamePicture(page, prototype, { page: "main.content" });
      await expectSameWords(page, prototype, "main.content :is(h1, h2, .page-head p, th, td)");
    });

    for (const [address, scene, state, words] of [
      ["mon-ocr", "screen-text", "empty", ".empty"],
      ["mon-print", "prints", "empty", ".empty"],
      ["mon-print", "prints", "loading", ".note"],
    ] as const)
      test(`${scene}, ${state}`, async ({ page, browser }) => {
        const prototype = await openPrototype(browser, address, { theme, state, viewport: desktop });
        // The way out of the prototype's own switch for its states.
        await prototype.evaluate(() => document.querySelector(".empty .btn")?.remove());
        await openScene(page, `${scene}-${state}`, theme, desktop);
        await expectSameWords(page, prototype, `main.content :is(h1, ${words})`);
      });
  });
}

test("on a phone nothing is cut off, and everything can be pressed", async ({ page }) => {
  for (const scene of [
    "screen-text",
    "screen-text-odd",
    "screen-text-some",
    "screen-text-empty",
    "screen-text-right",
    "prints",
    "prints-odd",
    "prints-empty",
    "prints-error",
    "prints-locked",
  ]) {
    await openScene(page, scene, "light", phone);
    expect(await page.evaluate(() => document.documentElement.scrollWidth), scene).toBe(phone.width);
    await expectEasyToUse(page, scene);
  }
});

test("what the prototype doesn't show: more than fits on a page, and images that aren't there", async ({ page }) => {
  await openScene(page, "screen-text-odd", "light", desktop);
  await expectEasyToUse(page, "Screen text, odd");
  await expect(page.getByText("The newest 500")).toBeVisible();
  await expect(page.getByText("1 to 50 of 500")).toBeVisible();
  await expect(page.getByRole("row", { name: /PC-023/ }).locator("b")).toHaveText("Shipping · BILL");
  await openScene(page, "screen-text-some", "light", desktop);
  await expect(page.getByText(/^Looked back to 20 Dec 16:00 only/)).toBeVisible();
  await openScene(page, "prints-odd", "light", desktop);
  await expectEasyToUse(page, "Print jobs, odd");
  await expect(page.getByRole("row", { name: /22 Dec 11:39|11:39/ })).toContainText("Not sent by the PC yet.");
  await expect(page.getByRole("row", { name: /PC-016/ })).toContainText("Deleted after 1 year.");
});
