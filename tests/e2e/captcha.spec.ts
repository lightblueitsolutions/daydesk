import { expect, test, type Page } from "./test";
import { expectSamePicture, holdStill } from "../pictures/compare";
import { cloudflareBox } from "./captcha";
import { expectEasyToUse } from "./easy-to-use";
import { sizes } from "./same-picture";
import { box, codeIn, newCustomer, newestEmailTo, password, signIn, sql } from "./people";
import { newProductAdmin, productId } from "./product-admin";
import { captchaSitePort, sitePort } from "./stand-ins";

// The other tests run without Cloudflare's keys, as preview links do. This copy of the site has both.
test.use({ baseURL: `http://127.0.0.1:${captchaSitePort}` });

const notSure =
  "We couldn't check that you aren't a robot. Reload the page and try again, or use “Sign in another way”.";
const problem = (page: Page) => page.getByRole("alert").filter({ hasText: /\w/ });
const question = (page: Page) => page.getByRole("button", { name: "Verify you are human" });
const runs = (page: Page) => page.evaluate(() => (window as unknown as { captchaRuns: number }).captchaRuns);

test("a person signs in without noticing the check", async ({ page }) => {
  const person = await (await newCustomer()).add("employee");
  await cloudflareBox(page, "passes");
  const refused: string[] = [];
  page.on("console", (message) => message.type() === "error" && refused.push(message.text()));
  // Sooner than the check is done.
  await signIn(page, person.username);
  await expect(page).toHaveURL("/work-my");
  expect(refused).toEqual([]);
});

test("a wrong password gets a new check, so the next try works", async ({ page }) => {
  const person = await (await newCustomer()).add("employee");
  await cloudflareBox(page, "passes");
  await signIn(page, person.username, "wrong-1");
  await expect(problem(page)).toHaveText("Sign-in details incorrect. 2 tries left before a 15-minute wait.");
  await expect.poll(() => runs(page)).toBe(2);
  await box(page, "Password").fill(password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL("/work-my");
});

test("a lost connection gets a new check too", async ({ page, context }) => {
  const person = await (await newCustomer()).add("employee");
  await cloudflareBox(page, "passes");
  await page.goto("/sign-in");
  await box(page, "Username or email").fill(person.username);
  await box(page, "Password").fill(password);
  await context.setOffline(true);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByText("Couldn't reach DayDesk. Check your connection and try again.")).toBeVisible();
  await context.setOffline(false);
  await box(page, "Password").fill(password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL("/work-my");
});

test("empty boxes are told at once and use up no check", async ({ page }) => {
  await cloudflareBox(page, "passes");
  await page.goto("/sign-in");
  await expect.poll(() => runs(page)).toBe(1);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByText("Enter your password.")).toBeVisible();
  expect(await runs(page)).toBe(1);
});

test("when Cloudflare asks something, the form waits for the answer", async ({ page }) => {
  const person = await (await newCustomer()).add("employee");
  await cloudflareBox(page, "asks");
  await signIn(page, person.username);
  await expect(question(page)).toBeVisible();
  await expect(page.getByRole("button", { name: "Sign in", exact: true })).toBeDisabled();
  await question(page).click();
  await expect(page).toHaveURL("/work-my");
});

test("someone may take their time over the question", async ({ page }) => {
  const person = await (await newCustomer()).add("employee");
  await cloudflareBox(page, "asks");
  await page.clock.install();
  await signIn(page, person.username);
  await expect(question(page)).toBeVisible();
  await page.clock.fastForward(60_000);
  await expect(page.getByRole("button", { name: "Sign in", exact: true })).toBeDisabled();
  await question(page).click();
  await expect(page).toHaveURL("/work-my");
});

for (const does of ["asks", "silent"] as const)
  test(`the other ways in stay open while the form waits: ${does}`, async ({ page }) => {
    const person = await (await newCustomer()).add("employee");
    await cloudflareBox(page, does);
    const sent: string[] = [];
    page.on("request", (request) => request.method() === "POST" && sent.push(new URL(request.url()).pathname));
    await signIn(page, person.username);
    await expect(page.getByRole("button", { name: "Sign in", exact: true })).toBeDisabled();
    await page.getByRole("link", { name: "Sign in another way" }).click();
    await expect(page.getByRole("heading", { name: "Sign in another way" })).toBeVisible({ timeout: 3000 });
    // Coming back finds a form that works, and leaving it sent nothing.
    await cloudflareBox(page, "passes");
    await page.getByRole("link", { name: "Back to sign-in" }).click();
    await expect(page.getByRole("button", { name: "Sign in", exact: true })).toBeEnabled();
    expect(sent.filter((path) => path === "/sign-in")).toEqual([]);
  });

test("a robot that skips the page is refused, and uses up nobody's tries", async ({ browser, baseURL }) => {
  const person = await (await newCustomer()).add("employee");
  const context = await browser.newContext({ javaScriptEnabled: false, baseURL });
  const page = await context.newPage();
  for (let time = 0; time < 4; time++) {
    await signIn(page, person.username, time % 2 ? password : "wrong-1");
    await expect(problem(page)).toHaveText(notSure);
    await expect(box(page, "Username or email")).toHaveValue(person.username);
  }
  // An unknown name gets the same words.
  await signIn(page, `nobody.${Date.now()}`, "wrong-1");
  await expect(problem(page)).toHaveText(notSure);
  expect(await sql("select from app.limits where key like '%' || $1", [person.id])).toEqual([]);
  expect(await sql("select from public.sessions where user_id = $1", [person.id])).toEqual([]);
});

test("behind a firewall that stops Cloudflare, an emailed code is the way in", async ({ page }) => {
  const person = await (await newCustomer()).add("employee");
  await cloudflareBox(page, "blocked");
  await signIn(page, person.username);
  await expect(problem(page)).toHaveText(notSure);
  await page.getByRole("link", { name: "Sign in another way" }).click();
  await expect(page.getByRole("heading", { name: "Sign in another way" })).toBeVisible();
  await box(page, "Username or email").fill(person.username);
  await page.getByRole("button", { name: "Email me a code" }).click();
  await box(page, "Code").fill(codeIn(await newestEmailTo(person.email)));
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL("/work-my");
});

test("once Cloudflare can be reached again, the next try works without a reload", async ({ page }) => {
  const person = await (await newCustomer()).add("employee");
  await cloudflareBox(page, "blocked");
  await signIn(page, person.username);
  await expect(problem(page)).toHaveText(notSure);
  await cloudflareBox(page, "passes");
  await box(page, "Password").fill(password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL("/work-my");
});

test("a site key that Cloudflare refuses is reported", async ({ page }) => {
  await cloudflareBox(page, "wrong-key");
  const report = page.waitForRequest((request) => (request.postData() ?? "").includes("400020"));
  await page.goto("/sign-in");
  await report;
});

test("Vercel's own address, which Cloudflare refuses on purpose, isn't reported", async ({ page, baseURL }) => {
  // Vercel takes a picture there after each release.
  const vercel = "https://made-up.vercel.app";
  await page.route(`${vercel}/**`, async (route) => {
    const { pathname, search } = new URL(route.request().url());
    await route.fulfill({ response: await route.fetch({ url: `${baseURL}${pathname}${search}`, maxRedirects: 0 }) });
  });
  const reports: string[] = [];
  page.on("request", (request) => {
    const words = request.postData();
    if (words?.includes("Cloudflare refuses")) reports.push(words);
  });
  await cloudflareBox(page, "wrong-key");
  await page.goto(`${vercel}/sign-in`);
  await expect.poll(() => runs(page)).toBe(1);
  await page.waitForTimeout(1000);
  expect(reports).toEqual([]);
});

for (const theme of ["light", "dark"] as const)
  for (const size of ["desktop", "phone"] as const)
    test(`the page looks as it does without the check: ${theme}, ${size}`, async ({ page, browser }) => {
      const open = async (at: Page, port: number) => {
        await at.setViewportSize(sizes[size]);
        await at.emulateMedia({ colorScheme: theme });
        await at.goto(`http://127.0.0.1:${port}/sign-in`);
        await box(at, "Username or email").fill("arjun.m");
        await holdStill(at);
      };
      await cloudflareBox(page, "passes");
      await open(page, captchaSitePort);
      await expect.poll(() => runs(page)).toBe(1);
      const without = await (await browser.newContext()).newPage();
      await open(without, sitePort);
      await expectSamePicture(page, without, { brand: ".brandside", form: ".formside .card" });
      await cloudflareBox(page, "asks");
      await open(page, captchaSitePort);
      await expect(question(page)).toBeVisible();
      await expectEasyToUse(page, "the page with a question");
      const { bottom, left } = await question(page).evaluate((shown) => shown.getBoundingClientRect().toJSON());
      const button = (await page.getByRole("button", { name: "Sign in", exact: true }).boundingBox())!;
      expect(button.y - bottom).toBeGreaterThanOrEqual(8);
      expect(button.x).toBeCloseTo(left, 0);
    });

test.describe("the console", () => {
  const consoleSite = `http://product.admin.console.localhost:${captchaSitePort}`;
  const fill = async (page: Page, email: string) => {
    await page.goto(`${consoleSite}/sign-in`);
    await box(page, "Email").fill(email);
    await box(page, "Product ID").fill(await productId());
    await box(page, "Password").fill(password);
  };
  const go = (page: Page) => page.getByRole("button", { name: "Continue" }).click();

  test("checks its sign-in too, and lets Cloudflare in on that page only", async ({ page, request }) => {
    const admin = await newProductAdmin();
    await cloudflareBox(page, "passes");
    const refused: string[] = [];
    page.on("console", (message) => refused.push(message.text()));
    await fill(page, admin.email);
    // Sooner than the check is done.
    await go(page);
    await expect(page.getByRole("heading", { name: "Authenticator code" })).toBeVisible();
    expect(refused).toEqual([]);
    const rules = async (path: string) =>
      (
        await request.get(`http://127.0.0.1:${captchaSitePort}${path}`, {
          headers: { host: new URL(consoleSite).host },
        })
      ).headers()["content-security-policy"];
    expect(await rules("/sign-in")).toMatch(
      /^default-src 'none'; script-src 'sha256-[^' ]+' https:\/\/challenges\.cloudflare\.com; style-src 'sha256-[^' ]+'; frame-src https:\/\/challenges\.cloudflare\.com;/,
    );
    expect(await rules("/sign-in/authenticator")).not.toContain("cloudflare");
  });

  test("waits for the answer when Cloudflare asks something", async ({ page }) => {
    const admin = await newProductAdmin();
    await cloudflareBox(page, "asks");
    await page.clock.install();
    await fill(page, admin.email);
    await go(page);
    await expect(page.getByRole("button", { name: "Checking…" })).toBeVisible();
    await page.clock.runFor(30_000);
    await question(page).click();
    await expect(page.getByRole("heading", { name: "Authenticator code" })).toBeVisible();
  });

  test("refuses a robot, and doesn't count it as a wrong try", async ({ page }) => {
    const admin = await newProductAdmin();
    await cloudflareBox(page, "blocked");
    await page.clock.install();
    for (let time = 0; time < 6; time++) {
      await fill(page, admin.email);
      await go(page);
      await page.clock.runFor(10_500);
      await expect(page.getByRole("alert")).toHaveText(
        "Couldn't check that you aren't a robot. Reload the page and try again.",
      );
      await expect(box(page, "Email")).toHaveValue(admin.email);
    }
    await cloudflareBox(page, "passes");
    await fill(page, admin.email);
    await expect(page.locator("[name=cf-turnstile-response]")).toHaveValue(/^passed/);
    await go(page);
    await expect(page.getByRole("heading", { name: "Authenticator code" })).toBeVisible();
  });
});
