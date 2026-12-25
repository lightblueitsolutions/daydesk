import { expect, test, type Page } from "./test";
import { expectSameWords, openPrototype, openScene } from "../pictures/compare";
import { expectEasyToUse } from "./easy-to-use";
import { expectSame, sizes, type Size } from "./same-picture";

/** How many people and devices were picked comes from the server, which a scene doesn't have. */
const sameNumbers = (...pages: Page[]) =>
  Promise.all(
    pages.map((one) =>
      one.evaluate(() => {
        const says = document.querySelector(".sc-res b");
        if (!says) return;
        says.textContent = "Applies to 3 people on 2 devices";
        document.querySelector(".sc-res .mk")!.className = "mk success";
      }),
    ),
  );

const looks: Record<string, { address: string; scene: string }> = {
  Profiles: { address: "mon-profiles", scene: "profiles" },
  "A profile": { address: "profile-billing", scene: "profile-one" },
  "The company list": { address: "profile-company", scene: "profile-company" },
  "A new profile": { address: "profile-new", scene: "profile-new" },
};

for (const theme of ["light", "dark"] as const)
  for (const size of ["desktop", "phone"] as Size[])
    for (const [name, { address, scene }] of Object.entries(looks))
      test(`${name}, ${theme}, ${size}`, async ({ page, browser }) => {
        const prototype = await openPrototype(browser, address, { theme, viewport: sizes[size] });
        await openScene(page, scene, theme, sizes[size]);
        await expectEasyToUse(page, name);
        await sameNumbers(page, prototype);
        if (process.env.LOOK) {
          const at = `${process.env.LOOK}/${name}-${theme}-${size}`;
          await page.screenshot({ path: `${at}-ours.png`, fullPage: true });
          await prototype.screenshot({ path: `${at}-theirs.png`, fullPage: true });
        }
        await expectSame(page, prototype, size, { page: "main.content" });
        if (size === "desktop")
          await expectSameWords(
            page,
            prototype,
            "main.content :is(h1, h2, .page-head p, th:not(:last-child), .rnum, .rsent, .tcard, .fld label, .kpi, .seg button, .sc-chip)",
          );
      });

test("on a phone nothing is cut off, and every state has its words", async ({ page }) => {
  for (const [scene, words] of [
    ["profiles-empty", "Everything that was used in the last 30 days is on a list, or nothing was used yet."],
    ["profiles-loading", "Loading…"],
    ["profiles-error", "Try again"],
    ["profiles-odd", "Averyveryverylongnamethatneverbreaksinanyplacewhereitcouldbe"],
    ["profiles-read", "Billing desk"],
    ["profile-new", "It applies to nobody yet, so it doesn't count anywhere."],
    ["profile-odd", "everything else"],
    ["profile-read", "You can view this list. Only roles with edit rights on Productivity Profiles can change it."],
  ] as const) {
    await openScene(page, scene, "light", { width: 360, height: 740 });
    await expect(page.getByText(words).first(), scene).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth), scene).toBe(360);
    await expectEasyToUse(page, scene);
  }
  for (const scene of ["profiles-read", "profile-read"]) {
    await openScene(page, scene, "light", sizes.desktop);
    await expect(page.locator("main").getByRole("button", { name: /Save|Remove|New|Add|sheet/ }), scene).toHaveCount(0);
  }
  await expect(page.getByLabel("Profile name")).toBeDisabled();
  await expect(page.getByText("Used, but on no list")).toHaveCount(0);
});
