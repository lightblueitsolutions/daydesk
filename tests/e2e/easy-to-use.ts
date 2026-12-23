import { readFileSync } from "node:fs";
import { expect, type Page } from "@playwright/test";
import type axe from "axe-core";
import { holdStill } from "../pictures/compare";

const checker = readFileSync("node_modules/axe-core/axe.min.js", "utf8");

/** Every word on the page can be read, and every control has a name. */
export async function expectEasyToUse(page: Page, where: string) {
  await holdStill(page);
  await expectReadable(page, where);
}

/** The same for a page where nothing moves. */
export async function expectReadable(page: Page, where: string) {
  // The title of the page that opens now can arrive a moment after its content.
  await expect(page).toHaveTitle(/\S/);
  // Not as a script on the page: the console's pages refuse every script but their own.
  if (!(await page.evaluate(() => "axe" in window))) await page.evaluate(checker);
  const problems = await page.evaluate(async () => {
    const { violations } = await (window as unknown as { axe: typeof axe }).axe.run();
    return violations.flatMap(({ id, nodes }) => nodes.map((node) => `${id}: ${node.html.slice(0, 120)}`));
  });
  expect.soft(problems, where).toEqual([]);
}
