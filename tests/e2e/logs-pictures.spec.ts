import { expect, test } from "@playwright/test";
import { expectSamePicture, expectSameWords, openPrototype, openScene } from "../pictures/compare";
import { expectEasyToUse } from "./easy-to-use";

const desktop = { width: 1280, height: 900 };
const tall = { width: 1280, height: 1600 };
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

    for (const [tab, scene] of [
      ["usb", "devices"],
      ["scans", "devices-scans"],
      ["clip", "devices-clipboard-off"],
      ["clip", "devices-clipboard"],
    ] as const)
      test(`Scans, USB and clipboard: ${scene}`, async ({ page, browser }) => {
        const prototype = await openPrototype(browser, "mon-devices", { theme, viewport: desktop });
        await prototype.evaluate(`S.cfg.clipboard = ${scene === "devices-clipboard"}; rerender()`);
        await prototype.locator(`main .tabs button[data-v="${tab}"]`).click();
        await openScene(page, scene, theme, desktop);
        await expectEasyToUse(page, scene);
        await expectSamePicture(page, prototype, whole);
        await expectSameWords(page, prototype, "main.content :is(h1, h2, .page-head p, .tabs button, th, td, .empty)");
      });

    for (const [address, scene, on] of [
      ["mon-network", "network", false],
      ["mon-location", "snapshots", true],
      ["mon-location", "snapshots-off", false],
      ["mon-signins", "sign-ins", false],
    ] as const)
      test(`${address}: ${scene}`, async ({ page, browser }) => {
        const prototype = await openPrototype(browser, address, { theme, viewport: tall });
        await prototype.evaluate(`S.cfg.location = ${on}; rerender()`);
        // While it is off the prototype shows an example. 03-screens.md asks for the way to the switch instead.
        await prototype.evaluate(() => {
          const example = document.querySelector("main .empty .small");
          if (!example) return;
          document.querySelector("main .empty")!.closest(".card")!.nextElementSibling!.remove();
          example.outerHTML = '<a class="btn sm">Open company settings</a>';
        });
        await openScene(page, scene, theme, tall);
        await expectEasyToUse(page, scene);
        await expectSamePicture(page, prototype, whole);
        await expectSameWords(page, prototype, "main.content :is(h1, h2, .page-head p, th, td, .empty)");
      });

    for (const [address, scene, state, words] of [
      ["mon-ocr", "screen-text", "empty", ".empty"],
      ["mon-print", "prints", "empty", ".empty"],
      ["mon-print", "prints", "loading", ".note"],
      ["mon-devices", "devices", "empty", ".empty"],
      ["mon-devices", "devices", "loading", ".note"],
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
    "devices",
    "devices-scans-odd",
    "devices-clipboard-off",
    "devices-clipboard-odd",
    "devices-clipboard-locked",
    "devices-empty",
    "devices-error",
    "network",
    "network-odd",
    "network-empty",
    "snapshots",
    "snapshots-off-again",
    "snapshots-empty",
    "sign-ins",
    "sign-ins-odd",
    "sign-ins-empty",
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
  await expect(page.getByRole("row", { name: /PC-016/ })).toContainText("Deleted under your retention setting.");
});

test("what the prototype doesn't show: logs that go on after a switch was turned off, and what isn't known", async ({
  page,
}) => {
  await openScene(page, "devices-clipboard-odd", "light", desktop);
  await expect(page.getByText("Clipboard logging is switched off for the company.")).toBeVisible();
  await expect(page.getByText("1 to 50 of 1000")).toBeVisible();
  await expect(page.getByRole("row", { name: /PC-023/ })).toContainText("—");
  await openScene(page, "devices-clipboard-locked", "light", desktop);
  await expect(page.getByText("Your role doesn't have this right")).toBeVisible();
  await expect(page.getByRole("tab", { name: "Clipboard" })).toHaveText("Clipboard");
  await openScene(page, "network-odd", "light", desktop);
  await expect(page.getByRole("row", { name: /DEX-WH/ })).toContainText("19 Dec 09:02");
  await expect(page.getByRole("row", { name: /Internet drop/ })).toContainText("2h 15m");
  await openScene(page, "sign-ins-odd", "light", desktop);
  await expect(page.getByRole("row", { name: /PC-022/ })).toContainText("Unknown account");
});
