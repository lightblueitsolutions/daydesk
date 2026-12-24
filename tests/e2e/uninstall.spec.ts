import { randomUUID } from "node:crypto";
import { expect, test } from "./test";
import { newDevice, tell } from "./made-up-device";
import { codeIn, emailsTo, newCustomer, newestEmailTo, signIn, sql } from "./people";

const checkIn = (device: { key: string }) =>
  tell(device, "check-in", { settingsVersion: null, programVersion: "0.3.0", pcClock: new Date().toISOString() });

test("a device asks, the approver enters the code on the site, and DayDesk leaves that device", async ({ page }) => {
  const customer = await newCustomer("Removal Traders");
  const owner = await customer.add("super_admin", { firstName: "Omana" });
  const person = await customer.add("employee", { firstName: "Asha" });
  const device = await newDevice(customer, person);
  const [{ user_number: approver }] = (await sql<{ user_number: string }>(
    "select user_number from public.users where id = $1",
    [owner.id],
  )) as [{ user_number: string }];
  const wrong = randomUUID();
  expect(await tell(device, "uninstall-request", { id: wrong, approver: "40128999" })).toEqual({
    state: "refused",
    triesLeft: 4,
  });
  const id = randomUUID();
  expect(await tell(device, "uninstall-request", { id, approver })).toEqual({ state: "code_sent", triesLeft: 3 });
  const first = await newestEmailTo(owner.email);
  expect(first.text).toContain("Someone at DEV-001 of Removal Traders wants to remove DayDesk");

  await signIn(page, owner.username);
  await page.waitForURL(/mon-home/);
  await page
    .getByRole("button", { name: /Notifications|Alerts/ })
    .first()
    .click();
  await expect(page.getByText("Uninstall attempt on DEV-001")).toHaveCount(2);
  await page.goto("/mon-uninstall");
  await expect(page.getByRole("row", { name: /UN-01/ })).toContainText("Not approved (unknown User ID)");
  const row = page.getByRole("row", { name: /UN-02/ });
  await expect(row).toContainText("Code sent to Omana Test");
  await row.getByRole("button", { name: "Approve with code" }).click();
  const popup = page.getByRole("dialog", { name: "Approve uninstall" });
  const box = popup.getByLabel("Email code");
  await box.fill("12");
  await popup.getByRole("button", { name: "Approve" }).click();
  await expect(popup).toContainText("Enter the 6-digit code.");
  const right = codeIn(first);
  await box.fill(right === "000000" ? "000001" : "000000");
  await popup.getByRole("button", { name: "Approve" }).click();
  await expect(popup).toContainText("Code incorrect. 2 tries left.");
  await popup.getByRole("button", { name: "Send a new code" }).click();
  await expect(page.locator(".toast.on")).toHaveText("A new code is on its way");
  const second = await newestEmailTo(owner.email, 2);
  expect((await checkIn(device)).commands).toBeUndefined();
  await box.fill(codeIn(second));
  await popup.getByRole("button", { name: "Approve" }).click();
  await expect(page.locator(".toast.on")).toHaveText("Approved · the program uninstalls on that device");
  await expect(row).toContainText("Approved · waiting for the device");

  expect((await checkIn(device)).commands).toEqual([{ name: "uninstall", id }]);
  expect(await tell(device, "uninstall-done", { id })).toEqual({ done: true });
  await page.reload();
  await expect(row).toContainText("Approved · uninstall ran");
  await row.getByRole("link", { name: "DEV-001" }).click();
  await expect(page.locator(".ban")).toHaveText(
    /DayDesk was removed from this device on \d+ [A-Z][a-z]{2} \d\d:\d\d, with approval\. What it recorded stays\./,
  );
  await expect(page.getByRole("button", { name: "Edit set-up" })).toHaveCount(0);
  await page.goto("/mon-all-devices");
  await expect(page.getByText("DEV-001")).toHaveCount(0);
  expect(await emailsTo(person.email)).toEqual([]);
});

test("the page is for those who may set devices up", async ({ page }) => {
  const customer = await newCustomer("Closed Traders");
  const manager = await customer.add("manager", { firstName: "Meera" });
  await signIn(page, manager.username);
  await page.waitForURL(/mon-home/);
  await page.goto("/mon-uninstall");
  await expect(page.getByRole("heading", { name: "Page not found" })).toBeVisible();
});
