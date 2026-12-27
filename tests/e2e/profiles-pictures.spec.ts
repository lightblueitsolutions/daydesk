import { expect, test, type Page } from "./test";
import { expectSameWords, openPrototype, openScene } from "../pictures/compare";
import { expectEasyToUse } from "./easy-to-use";
import { expectSame, sizes, type Size } from "./same-picture";

const next = async (page: Page) => void (await page.getByRole("button", { name: /^Next: / }).click());
const looks: Record<string, { address: string; scene: string; to?: (page: Page) => Promise<void> }> = {
  Profiles: { address: "mon-profiles", scene: "profiles" },
  "A new profile, whose computers": { address: "profile-new", scene: "profile-new" },
  "Setting up a counter": { address: "profile-new-fd", scene: "profile-front-desk" },
  "Everything that was used there": {
    ...{ address: "profile-new-fd", scene: "profile-front-desk" },
    to: async (page) => {
      await page.getByRole("button", { name: /^Everything / }).click();
      await page.getByText("More choices").click();
    },
  },
  "Read a new one and save": { address: "profile-new-fd", scene: "profile-front-desk", to: next },
  "A profile": { address: "profile-dispatch", scene: "profile-one" },
  "Read a profile and save": { address: "profile-dispatch", scene: "profile-one", to: next },
  "The whole company": { address: "profile-company", scene: "profile-company" },
  "The sheet for a counter": { address: "profile-sheet-fd", scene: "profile-sheet" },
  "One sheet for all": { address: "profile-sheet-all", scene: "profile-sheet-all" },
};

for (const theme of ["light", "dark"] as const)
  for (const size of ["desktop", "phone"] as Size[])
    for (const [name, { address, scene, to }] of Object.entries(looks))
      test(`${name}, ${theme}, ${size}`, async ({ page, browser }) => {
        const prototype = await openPrototype(browser, address, { theme, viewport: sizes[size] });
        await openScene(page, scene, theme, sizes[size]);
        if (to) await Promise.all([page, prototype].map(to));
        await expectEasyToUse(page, name);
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
            "main.content :is(h1, h2, .page-head p, .ban, .pf-place, .pf-steps button, .pf-card, .pf-row, .pf-key, .pf-say p, .pf-opt, .pf-sums, .chip, .fld label, .card-title, .cb > p, .xl td, .xl th, .pf-foot .btn, summary, li)",
          );
      });

test("on a phone nothing is cut off, and every state has its words", async ({ page }) => {
  for (const [scene, words] of [
    ["profiles-empty", "Nothing was used there in the last 30 days"],
    ["profiles-loading", "Loading…"],
    ["profiles-error", "Try again"],
    ["profiles-odd", "Averyveryverylongnamethatneverbreaksinanyplacewhereitcouldbe"],
    ["profiles-read", "Dispatch (Port Office) and Dispatch (Warehouse)"],
    ["profile-new", "Tick whose computers it is for."],
    ["profile-odd", "Nothing is waiting for an answer"],
    [
      "profile-read",
      "You can view these answers. Only roles with edit rights on Productivity Profiles can change them.",
    ],
    ["profile-sheet", "2 answers were read, for Front Desk (Head Office). One cell isn't clear:"],
  ] as const) {
    await openScene(page, scene, "light", { width: 360, height: 740 });
    if (scene === "profile-odd") await page.getByRole("button", { name: /^Needs your answer/ }).click();
    if (scene === "profile-sheet")
      await page.getByLabel("The filled sheet").setInputFiles({
        ...{ name: "Filled.csv", mimeType: "text/csv" },
        buffer: Buffer.from(
          "App or website,Is it work here?\nMarg ERP,Productive\nWhatsApp,Productive\nAnyDesk,prodctive",
        ),
      });
    await expect(page.getByText(words).first(), scene).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth), scene).toBe(360);
    await expectEasyToUse(page, scene);
    if (process.env.LOOK) await page.screenshot({ path: `${process.env.LOOK}/${scene}-360.png`, fullPage: true });
    if (scene !== "profile-odd") continue;
    await page.getByRole("button", { name: "Next: read and save" }).click();
    await expect(page.getByText("Everything else:")).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth), scene).toBe(360);
    if (process.env.LOOK) await page.screenshot({ path: `${process.env.LOOK}/${scene}-3-360.png`, fullPage: true });
  }
  for (const scene of ["profiles-read", "profile-read"]) {
    await openScene(page, scene, "light", sizes.desktop);
    const changes = page.locator("main").getByRole("button", { name: /Save|Remove|Allow|Next|Add/ });
    await expect(changes, scene).toHaveCount(0);
    await expect(page.locator("main").getByRole("link", { name: /Set up|sheet|Excel/ }), scene).toHaveCount(0);
  }
  await expect(page.getByRole("group", { name: "WhatsApp" }).getByRole("button", { name: "Neutral" })).toBeDisabled();
});
