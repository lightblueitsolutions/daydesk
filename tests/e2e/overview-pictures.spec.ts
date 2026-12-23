import { expect, test, type Browser } from "@playwright/test";
import { expectSamePicture, expectSameWords, openPrototype, openScene, type Theme } from "../pictures/compare";
import { expectEasyToUse } from "./easy-to-use";

const desktop = { width: 1280, height: 1900 };
const phone = { width: 360, height: 740 };

/**
 * The prototype without what later milestones add: the downloads (M27) and the task-vs-activity check (M24). The board
 * counts who was active in the last 15 minutes, and its line about nobody knowing that they are watched doesn't fit a
 * product that says so (06-build-plan.md, section 1). A shift stands there by its hours.
 */
async function openPrototypePage(
  browser: Browser,
  address: string,
  options: { theme: Theme; state?: string; person?: string },
) {
  const page = await openPrototype(browser, address, { ...options, viewport: desktop });
  await page.evaluate(() => {
    const all = (selector: string) => [...document.querySelectorAll<HTMLElement>(selector)];
    const swap = (selector: string, from: string | RegExp, to: string) => {
      for (const one of all(selector))
        if (one.textContent!.match(from)) one.innerHTML = one.innerHTML.replace(from, to);
    };
    for (const button of all(".page-head .btn")) if (/^Download/.test(button.textContent!)) button.remove();
    for (const button of all(".empty .btn")) if (button.textContent === "Back to normal view") button.remove();
    for (const panel of all(".split .card")) if (/^Off-task flags/.test(panel.textContent!)) panel.remove();
    for (const tile of all(".kpi"))
      if (/^Off-task flags/.test(tile.textContent!)) tile.querySelector(".metric")!.textContent = "—";
    swap(".kpi .small", "in the last 10 minutes", "in the last 15 minutes");
    swap(".page-head .muted", "Per branch: people", "Per location: people");
    swap(".page-head .muted", / Nobody on a PC.*/, "");
    swap(".li p", / · \w+ (\d\d:\d\d–\d\d:\d\d)$/, " · shift $1");
    swap(".ban.danger b", " Retry.", "");
    // 03-screens.md S15 keeps these words for a place outside the scope.
    swap(".ban.danger b", "You don't have access to this location.", "Couldn't load this page.");
    swap(".card-title", "· 1 PCs", "· 1 PC");
  });
  return page;
}

const states = ["loading", "empty", "error"];
const screens = [
  { name: "Yesterday's summary", address: "mon-home", scene: "summary" },
  { name: "Working now", address: "mon-now", scene: "now" },
  { name: "One location", address: "loc-ho", scene: "place" },
  { name: "One area", address: "area-ho-sales", scene: "place-area", states: [] },
  // Karthik Iyer, whom the program tells that it is there.
  { name: "My Day", address: "me-day", scene: "my-day", person: "40128634" },
];

for (const theme of ["light", "dark"] as const) {
  test.describe(`${theme} view matches the prototype`, () => {
    for (const { name, address, scene, person, states: own = states } of screens) {
      test(name, async ({ page, browser }) => {
        const prototype = await openPrototypePage(browser, address, { theme, person });
        await openScene(page, scene, theme, desktop);
        await expectEasyToUse(page, name);
        await expectSamePicture(page, prototype, {
          page: "main.content",
          ...(!person && { sidebar: ".tree", "top bar": "header.topbar" }),
        });
        const words = "h1, h2, th, td, .page-head p, .overline, .kpi, .li, .tile, .chip, .note";
        await expectSameWords(page, prototype, `main.content :is(${words})`);
      });

      for (const state of own)
        test(`${name}, ${state}`, async ({ page, browser }) => {
          const prototype = await openPrototypePage(browser, address, { theme, person, state });
          await openScene(page, `${scene}-${state}`, theme, desktop);
          await expectSamePicture(page, prototype, { page: "main.content" });
          await expectSameWords(page, prototype, "main.content :is(.empty, .ban)");
        });
    }

    test("How to read the day bars", async ({ page, browser }) => {
      const prototype = await openPrototypePage(browser, "mon-home", { theme });
      await openScene(page, "summary", theme, desktop);
      for (const one of [page, prototype]) await one.getByRole("button", { name: "Legend" }).click();
      await expectEasyToUse(page, "Legend");
      await expect(page.getByRole("dialog").locator(".legend")).toHaveText(
        (await prototype.locator(".ov .legend").innerText()).replace(/\n/g, ""),
      );
    });
  });
}

test("a phone shows each of them without cutting anything off", async ({ page }) => {
  const scenes = ["summary", "summary-odd", "summary-empty", "now", "now-crowd", "now-empty", "place", "place-odd"];
  for (const scene of [...scenes, "place-empty", "place-closed", "my-day", "my-day-empty", "my-day-closed"]) {
    await openScene(page, scene, "light", phone);
    expect(await page.evaluate(() => document.documentElement.scrollWidth), scene).toBe(phone.width);
    await expectEasyToUse(page, scene);
  }
});
