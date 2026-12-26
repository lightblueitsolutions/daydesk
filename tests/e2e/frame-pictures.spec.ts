import { expect, test, type Page } from "./test";
import {
  expectSamePart,
  expectSamePicture,
  expectSameWords,
  holdStill,
  openPrototype,
  prototypeNow,
  type Theme,
} from "../pictures/compare";
import { menuParts } from "./menu";

// Tall enough to show the whole menu.
const tall = { width: 1280, height: 1700 };
const frame = { ...menuParts, "top bar": "header.topbar", page: "main.content" };

async function openProduct(page: Page, address: string, theme: Theme) {
  await page.emulateMedia({ colorScheme: theme });
  await page.clock.setFixedTime(prototypeNow);
  await page.goto(address);
  await holdStill(page);
}

for (const theme of ["light", "dark"] as const) {
  test.describe(`${theme} view matches the prototype`, () => {
    test("Monitor, and Page not found inside it", async ({ page, browser }) => {
      const prototype = await openPrototype(browser, "no-such-page", { theme, viewport: tall });
      await page.setViewportSize(tall);
      await openProduct(page, "/fixtures/not-found", theme);
      await expectSamePicture(page, prototype, { ...frame, banner: ".ban.topban" });
      await expectSameWords(page, prototype, ".m-bar :is(a, button), .m-pages :is(a, .m-head, .m-title)");
    });

    test("Settings, with a table", async ({ page, browser }) => {
      const prototype = await openPrototype(browser, "set-teams", { theme });
      await openProduct(page, "/fixtures/teams", theme);
      await expectSamePicture(page, prototype, frame);
    });

    test("Work", async ({ page, browser }) => {
      const prototype = await openPrototype(browser, "work-home", { theme, viewport: tall });
      await page.setViewportSize(tall);
      await openProduct(page, "/fixtures/work", theme);
      await expectSamePicture(page, prototype, { ...menuParts, "top bar": "header.topbar" });
      await expectSameWords(page, prototype, ".m-bar :is(a, button), .m-pages :is(a, .m-head, .m-title)");
    });

    test("the menu with icons only", async ({ page, browser }) => {
      const prototype = await openPrototype(browser, "set-teams", { theme });
      await openProduct(page, "/fixtures/teams", theme);
      for (const side of [page, prototype]) await side.getByRole("button", { name: "Show icons only" }).click();
      await page.mouse.move(700, 400);
      await prototype.mouse.move(700, 400);
      await expectSamePicture(page, prototype, frame);
    });

    test("a pop-up with a form", async ({ page, browser }) => {
      const prototype = await openPrototype(browser, "set-teams", { theme });
      await openProduct(page, "/fixtures/teams", theme);
      for (const side of [page, prototype]) {
        await side.getByRole("button", { name: "New team" }).click();
        await expect(side.locator(".ov .box input").first()).toBeFocused();
      }
      await expectSamePicture(page, prototype, { "pop-up": ".ov .box", screen: ".shell" });
    });

    test("the side panel", async ({ page, browser }) => {
      const prototype = await openPrototype(browser, "no-such-page", { theme });
      await openProduct(page, "/fixtures/not-found", theme);
      for (const side of [page, prototype]) await side.getByRole("button", { name: "Notifications" }).click();
      await expect(prototype.locator(".drawer.on")).toBeVisible();
      await expectSamePicture(page, prototype, { panel: ".drawer.on" });
    });

    for (const state of ["loading", "empty", "error"]) {
      test(`the ${state} state`, async ({ page, browser }) => {
        const prototype = await openPrototype(browser, "set-locations", { theme, state });
        await openProduct(page, `/fixtures/${state}`, theme);
        await expectSamePicture(page, prototype, { page: "main.content" });
      });
    }
  });
}

test("the phone view matches the prototype apart from bigger tap sizes", async ({ page, browser }) => {
  const viewport = { width: 360, height: 740 };
  const prototype = await openPrototype(browser, "set-teams", { theme: "light", viewport });
  await page.setViewportSize(viewport);
  await openProduct(page, "/fixtures/teams", "light");
  await expectSamePart(page, prototype, "table", "main.content .card table");
  for (const side of [page, prototype]) await side.getByRole("button", { name: "Open menu" }).click();
  await expect(page.locator(".m-head b")).toHaveText("Settings");
  await expectSamePart(page, prototype, "areas", ".m-bar");
  await expectSamePart(page, prototype, "a page in the menu", ".m-page");
  await expectSameWords(page, prototype, ".m-bar :is(a, button), .m-pages :is(a, .m-head, .m-title)");
});
