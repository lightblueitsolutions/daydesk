import { expect, test } from "@playwright/test";

test("the front page opens without an error", async ({ page }) => {
  const problems: string[] = [];
  page.on("pageerror", (error) => problems.push(error.message));
  page.on("console", (message) => message.type() === "error" && problems.push(message.text()));
  await page.goto("/");
  await expect(page).toHaveTitle("DayDesk");
  await expect(page.getByRole("heading", { name: "DayDesk" })).toBeVisible();
  expect(problems).toEqual([]);
});

test("the site says which version is live, and nobody stores the answer", async ({ request }) => {
  const response = await request.get("/api/version");
  expect(await response.json()).toEqual({ version: "test" });
  expect(response.headers()["cache-control"]).toContain("no-store");
});

test("every answer carries the safety headers", async ({ request }) => {
  for (const address of ["/", "/api/version", "/no-such-page"]) {
    const headers = (await request.get(address)).headers();
    expect(headers["strict-transport-security"]).toBe("max-age=63072000; includeSubDomains");
    expect(headers["x-content-type-options"]).toBe("nosniff");
    expect(headers["referrer-policy"]).toBe("strict-origin-when-cross-origin");
    expect(headers["content-security-policy"]).toContain("frame-ancestors 'none'");
    expect(headers["content-security-policy"]).toContain("default-src 'self'");
    expect(headers["x-powered-by"]).toBeUndefined();
  }
});
