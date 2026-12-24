import { expect, test } from "@playwright/test";

test.describe.configure({ mode: "serial" });

test("the live site shows this version", async ({ request }) => {
  await expect
    .poll(
      async () => {
        const response = await request.get("/api/version");
        return response.ok() ? (await response.json()).version : response.status();
      },
      { timeout: 10 * 60_000, intervals: [10_000] },
    )
    .toBe(process.env.EXPECTED_VERSION);
});

test("the front page opens without an error", async ({ page }) => {
  const problems: string[] = [];
  page.on("pageerror", (error) => problems.push(error.message));
  page.on("console", (message) => message.type() === "error" && problems.push(message.text()));
  const response = await page.goto("/");
  expect(response?.status()).toBe(200);
  await expect(page).toHaveTitle(/DayDesk/);
  expect(problems).toEqual([]);
});

test("the site and its database work together", async ({ page }) => {
  // The database change and the site go live side by side, so the first tries can come too early.
  await expect(async () => {
    await page.goto("/invite/not-a-real-link");
    await expect(page.getByRole("heading", { name: "This invitation has expired" })).toBeVisible();
  }).toPass({ timeout: 5 * 60_000, intervals: [10_000] });
});

test("an unknown address shows Page not found, and the test screens aren't there", async ({ page }) => {
  for (const address of ["/no-such-page", "/fixtures/teams", "/fixtures/crash"]) {
    const response = await page.goto(address);
    expect(response?.status(), address).toBe(404);
    await expect(page.getByRole("heading", { name: "Page not found" })).toBeVisible();
  }
});

test("the console opens at its own address only, and the product doesn't open there", async ({ request }) => {
  const console = "https://product.admin.console.daydesk.in";
  const signIn = await request.get(`${console}/sign-in`);
  expect(signIn.status()).toBe(200);
  expect(await signIn.text()).toContain("Admin console");
  expect(signIn.headers()["x-robots-tag"]).toBe("noindex, nofollow");
  for (const address of [`${console}/me-profile`, `${console}/api/version`, "/console", "/console/sign-in"])
    expect((await request.get(address)).status(), address).toBe(404);
  // This one needs the console's part of the database.
  expect((await request.get(`${console}/set-up/not-a-real-link`)).status()).toBe(410);
});

test("a live error reaches Sentry", async ({ page }) => {
  test.skip(process.env.SEND_TEST_ERROR !== "true", "Only when asked for");
  await page.goto("/");
  const accepted = page.waitForResponse(
    (response) =>
      response.url().includes("/envelope/") && Boolean(response.request().postData()?.includes('"type":"event"')),
  );
  await page.evaluate(() => {
    setTimeout(() => {
      throw new Error("Live check for asha@example.com on +91 98470 12345");
    }, 0);
  });
  expect((await accepted).status()).toBe(200);
});
