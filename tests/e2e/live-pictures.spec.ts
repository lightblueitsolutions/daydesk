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

const openWall = (browser: Browser, options: { theme: Theme; state?: string; person?: string; viewport?: object }) =>
  openPrototype(browser, "mon-live", { viewport: desktop, ...options } as Parameters<typeof openPrototype>[2]);
/** The prototype draws its screenshots, and the product has real ones, so what is on them isn't compared. */
const withoutPictures = (pages: Page[]) =>
  Promise.all(
    pages.map((page) =>
      page.addStyleTag({ content: ".sh-body>*,.stage .cursor,.stage .sh-bar span{visibility:hidden}" }),
    ),
  );
/** The window as the prototype has it, without its demo buttons and with nothing moving. */
async function openWindow(prototype: Page, what: string) {
  await prototype.evaluate(`${what}; clearInterval(LIVE.h)`);
  await prototype.evaluate(() => {
    for (const demo of document.querySelectorAll('[title="Prototype only"], #toast, #live-ask[hidden]')) demo.remove();
    for (const time of document.querySelectorAll(".fts")) time.textContent = "Screenshot 11:40:07";
  });
}

for (const theme of ["light", "dark"] as const) {
  test.describe(`${theme} view matches the prototype`, () => {
    test("Live view", async ({ page, browser }) => {
      const prototype = await openWall(browser, { theme });
      await openScene(page, "live", theme, desktop);
      await expectEasyToUse(page, "Live view");
      await withoutPictures([page, prototype]);
      await expectSamePicture(page, prototype, { page: "main.content", ...menuParts, "top bar": "header.topbar" });
      await expectSameWords(page, prototype, "main.content :is(h1, .page-head p, .tag, .btn, .chip, .tile, .legend)");
    });

    for (const [state, words] of [
      ["empty", ".empty"],
      ["loading", ".note"],
      ["error", ".ban b"],
    ] as const) {
      test(`Live view, ${state}`, async ({ page, browser }) => {
        const prototype = await openWall(browser, { theme, state });
        // The "Retry." of the prototype is a button (03-screens.md).
        await prototype.evaluate(() => {
          const text = document.querySelector("main .ban b");
          if (text) text.textContent = text.textContent!.replace(" Retry.", "");
        });
        await openScene(page, `live-${state}`, theme, desktop);
        await expectEasyToUse(page, state);
        await expectSameWords(page, prototype, `main.content :is(h1, ${words})`);
      });
    }

    test("Live view, for a role without the right", async ({ page, browser }) => {
      const prototype = await openWall(browser, { theme, person: "40128338" });
      await prototype.evaluate("S.sens = {}; rerender()");
      await openScene(page, "live-right", theme, desktop);
      await expectSamePicture(page, prototype, { page: "main.content" });
      await expectSameWords(page, prototype, "main.content :is(h1, .page-head p, .empty)");
    });

    for (const [scene, what] of [
      ["live-one", "LIVE.start(['DEV-002'])"],
      ["live-failed", "LIVE.start(['DEV-002']); LIVE.fallback = true; LIVE.draw()"],
      ["live-screens", "LIVE.start(['DEV-002']); LIVE.screen = 'all'; LIVE.draw()"],
    ] as const) {
      test(`the window: ${scene}`, async ({ page, browser }) => {
        const prototype = await openWall(browser, { theme });
        await openWindow(prototype, what);
        await openScene(page, scene, theme, desktop);
        await expectEasyToUse(page, scene);
        await withoutPictures([page, prototype]);
        await expectSamePart(page, prototype, scene, ".ov.on .box");
        await expectSameWords(page, prototype, ".ov.on :is(.bh b, .bh .muted, .row, .note, .fall, .fts, .btn)");
      });
    }

    test("the window with 4 devices, and the question at 4:30", async ({ page, browser }) => {
      const prototype = await openWall(browser, { theme });
      await openWindow(prototype, "LIVE.start(['DEV-001', 'DEV-002', 'DEV-003', 'DEV-004'])");
      await openScene(page, "live-four", theme, desktop);
      await expectEasyToUse(page, "4 devices");
      await withoutPictures([page, prototype]);
      // The last one went offline, so it has no time.
      await prototype.evaluate(() => [...document.querySelectorAll(".fts")].at(-1)!.remove());
      await expectSamePart(page, prototype, "4 devices", ".ov.on .box");
      await expectSameWords(page, prototype, ".ov.on :is(.bh b, .bh .muted, .stage .row, .note, .fts, .btn)");

      await openWindow(prototype, "LIVE.stop(); LIVE.grid = ['DEV-001']; LIVE.start(['DEV-001']); LIVE.ask()");
      await openScene(page, "live-asks", theme, desktop);
      await expectEasyToUse(page, "The question");
      await expectSameWords(page, prototype, ".ov.on .ban");
      await expect(page.locator("dialog").getByText("04:32")).toBeVisible();
      await expect(page.getByRole("button", { name: "Stop recording" })).toBeVisible();
      await expect(page.getByRole("button", { name: "Back to 4 screens" })).toBeVisible();
    });
  });
}

test("a phone shows one tile under the other, and nothing is cut off", async ({ page }) => {
  for (const scene of ["", "-odd", "-empty", "-error", "-right", "-one", "-failed", "-asks", "-screens", "-four"]) {
    await openScene(page, `live${scene}`, "light", phone);
    expect(await page.evaluate(() => document.documentElement.scrollWidth), scene).toBe(phone.width);
    const box = page.locator("dialog .box");
    if (await box.count()) expect(await box.evaluate((one) => one.scrollWidth <= one.clientWidth), scene).toBe(true);
    if (!scene) await expectOneList(page.locator(".wall > *"));
    if (scene === "-four") await expectOneList(page.locator(".stage4 > *"));
    await expectEasyToUse(page, scene);
  }
});

test("a tile that can't be opened says why", async ({ page }) => {
  await openScene(page, "live-odd", "light", desktop);
  const tile = (number: string) => page.getByTitle(`Watch ${number} live`);
  await expect(tile("DEV-001")).toContainText("No screenshot yet");
  await expect(tile("DEV-001")).toBeEnabled();
  await expect(tile("DEV-002")).toContainText("Can't be watched right now");
  await expect(tile("DEV-002")).toBeDisabled();
  await expect(tile("DEV-004")).toContainText("Not monitored");
  await expect(tile("DEV-004")).toBeDisabled();
  await expect(tile("DEV-012")).toContainText("Offline");
  await expect(tile("DEV-012")).toBeDisabled();
  await expect(page.getByText("25 of 25 open in your company")).toBeVisible();
  await expect(page.getByText("1 to 48 of 60")).toBeVisible();
});
