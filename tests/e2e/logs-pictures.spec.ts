import { expect, test } from "./test";
import { expectSamePicture, expectSameWords, openPrototype, openScene } from "../pictures/compare";
import { expectEasyToUse } from "./easy-to-use";
import { menuParts } from "./menu";

const desktop = { width: 1280, height: 900 };
const tall = { width: 1280, height: 1600 };
const phone = { width: 360, height: 740 };
const whole = { page: "main.content", ...menuParts, "top bar": "header.topbar" };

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
      ["usb", "peripherals"],
      ["scans", "peripherals-scans"],
      ["clip", "peripherals-clipboard-off"],
      ["clip", "peripherals-clipboard"],
    ] as const)
      test(`Scans, USB and clipboard: ${scene}`, async ({ page, browser }) => {
        const prototype = await openPrototype(browser, "mon-devices", { theme, viewport: desktop });
        await prototype.evaluate(`S.cfg.clipboard = ${scene === "peripherals-clipboard"}; rerender()`);
        await prototype.locator(`main .tabs button[data-v="${tab}"]`).click();
        await openScene(page, scene, theme, desktop);
        await expectEasyToUse(page, scene);
        await expectSamePicture(page, prototype, whole);
        await expectSameWords(page, prototype, "main.content :is(h1, h2, .page-head p, .tabs button, th, td, .empty)");
      });

    for (const [address, scene, on] of [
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

    // the owner's wish of 24 December made this page fuller than the prototype's, so only its frame is still the same.
    test("mon-network: the page around the connections", async ({ page, browser }) => {
      const prototype = await openPrototype(browser, "mon-network", { theme, viewport: tall });
      await openScene(page, "network", theme, tall);
      await expectEasyToUse(page, "Network");
      await expectSamePicture(page, prototype, { ...menuParts, "top bar": "header.topbar" });
      await expectSameWords(page, prototype, "main.content :is(h1, .page-head p)");
    });

    for (const [address, scene, state, words] of [
      ["mon-ocr", "screen-text", "empty", ".empty"],
      ["mon-print", "prints", "empty", ".empty"],
      ["mon-print", "prints", "loading", ".note"],
      ["mon-devices", "peripherals", "empty", ".empty"],
      ["mon-devices", "peripherals", "loading", ".note"],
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
    "peripherals",
    "peripherals-scans-odd",
    "peripherals-clipboard-off",
    "peripherals-clipboard-odd",
    "peripherals-clipboard-locked",
    "peripherals-empty",
    "peripherals-error",
    "network",
    "network-odd",
    "network-one-device",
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
  await expect(page.getByRole("row", { name: /DEV-023/ }).locator("b")).toHaveText("Shipping · BILL");
  await openScene(page, "screen-text-some", "light", desktop);
  await expect(page.getByText(/^Looked back to 20 Dec 16:00 only/)).toBeVisible();
  await openScene(page, "prints-odd", "light", desktop);
  await expectEasyToUse(page, "Print jobs, odd");
  await expect(page.getByRole("row", { name: /22 Dec 11:39|11:39/ })).toContainText("Not sent by the device yet.");
  await expect(page.getByRole("row", { name: /DEV-016/ })).toContainText("Deleted under your retention setting.");
});

test("what the prototype doesn't show: logs that go on after a switch was turned off, and what isn't known", async ({
  page,
}) => {
  await openScene(page, "peripherals-clipboard-odd", "light", desktop);
  await expect(page.getByText("Clipboard logging is switched off for the company.")).toBeVisible();
  await expect(page.getByText("1 to 50 of 1000")).toBeVisible();
  await expect(page.getByRole("row", { name: /DEV-023/ })).toContainText("—");
  await openScene(page, "peripherals-clipboard-locked", "light", desktop);
  await expect(page.getByText("Your role doesn't have this right")).toBeVisible();
  await expect(page.getByRole("tab", { name: "Clipboard" })).toHaveText("Clipboard");
  await openScene(page, "sign-ins-odd", "light", desktop);
  await expect(page.getByRole("row", { name: /DEV-022/ })).toContainText("Unknown account");
});

test("each connection says which device, where, whose, and from when to when with its length", async ({ page }) => {
  await openScene(page, "network", "light", tall);
  const rows = page.getByRole("main").getByRole("row");
  await expect(rows.first()).toHaveText(
    /Device\s*Type of device\s*Location\s*Connection\s*Used by\s*Start\s*End\s*Duration/,
  );
  const open = rows.filter({ hasText: "DEV-002" }).first();
  for (const words of ["DEX-HO-SAL-01", "Laptop", "Lenovo ThinkPad E14 Gen 5", "Head Office", "Sales", "Rahul Varma"])
    await expect(open).toContainText(words);
  await expect(open).toContainText(/22 Dec 2026\s*09:02\s*Connected now\s*2h 38m\s*so far/);
  await expect(rows.filter({ hasText: "DEV-012" }).last()).toContainText(
    /Internet drop.*19 Dec 2026\s*08:02\s*19 Dec 2026\s*09:05\s*1h 03m/,
  );
  for (const [name, value] of [
    ["Connected now", "13"],
    ["Internet drops today", "13"],
    ["Without internet today", "28m 10s"],
    ["Networks used today", "2"],
  ] as const)
    await expect(page.locator(".kpi", { hasText: name })).toContainText(value);
  // The whole table is in sight on a small laptop.
  const { scrollWidth, clientWidth } = await page.locator("main .scroll").evaluate((of) => ({
    scrollWidth: of.scrollWidth,
    clientWidth: of.clientWidth,
  }));
  expect(scrollWidth).toBe(clientWidth);
});

test("a connection whose end nobody knows says so, and one device can be looked at alone", async ({ page }) => {
  await openScene(page, "network-odd", "light", desktop);
  await expectEasyToUse(page, "Network, odd");
  const row = (words: RegExp) => page.getByRole("row", { name: words });
  await expect(row(/The device didn't report it/)).toContainText(/22 Dec 2026\s*09:02\s*Not known/);
  await expect(row(/405h 28m/)).toContainText(/02 Dec 2026\s*09:02\s*19 Dec 2026\s*06:30/);
  await expect(row(/Internet drop/)).toContainText("2h 15m");
  await expect(page.getByText("Connections · 10,000+ entries")).toBeVisible();
  await openScene(page, "network-one-device", "light", desktop);
  await expect(page.getByRole("link", { name: "Only DEV-012" })).toHaveAttribute("href", /^\/mon-network(?!.*device=)/);
  await expect(page.getByText("No connections match this filter.")).toBeVisible();
});
