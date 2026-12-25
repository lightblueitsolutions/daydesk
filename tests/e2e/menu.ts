import type { Page } from "@playwright/test";

/** The two halves of the left menu, for a comparison with the prototype. */
export const menuParts = { groups: ".m-bar", pages: ".m-pages" };

/** A page in the left menu, among the pages of the open group. */
export const menuLink = (page: Page, name: string) =>
  page.locator(".m-list a").filter({ has: page.locator("b").getByText(name, { exact: true }) });

/** A button of the bar at the left edge. */
export const menuGroup = (page: Page, name: string) =>
  page.locator(".m-bar a").filter({ has: page.getByText(name, { exact: true }) });

/**
 * The pages of every group in the menu that is there now. On a phone a tap on a group shows its pages and opens none, so
 * the person stays where they are.
 */
export async function wholeMenu(page: Page) {
  const size = page.viewportSize()!;
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("button", { name: "Open menu" }).click();
  const links = (where: string) =>
    page.locator(`${where} a[href^='/']`).evaluateAll((all) => all.map((one) => one.getAttribute("href")!));
  const all = await links(".side");
  // The way back to a module, "All settings" and Settings itself open a page.
  for (const group of await page.locator(".m-bar a.m-group:not([aria-label], [href='/set-home'])").all()) {
    await group.click();
    all.push(...(await links(".m-list")));
  }
  await page.keyboard.press("Escape");
  await page.setViewportSize(size);
  return [...new Set(all)];
}
