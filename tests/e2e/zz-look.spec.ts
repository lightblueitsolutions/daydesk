import { test } from "@playwright/test";
import { openPrototype } from "../pictures/compare";
test("look", async ({ browser }) => {
  for (const [address, person] of [["set-security","40128301"],["set-handover","40128301"],["me-profile","40128301"],["me-profile","40128375"]] as const) {
    const page = await openPrototype(browser, address, { theme: "light", person });
    await page.screenshot({ path: `/root/w/shots/p-${address}-${person}.png` });
  }
  const page = await openPrototype(browser, "sign-in", { theme: "light", signedOut: true });
  await page.locator("input").first().fill("arjun.m");
  await page.locator("input").nth(1).fill("x");
  await page.locator(".btn.pri").first().click();
  await page.screenshot({ path: `/root/w/shots/p-2fa.png` });
});
