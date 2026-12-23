import { expect, test } from "@playwright/test";
import { expectEasyToUse } from "./easy-to-use";

const words = "This site is blocked by your company.";

for (const [name, viewport] of [
  ["a desktop", { width: 1280, height: 800 }],
  ["a phone", { width: 360, height: 740 }],
] as const)
  test(`a blocked site says so without a sign-in, and names DayDesk, on ${name}`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await page.goto("/blocked?site=www.movies.example");
    await expect(page.getByRole("heading", { level: 1, name: words })).toBeVisible();
    await expect(page.locator(".card")).toContainText("DayDesk");
    await expect(page.locator(".card")).toContainText("www.movies.example");
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
    await expectEasyToUse(page, `A blocked site on ${name}`);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(viewport.width);
  });

for (const site of ["Call 1800 to open it", "<b>movies.example</b>", `${"a".repeat(300)}.example`, ""])
  test(`it repeats only the name of a site: ${site.slice(0, 30)}`, async ({ page }) => {
    await page.goto(`/blocked?site=${encodeURIComponent(site)}`);
    await expect(page.getByRole("heading", { level: 1, name: words })).toBeVisible();
    await expect(page.locator(".card")).toContainText("didn't open this site");
  });
