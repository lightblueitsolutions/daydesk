import { expect, type Page } from "@playwright/test";
import { expectSamePicture } from "../pictures/compare";

// Under 641 px the product's boxes and buttons are bigger, for fingers (03-screens.md section 11). There the pictures were
// compared by eye, and the test checks the rest.
export const sizes = { desktop: { width: 1280, height: 800 }, phone: { width: 390, height: 844 } };
export type Size = keyof typeof sizes;

/** Compares parts of a page with the prototype, or on a phone checks that they fit and can be tapped. */
export async function expectSame(page: Page, prototype: Page, size: Size, parts: Record<string, string>) {
  if (size === "desktop") return expectSamePicture(page, prototype, parts);
  const { width } = sizes.phone;
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
  // A link inside a sentence is as high as its line.
  for (const control of await page
    .locator("main")
    .locator("a:not(p a, .ban a), button, input")
    .filter({ visible: true })
    .all()) {
    // A tap on the words beside a tick box or a choice counts too.
    const inLabel = control.locator("xpath=self::*[@type='checkbox' or @type='radio']/parent::label");
    // The first link of a row, or of a line in a list, covers all of it.
    const row = control.locator(
      "xpath=self::*[contains(@class, 'rowlink')]/ancestor::tr | self::*[@class='cover']/ancestor::*[@class='li']",
    );
    const { height } = (await control.or(inLabel).or(row).first().boundingBox())!;
    expect.soft(height, await control.evaluate((part) => part.outerHTML.slice(0, 80))).toBeGreaterThanOrEqual(44);
  }
}
