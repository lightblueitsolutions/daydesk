import { expect, type Page } from "@playwright/test";
import type axe from "axe-core";
import { holdStill } from "../pictures/compare";

/** Every word on the page can be read, and every control has a name. */
export async function expectEasyToUse(page: Page, where: string) {
  await holdStill(page);
  if (!(await page.evaluate(() => "axe" in window)))
    await page.addScriptTag({ path: "node_modules/axe-core/axe.min.js" });
  const problems = await page.evaluate(async () => {
    const { violations } = await (window as unknown as { axe: typeof axe }).axe.run();
    return violations.flatMap(({ id, nodes }) => nodes.map((node) => `${id}: ${node.html.slice(0, 120)}`));
  });
  expect.soft(problems, where).toEqual([]);
}
