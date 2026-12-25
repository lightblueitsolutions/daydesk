import { expect, test, type Browser, type Page } from "./test";
import {
  expectSamePart,
  expectSamePicture,
  holdStill,
  openPrototype,
  prototypeNow,
  type Theme,
} from "../pictures/compare";
import { expectEasyToUse } from "./easy-to-use";
import { menuParts } from "./menu";

const sizes = { desktop: { width: 1280, height: 800 }, phone: { width: 360, height: 1500 } };
type Size = keyof typeof sizes;

async function openProduct(page: Page, scene: string, theme: Theme, size: Size) {
  await page.setViewportSize(sizes[size]);
  await page.emulateMedia({ colorScheme: theme });
  await page.clock.setFixedTime(prototypeNow);
  await page.goto(`/fixtures/${scene}`);
  await holdStill(page);
}

/** The lock screen's own button is a way around the prototype, not a part of the page (03-screens.md, S51). */
async function openPrototypePage(browser: Browser, address: string, theme: Theme, size: Size) {
  const page = await openPrototype(browser, address, { theme, viewport: sizes[size] });
  await page.evaluate(() => document.querySelector('[data-go="demo-lock"]')?.remove());
  return page;
}

/**
 * A phone's top bar, pop-ups and taller buttons are the product's own (frame.spec.ts), so there only the parts without
 * them are compared, each by itself.
 */
async function expectSame(page: Page, prototype: Page, size: Size, parts: string[]) {
  expect(await words(page, "main.content")).toEqual(await words(prototype, "main.content"));
  if (size === "desktop")
    await expectSamePicture(page, prototype, { page: "main.content", "top bar": "header.topbar", ...menuParts });
  else for (const part of parts) await expectSamePart(page, prototype, part, `main.content ${part}`);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(sizes[size].width);
}

const words = async (page: Page, part: string) =>
  (await page.locator(part).allInnerTexts()).map((text) => text.replace(/\s+/g, " ").trim());

for (const theme of ["light", "dark"] as const)
  for (const size of ["desktop", "phone"] as const)
    test.describe(`${theme}, ${size}`, () => {
      test("Subscription matches the prototype", async ({ page, browser }) => {
        const prototype = await openPrototypePage(browser, "set-subscription", theme, size);
        await openProduct(page, "subscription", theme, size);
        await expectSame(page, prototype, size, [".stack"]);
        await expectEasyToUse(page, "Subscription");
      });

      for (const state of ["off", "on"]) {
        test(`Support Access, ${state}, matches the prototype`, async ({ page, browser }) => {
          const prototype = await openPrototypePage(browser, "set-support", theme, size);
          if (state === "on") {
            await prototype.locator('[data-act="support"]').evaluate((box: HTMLInputElement) => box.click());
            await prototype.evaluate(() => document.querySelector(".toast")?.remove());
          }
          await openProduct(page, state === "on" ? "support-on" : "support", theme, size);
          // On a phone the product's switch has more room around it for a thumb, so the longer sentence takes a line more.
          await expectSame(page, prototype, size, state === "on" ? [".page-head"] : [".page-head", ".card"]);
          await expectEasyToUse(page, "Support Access");
        });
      }
    });

for (const theme of ["light", "dark"] as const)
  test(`the Request seats pop-up matches the prototype, ${theme}`, async ({ page, browser }) => {
    const prototype = await openPrototypePage(browser, "set-subscription", theme, "desktop");
    await openProduct(page, "subscription", theme, "desktop");
    for (const one of [page, prototype]) await one.getByRole("button", { name: "Request seats" }).click();
    // The sample asks for 3. The product starts with as many as are waiting.
    await prototype.locator('[name="pcs"]').fill("1");
    await page.evaluate(() => (document.activeElement as HTMLElement).blur());
    await prototype.evaluate(() => (document.activeElement as HTMLElement).blur());
    await expectSamePart(page, prototype, "pop-up", ".ov.on .box");
  });
