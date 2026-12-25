import { expect, test, type Page } from "./test";
import { expectSamePicture, expectSameWords, openPrototype, openScene } from "../pictures/compare";
import { demoInsights } from "@/app/fixtures/insights";
import { flagText, reasonWords, riskOf } from "@/modules/insights/insights";
import { expectEasyToUse } from "./easy-to-use";
import { expectSame, sizes, type Size } from "./same-picture";
import { menuParts } from "./menu";

const lines = demoInsights.flags.map((flag) => flagText(flag, "2026-12-22"));
const reasons = demoInsights.people.map((one) => [riskOf(one.score)[1], reasonWords(one.reasons)]);

/** Our sentences name the app and count in points, and 03-screens.md calls a low score "Fine". */
const ourWords = (prototype: Page) =>
  prototype.evaluate(
    ({ lines, reasons }) => {
      // The column of bars has a name for people who listen to the page.
      document.querySelectorAll("main th")[2]!.innerHTML = '<span class="sr">Score as a bar</span>';
      document.querySelectorAll("main .li p").forEach((line, place) => (line.textContent = lines[place]!));
      document.querySelectorAll("main tbody tr").forEach((row, place) => {
        const cell = row.lastElementChild!;
        const [word, why] = reasons[place]!;
        const badge = cell.querySelector(".badge")!;
        badge.lastChild!.textContent = word!;
        cell.replaceChildren(badge, why ? ` ${why}` : "");
      });
    },
    { lines, reasons },
  );

for (const theme of ["light", "dark"] as const) {
  for (const size of ["desktop", "phone"] as Size[])
    test(`Anomalies and risk, ${theme}, ${size}`, async ({ page, browser }) => {
      const prototype = await openPrototype(browser, "mon-insights", { theme, viewport: sizes[size] });
      await prototype.addStyleTag({ content: "#toast { display: none !important }" });
      await ourWords(prototype);
      await openScene(page, "insights", theme, sizes[size]);
      await expectEasyToUse(page, "Anomalies and risk");
      if (process.env.LOOK) {
        const at = `${process.env.LOOK}/insights-${theme}-${size}`;
        await page.screenshot({ path: `${at}-ours.png`, fullPage: true });
        await prototype.screenshot({ path: `${at}-theirs.png`, fullPage: true });
      }
      await expectSame(page, prototype, size, { page: "main.content" });
      if (size === "desktop") {
        await expectSamePicture(page, prototype, menuParts);
        await expectSameWords(page, prototype, "main.content :is(h1, h2, th, td, .page-head, .li, .note, .btn)");
      }
    });

  for (const state of ["loading", "empty", "error"])
    test(`Anomalies and risk, ${state}, ${theme}`, async ({ page, browser }) => {
      const prototype = await openPrototype(browser, "mon-insights", { theme, state, viewport: sizes.desktop });
      await prototype.evaluate(() => {
        document.querySelector("main .empty .btn")?.remove();
        // The button beside the sentence says "Retry" already.
        for (const words of document.querySelectorAll(".ban.danger b")) words.textContent = "Couldn't load this page.";
      });
      await openScene(page, `insights-${state}`, theme, sizes.desktop);
      await expectSamePicture(page, prototype, { page: "main.content" });
      await expectSameWords(page, prototype, "main.content :is(.empty, .ban)");
    });
}

test("many flags, long names and a reader who may not allow an app fit too", async ({ page }) => {
  for (const scene of ["insights-crowded", "insights-allowed", "insights-read", "insights-empty"])
    for (const size of Object.values(sizes)) {
      await openScene(page, scene, "light", size);
      expect(await page.evaluate(() => document.documentElement.scrollWidth), scene).toBe(size.width);
      await expectEasyToUse(page, scene);
      if (process.env.LOOK)
        await page.screenshot({ path: `${process.env.LOOK}/${scene}-${size.width}.png`, fullPage: true });
    }
  await openScene(page, "insights-read", "light", sizes.desktop);
  await expect(page.getByRole("button", { name: "Mark app as allowed" })).toHaveCount(0);
});
