import { expect, type Page } from "@playwright/test";

/** The two halves of the left menu, for a comparison with the prototype. */
export const menuParts = { areas: ".m-bar", pages: ".m-pages" };

/** A page in the left menu, in the list of the open area. */
export const menuLink = (page: Page, name: string) =>
  page.locator(".m-list a").filter({ has: page.locator(".m-name").getByText(name, { exact: true }) });

/** A button of the bar at the left edge: Monitor, Work, Settings or Me. */
export const menuArea = (page: Page, name: string) =>
  page.locator(".m-bar a").filter({ has: page.getByText(name, { exact: true }) });

/** Where the menu that is there now leads: to the areas, and to every page of the open one. */
export const menuLinks = (page: Page) =>
  page.locator(".side a[href^='/']").evaluateAll((all) => all.map((one) => one.getAttribute("href")!));

/** The pages of every area that the person has. It leaves them on the last one. */
export async function wholeMenu(page: Page) {
  const all = new Set<string>();
  for (const area of await page.locator(".m-bar a.m-part").all()) {
    await area.click();
    await expect(area).toHaveClass(/ on$/);
    for (const link of await menuLinks(page)) all.add(link);
  }
  return [...all];
}
