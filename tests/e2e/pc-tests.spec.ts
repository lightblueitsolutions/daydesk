import { expect, test } from "./test";
import { openAsDemoPerson } from "./people";

/**
 * windows/kit/DayDesk-PC-tests.cmd presses these pages by the names that they give to a screen reader. If one of them
 * changes, the tests on a real device can't set the website up any more, so that file has to change too. Nothing is
 * saved here.
 */
test("the pages have the names by which the PC tests find their way", async ({ page }) => {
  await openAsDemoPerson(page, "arjun.m", "/mon-all-devices?kit=1");
  await expect(page.getByRole("button", { name: "Sign out" })).not.toHaveCount(0);
  await expect(page.getByText("DEMO EXPORTS", { exact: true }).filter({ visible: true }).first()).toBeVisible();
  await expect(page.getByRole("columnheader", { name: "Who", exact: true }).first()).toBeVisible();
  expect(page.url()).toMatch(/\/mon-all-devices\?kit=1$/);

  await page.goto("/set-users?kit=2");
  const edit = page.getByRole("row").filter({ hasText: "Anjali Thomas" }).getByRole("button", { name: "Edit" });
  await expect(edit).toHaveCount(1);
  await edit.click();
  const mode = page.getByLabel("Monitoring mode", { exact: true });
  await expect(mode).toBeEnabled();
  await mode.focus();
  for (const [letter, words] of [
    ["b", /^Background/],
    ["i", /^Interactive/],
    ["f", /^From role \((Interactive|Background)\)$/],
  ] as const) {
    await page.keyboard.press(letter);
    await expect(mode.locator("option:checked")).toHaveText(words);
    // Letters that come within a second of each other are looked for as one word.
    await page.waitForTimeout(1_200);
  }
  await expect(page.getByRole("button", { name: "Save", exact: true })).toBeVisible();
  expect(page.url()).toMatch(/\/set-users\?kit=2$/);

  await page.goto("/set-company?kit=3");
  await expect(page.getByRole("spinbutton", { name: "Idle after, in minutes" })).toHaveValue(/^\d+$/);
  expect(page.url()).toMatch(/\/set-company\?kit=3$/);

  await page.goto("/mon-rules?kit=4");
  await expect(page.getByRole("heading", { name: "Rules" }).first()).toBeVisible();
  expect(page.url()).toMatch(/\/mon-rules\?kit=4$/);
});
