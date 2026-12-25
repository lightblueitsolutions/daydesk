import { randomBytes, randomInt } from "node:crypto";
import { expect, test, type Page } from "./test";
import { expectReadable } from "./easy-to-use";
import { box, codeIn, emailsTo, newCustomer, newestEmailTo, password, sql } from "./people";
import {
  appCode,
  consoleHost,
  consoleSite,
  fingerprint,
  newProductAdmin,
  part,
  productId,
  signedIn,
} from "./product-admin";
import { sitePort } from "./stand-ins";

const incorrect = "Sign-in details incorrect";
const alert = (page: Page) => page.getByRole("alert");

async function firstStep(page: Page, email: string, id: string, secret = password) {
  await page.goto(`${consoleSite}/sign-in`);
  await box(page, "Email").fill(email);
  await box(page, "Product ID").fill(id);
  await box(page, "Password").fill(secret);
  await page.getByRole("button", { name: "Continue" }).click();
}

test.describe("the console's own address", () => {
  const ask = (request: import("@playwright/test").APIRequestContext, host: string, path: string) =>
    request.get(`http://127.0.0.1:${sitePort}${path}`, { headers: { host }, maxRedirects: 0 });

  test("is the only place where the console opens, and nothing else opens there", async ({ request }) => {
    for (const path of [
      "/console",
      "/console/sign-in",
      "/console/customers/new",
      "/CONSOLE/sign-in",
      "/%63onsole/sign-in",
    ])
      expect((await ask(request, `monitor.localhost:${sitePort}`, path)).status(), path).toBe(404);
    const elsewhere = ["/me-profile", "/forgot-password", "/api/version", "/api/device/enrol", "/fixtures/teams"];
    for (const path of [
      ...elsewhere,
      "/console",
      "/console/sign-in",
      "/icon.svg",
      "/_next/static/x.js",
      "/connect-ai",
    ]) {
      const answer = await ask(request, consoleHost, path);
      expect(answer.status(), path).toBe(404);
      expect(await answer.text(), path).toBe("Not found");
    }
    expect((await ask(request, consoleHost, "/sign-in")).status()).toBe(200);
  });

  test("tells search engines and browsers to keep nothing", async ({ request }) => {
    const answer = await ask(request, consoleHost, "/sign-in");
    const headers = answer.headersArray();
    const only = (name: string) => {
      const found = headers.filter((header) => header.name.toLowerCase() === name).map((header) => header.value);
      expect(found, name).toHaveLength(1);
      return found[0];
    };
    expect(only("content-security-policy")).toMatch(
      /^default-src 'none'; script-src 'sha256-[^' ]+'; style-src 'sha256-/,
    );
    expect(only("content-security-policy")).toContain("frame-ancestors 'none'");
    expect(only("cache-control")).toBe("no-store");
    expect(only("referrer-policy")).toBe("no-referrer");
    expect(only("x-robots-tag")).toBe("noindex, nofollow");
    expect(only("strict-transport-security")).toContain("max-age=63072000");
    const robots = await ask(request, consoleHost, "/robots.txt");
    expect(await robots.text()).toBe("User-agent: *\nDisallow: /\n");
  });

  test("loads nothing from anywhere, and no page of the product names it", async ({ page }) => {
    const asked: string[] = [];
    const refused: string[] = [];
    page.on("request", (request) => asked.push(request.url()));
    page.on("console", (message) => refused.push(message.text()));
    await page.goto(`${consoleSite}/sign-in`);
    expect(asked).toEqual([`${consoleSite}/sign-in`]);
    await expect(page.locator("img, svg, link")).toHaveCount(0);
    // The page's own style and script are let in.
    await box(page, "Password").fill("seen");
    await page.getByRole("button", { name: "Show" }).click();
    await expect(box(page, "Password")).toHaveAttribute("type", "text");
    await expect(page.locator("body")).toHaveCSS("max-width", "1400px");
    expect(refused).toEqual([]);
    await page.goto("/sign-in");
    expect(await page.content()).not.toContain("admin.console");
  });

  test("refuses a form that another site sends", async ({ request }) => {
    for (const from of ["cross-site", "same-site", undefined]) {
      const answer = await request.post(`http://127.0.0.1:${sitePort}/sign-in`, {
        headers: { host: consoleHost, ...(from && { "sec-fetch-site": from }) },
        form: { email: "a@b.test", product_id: "x", password: "x" },
      });
      expect(answer.status()).toBe(403);
    }
  });

  test("answers a form it can't read like any wrong form, with the same strict headers", async ({ request }) => {
    const answer = await request.post(`http://127.0.0.1:${sitePort}/sign-in`, {
      headers: { host: consoleHost, "sec-fetch-site": "same-origin" },
      data: { email: "a@b.test" },
    });
    expect(answer.status()).toBe(422);
    expect(await answer.text()).toContain(incorrect);
    expect(answer.headers()["content-security-policy"]).toContain("default-src 'none'");
  });
});

test.describe("console sign-in", () => {
  test("takes the email, Product ID and password, then the authenticator, then the emailed code", async ({
    page,
    context,
  }) => {
    const admin = await newProductAdmin();
    await firstStep(page, admin.email, await productId());
    await expect(page.getByRole("heading", { name: "Authenticator code" })).toBeVisible();
    // The last step can't be reached from here.
    await page.goto(`${consoleSite}/`);
    await expect(page).toHaveURL(`${consoleSite}/sign-in`);
    await page.goto(`${consoleSite}/sign-in/authenticator`);
    await box(page, "Authenticator code").fill(await admin.code());
    await page.getByRole("button", { name: "Continue" }).click();

    // When the email couldn't be sent, nothing says that it was.
    await page.goto(`${consoleSite}/sign-in/email-code?say=not-sent`);
    await expect(alert(page)).toHaveText("We couldn't send the email. Try again.");
    await expect(page.getByText("We sent")).toHaveCount(0);

    const email = await newestEmailTo(admin.email);
    expect(email.subject).toMatch(/^Admin console sign-in code: \d{6}$/);
    await box(page, "Emailed code").fill("000000");
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(alert(page)).toHaveText(incorrect);
    await box(page, "Emailed code").fill(codeIn(email));
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page.getByRole("heading", { name: "Customers" })).toBeVisible();
    await expect(page.locator("header")).toContainText(`Admin console · DayDesk · ${await productId()}`);

    const cookies = (await context.cookies(`https://${consoleHost}`)).filter(({ name }) => name.includes("daydesk"));
    expect(cookies.map(({ name }) => name)).toEqual(["__Host-daydesk-console"]);
    expect(cookies[0]).toMatchObject({ httpOnly: true, secure: true, sameSite: "Strict", path: "/" });

    await page.getByRole("button", { name: "Sign out" }).click();
    await expect(page.getByText("You are signed out.")).toBeVisible();
    await context.addCookies(cookies);
    await page.goto(`${consoleSite}/`);
    await expect(page).toHaveURL(/\/sign-in\?say=ended$/);
  });

  test("says the same for every wrong part, and never which one", async ({ page }) => {
    const admin = await newProductAdmin();
    const id = await productId();
    for (const [email, typed, secret] of [
      [admin.email, id, "Wrong-pass-1"],
      [admin.email, id.toLowerCase(), password],
      ["nobody@mail.test", id, password],
    ] as const) {
      await firstStep(page, email, typed, secret);
      await expect(alert(page)).toHaveText(incorrect);
      await expect(box(page, "Email")).toHaveValue(email);
      await expect(box(page, "Product ID")).toHaveValue("");
    }
    await firstStep(page, admin.email, id);
    await box(page, "Authenticator code").fill("000000");
    await page.getByRole("button", { name: "Continue" }).click();
    await expect(alert(page)).toHaveText(incorrect);
    expect(await emailsTo(admin.email)).toEqual([]);
  });

  test("a customer's Super Admin can't get in", async ({ page }) => {
    const owner = await (await newCustomer()).add("super_admin");
    await firstStep(page, owner.email, await productId());
    await expect(alert(page)).toHaveText(incorrect);
  });

  test("locks for 30 minutes after 5 wrong passwords and emails the Product Admins", async ({ page }) => {
    const admin = await newProductAdmin();
    for (let i = 0; i < 5; i++) {
      await firstStep(page, admin.email, await productId(), "wrong");
      await expect(alert(page)).toHaveText(i < 4 ? incorrect : "Too many tries. Try again in 30 minutes.");
    }
    const email = await newestEmailTo(admin.email);
    expect(email.subject).toBe("Admin console: sign-in locked");
    await firstStep(page, admin.email, await productId());
    await expect(alert(page)).toHaveText("Too many tries. Try again in 30 minutes.");
  });

  test("a backup code stands in for the authenticator, once", async ({ page }) => {
    const admin = await newProductAdmin();
    await sql("insert into public.platform_backup_codes (admin_id, code_hash) values ($1, $2)", [
      admin.id,
      fingerprint("abcde23456"),
    ]);
    for (const works of [true, false]) {
      await firstStep(page, admin.email, await productId());
      await box(page, "Authenticator code").fill("ABCDE 23456");
      await page.getByRole("button", { name: "Continue" }).click();
      if (works) await expect(page.getByRole("heading", { name: "Emailed code" })).toBeVisible();
      else await expect(alert(page)).toHaveText(incorrect);
    }
  });
});

test("a new Product Admin sets themselves up with their link and the Product ID", async ({ page }) => {
  const code = randomBytes(32).toString("base64url");
  const email = `new.${randomInt(1e8)}@mail.test`;
  await sql("select app.invite_product_admin($1)", [fingerprint(code)]);
  await page.goto(`${consoleSite}/set-up/${code}`);
  const fill = async (id: string, wanted = "Long-made-up-1") => {
    await box(page, "Product ID").fill(id);
    await box(page, "Name").fill("Binu Thomas");
    await box(page, "Email").fill(email);
    await box(page, "Password").fill(wanted);
    await box(page, "Password again").fill(wanted);
    await page.getByRole("button", { name: "Continue" }).click();
  };
  await fill("wrong");
  await expect(alert(page)).toHaveText(incorrect);
  await fill(await productId(), "small-made-up-1");
  await expect(page.getByText("Use a capital letter, a small letter and a digit.")).toBeVisible();
  await expect(box(page, "Email")).toHaveValue(email);
  await fill(await productId());
  await expect(page.getByRole("img", { name: "QR code for the authenticator app" })).toBeVisible();
  const secret = (await page.locator("code").innerText()).replaceAll(" ", "");
  await expectReadable(page, "authenticator set-up");
  await box(page, "Authenticator code").fill("000000");
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(alert(page)).toHaveText("Code incorrect. Use the newest code in the app.");
  await box(page, "Authenticator code").fill(appCode(secret));
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.locator("li code")).toHaveCount(10);
  await page.getByLabel("I have saved these codes").check();
  await page.getByRole("button", { name: "Finish" }).click();
  await expect(page.getByText("You are set up. Sign in now.")).toBeVisible();
  await page.goto(`${consoleSite}/set-up/${code}`);
  await expect(page.getByRole("heading", { name: "This link has ended" })).toBeVisible();

  await firstStep(page, email, await productId(), "Long-made-up-1");
  await sql("update public.platform_admins set authenticator_step = 0 where email = $1", [email]);
  await box(page, "Authenticator code").fill(appCode(secret));
  await page.getByRole("button", { name: "Continue" }).click();
  await box(page, "Emailed code").fill(codeIn(await newestEmailTo(email)));
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("heading", { name: "Customers" })).toBeVisible();
});

test.describe("customers", () => {
  const fillCustomer = async (page: Page, name: string, email: string) => {
    await box(page, "Company name").fill(name);
    await box(page, "Short name").fill(name.split(" ")[0]!);
    await box(page, "Monitored device seats").fill("10");
    await box(page, "Work seats").fill("5");
    await box(page, "Price").selectOption("custom");
    await box(page, "Price for one monitored device a month").fill("450");
    await box(page, "Price for one Work user a month").fill("90");
    await box(page, "First name").fill("Nila");
    await box(page, "Last name").fill("Rao");
    await box(page, "Super Admin's email").fill(email);
    await box(page, "Super Admin's mobile number").fill("+91 00000 00000");
    await box(page, "Confirmed on").fill("2026-12-20");
    await box(page, "Confirmed by").fill("Nila Rao");
  };

  test("a new customer's Super Admin gets an invitation; an email already used is refused and nothing is lost", async ({
    page,
    context,
  }) => {
    await signedIn(context, await newProductAdmin());
    const number = randomInt(1e8);
    const name = `Lakeview ${number} Traders`;
    const used = await (await newCustomer()).add("super_admin");
    await page.goto(`${consoleSite}/customers/new`);
    await expectReadable(page, "new customer");
    await fillCustomer(page, name, used.email);
    await page.getByRole("button", { name: "Create customer" }).click();
    await expect(alert(page)).toHaveText(
      "Couldn't create the customer: this email is already used. Use another email.",
    );
    await expect(box(page, "Company name")).toHaveValue(name);
    const email = `nila.${number}@mail.test`;
    await box(page, "Super Admin's email").fill(email);
    await page.getByRole("button", { name: "Create customer" }).click();
    await expect(page.getByRole("status")).toHaveText("Customer created. The invitation is on its way.");
    await expect(page.getByRole("heading", { name })).toBeVisible();

    // The same form once more, as when the first answer never came. It can't promise an email.
    const [first] = await sql<{ id: string }>("select id from app.console_requests where answer ->> 'email' = $1", [
      email,
    ]);
    await page.goto(`${consoleSite}/customers/new`);
    await fillCustomer(page, name, email);
    await page
      .locator("input[name=request]")
      .evaluate((input, id) => ((input as HTMLInputElement).value = id), first!.id);
    await page.getByRole("button", { name: "Create customer" }).click();
    await expect(page.getByRole("status")).toHaveText(
      "Customer created. If the invitation doesn't arrive, send it again below.",
    );

    const invitation = await newestEmailTo(email);
    expect(invitation.subject).toBe(`${name}: your DayDesk invitation`);
    const link = invitation.text.match(/\/invite\/[\w-]+/)![0];
    await page.goto(link);
    await expect(page.getByText(name).first()).toBeVisible();
    await expect(box(page, "Username")).toHaveValue(`nila.${number}`);
  });

  test("a wrong box is explained beside the box", async ({ page, context }) => {
    await signedIn(context, await newProductAdmin());
    await page.goto(`${consoleSite}/customers/new`);
    await fillCustomer(page, "Kaveri Test", "kaveri@mail.test");
    await box(page, "Monitored device seats").fill("0");
    await page.getByRole("button", { name: "Create customer" }).click();
    await expect(page.locator("#device_seats-problem")).toHaveText("Enter a whole number that fits the plan.");
    await expect(box(page, "Monitored device seats")).toHaveAttribute("aria-invalid", "true");
  });

  test("a change needs an authenticator code from the last 5 minutes", async ({ page, context }) => {
    const admin = await newProductAdmin();
    const customer = await newCustomer(`Lock ${randomInt(1e8)}`);
    await signedIn(context, admin, 5);
    await page.goto(`${consoleSite}/customers/${customer.id}`);
    const lock = part(page, "Lock this customer");
    await lock.locator("summary").click();
    await lock.getByLabel("Authenticator code").fill("000000");
    await lock.getByRole("button", { name: "Lock" }).click();
    await expect(alert(page)).toHaveText("Authenticator code incorrect. Nothing was changed.");
    const status = () => sql("select status from public.entities where id = $1", [customer.id]);
    expect(await status()).toEqual([{ status: "active" }]);
    await lock.getByLabel("Authenticator code").fill(await admin.code());
    await lock.getByRole("button", { name: "Lock" }).click();
    await expect(page.getByRole("status")).toHaveText("Customer locked.");
    expect(await status()).toEqual([{ status: "locked" }]);
    // For the next 5 minutes no code is asked for.
    const open = part(page, "Unlock this customer");
    await open.locator("summary").click();
    await expect(open.getByLabel("Authenticator code")).toHaveCount(0);
    await open.getByRole("button", { name: "Unlock" }).click();
    await expect(page.getByRole("status")).toHaveText("Customer unlocked.");
  });

  test("an invoice is added, then paid; a plan is changed; a term is renewed", async ({ page, context }) => {
    await signedIn(context, await newProductAdmin());
    const customer = await newCustomer(`Pay ${randomInt(1e8)}`);
    await sql(
      `insert into public.subscriptions (entity_id, plan, device_seats, work_seats, price, device_price, work_price, currency,
         term_start, term_end) values ($1, 'both', 10, 5, 'custom', 450, 90, 'INR', '2026-12-01', '2027-11-30')`,
      [customer.id],
    );
    await page.goto(`${consoleSite}/customers/${customer.id}`);
    const invoice = part(page, "Add an invoice");
    await invoice.locator("summary").click();
    await invoice.getByLabel("Invoice number").fill("DD-1");
    await invoice.getByLabel("Amount").fill("4950");
    await invoice.getByLabel("Due on").fill("2026-12-08");
    await invoice.getByLabel("Covers until").fill("2026-12-31");
    await invoice.getByRole("button", { name: "Add invoice" }).click();
    await expect(page.getByRole("status")).toHaveText("Invoice added.");
    const row = page.getByRole("row").filter({ hasText: "DD-1" });
    await expect(row).toContainText("₹4,950");

    const pay = part(page, "Record a payment");
    await pay.locator("summary").click();
    await pay.getByLabel("Paid on").fill("2026-12-10");
    await pay.getByLabel("Payment reference").fill("4111 1111 1111 1111");
    await pay.getByRole("button", { name: "Record payment" }).click();
    await expect(page.locator("#reference-problem")).toContainText("Never a card or account number.");
    await pay.getByLabel("Payment reference").fill("NEFT 7781");
    await pay.getByRole("button", { name: "Record payment" }).click();
    await expect(row).toContainText("NEFT 7781");
    await expect(pay).toHaveCount(0);

    const plan = part(page, "Change the plan");
    await plan.locator("summary").click();
    await plan.getByLabel("Monitored device seats").fill("12");
    await plan.getByRole("button", { name: "Save plan" }).click();
    await expect(page.getByRole("status")).toHaveText("Plan changed.");
    await expect(page.locator("dd").nth(2)).toContainText("12 monitored device seats at ₹450, 5 Work seats at ₹90");

    // Shared devices get their own seats and price, and the boxes say what is set up already.
    await sql(
      `insert into public.devices (entity_id, sequence, windows_name, windows_version, program_version, seat_state, device_use,
         ownership, location_id, area_id)
       select $1, n, 'PC-NAME-' || n, '10.0', '0.1.0', 'ok', case when n < 3 then 'shared' else 'multi_user' end, 'company',
         location_id, id from generate_series(1, 3) n, public.areas where entity_id = $1`,
      [customer.id],
    );
    await page.goto(`${consoleSite}/customers/${customer.id}`);
    await plan.locator("summary").click();
    await expect(plan).toContainText(
      "For devices used by one person or several people. 0 when the plan is Work. Set up now: 1.",
    );
    await expect(plan).toContainText("a shared device takes a free monitored seat. Set up now: 2.");
    // It has no price of its own yet, so it costs as much as the others.
    await expect(plan.getByLabel("Price for one shared device a month")).toHaveValue("");
    await plan.getByLabel("Monitored device seats").fill("10");
    await plan.getByLabel("Shared device seats").fill("2");
    await plan.getByLabel("Price for one shared device a month").fill("200");
    await plan.getByRole("button", { name: "Save plan" }).click();
    await expect(page.getByRole("status")).toHaveText("Plan changed.");
    await expect(page.locator("dd").nth(2)).toContainText(
      "10 monitored device seats at ₹450, 2 shared device seats at ₹200, 5 Work seats at ₹90",
    );

    const renew = part(page, "Renew");
    await renew.locator("summary").click();
    await renew.getByLabel("Months").fill("12");
    await renew.getByRole("button", { name: "Renew" }).click();
    await expect(page.getByRole("status")).toHaveText("Renewed until 30 Nov 2028.");
    await page.goto(`${consoleSite}/activity`);
    await expect(page.getByRole("row").filter({ hasText: "Subscription renewed" }).first()).toBeVisible();
  });

  test("the list can be searched and filtered, and works on a phone", async ({ page, context }) => {
    await signedIn(context, await newProductAdmin());
    const name = `Zebra ${randomInt(1e8)}`;
    await newCustomer(name);
    for (const width of [1280, 360]) {
      await page.setViewportSize({ width, height: 740 });
      await page.goto(`${consoleSite}/`);
      await expect(page.getByRole("columnheader")).toHaveText([
        "Organisation name",
        "Organisation ID",
        "Status",
        "Current plan",
        "Subscription term",
        "End date",
        "Payment dates",
        "Subscriber since",
      ]);
      await box(page, "Name or Organisation ID").fill(name);
      await page.getByRole("button", { name: "Show" }).click();
      await expect(page.getByRole("row")).toHaveCount(2);
      const wide = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
      expect(wide).toBeLessThanOrEqual(0);
      await expectReadable(page, `customers at ${width}`);
    }
    await box(page, "Name or Organisation ID").fill("no such customer");
    await page.getByRole("button", { name: "Show" }).click();
    await expect(page.getByText("No customers found.")).toBeVisible();
    await box(page, "Name or Organisation ID").fill("4820193756");
    await page.getByRole("button", { name: "Show" }).click();
    await expect(page.getByRole("row").nth(1)).toContainText("2 Nov 2026 to 1 Nov 2027, 12 months");
    await context.grantPermissions(["clipboard-read", "clipboard-write"], { origin: consoleSite });
    await page.getByRole("button", { name: "Copy" }).click();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe("4820193756");
  });
});

test("without a list price the console says where to set it, and the prices can be saved", async ({
  page,
  context,
}) => {
  const admin = await newProductAdmin();
  await signedIn(context, admin);
  const noPrices =
    "update public.platform_settings set device_list_price = null, shared_list_price = null, work_list_price = null, device_lowest_price = null, shared_lowest_price = null, work_lowest_price = null, yearly_discount_percent = 0";
  await sql(noPrices);
  try {
    const customer = await newCustomer(`List ${randomInt(1e8)}`);
    await sql(
      `insert into public.subscriptions (entity_id, plan, device_seats, work_seats, price, device_price, work_price, currency, term_start, term_end)
       values ($1, 'both', 10, 5, 'custom', 450, 90, 'INR', current_date - 10, current_date + 20)`,
      [customer.id],
    );
    const useListPrice = async () => {
      await page.goto(`${consoleSite}/customers/${customer.id}`);
      const plan = part(page, "Change the plan");
      await plan.locator("summary").click();
      await box(plan, "Price").selectOption("list");
      await plan.getByRole("button", { name: "Save plan" }).click();
    };
    await useListPrice();
    await expect(alert(page)).toHaveText(
      "There is no list price yet. Set it on the Prices page, or choose a custom price.",
    );

    await page.goto(`${consoleSite}/prices`);
    const typed = {
      "List price for one monitored device a month": "600",
      "List price for one shared device a month": "250.5",
      "List price for one Work user a month": "120.5",
      "Lowest custom price for one monitored device a month": "400",
      "Lowest custom price for one shared device a month": "",
      "Lowest custom price for one Work user a month": "",
      "Discount for 12 months or more, in percent": "5",
    };
    for (const [label, value] of Object.entries(typed)) await box(page, label).fill(value);
    await page.getByRole("button", { name: "Save" }).click();
    await expect(page.getByRole("status")).toHaveText("Saved.");
    await page.goto(`${consoleSite}/prices`);
    for (const [label, value] of Object.entries(typed)) await expect(box(page, label)).toHaveValue(value);

    await useListPrice();
    await expect(page.getByRole("status")).toHaveText("Plan changed.");
    expect(
      await sql(
        "select device_price::float, shared_price::float, work_price::float from public.subscriptions where entity_id = $1",
        [customer.id],
      ),
    ).toEqual([{ device_price: 600, shared_price: 250.5, work_price: 120.5 }]);
  } finally {
    await sql(noPrices);
  }
});

test("usage, prices, activity and backup codes open, and show no person's name", async ({ page, context }) => {
  const admin = await newProductAdmin();
  await signedIn(context, admin);
  const name = `Usage ${randomInt(1e8)}`;
  await (await newCustomer(name)).add("employee", { firstName: "Bindu" });
  await page.goto(`${consoleSite}/usage`);
  await expect(page.getByText(/customers? in all/)).toBeVisible();
  await expect(page.getByRole("columnheader").filter({ hasText: "seats used" })).toHaveText([
    "Monitored device seats used",
    "Shared device seats used",
    "Work seats used",
  ]);
  await expect(page.getByRole("row").filter({ hasText: name })).toContainText(/0 of 0\s*0 of 0/);
  expect(await page.content()).not.toContain("Bindu");
  await expectReadable(page, "usage");

  await page.goto(`${consoleSite}/prices`);
  await box(page, "List price for one monitored device a month").fill("abc");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.locator("#device_list_price-problem")).toHaveText("Enter an amount such as 450 or 450.50.");
  await expectReadable(page, "prices");

  await page.goto(`${consoleSite}/backup-codes`);
  await page.getByRole("button", { name: "Make 10 new codes" }).click();
  await expect(page.locator("li code")).toHaveCount(10);
  await expectReadable(page, "backup codes");
  expect(await sql("select from public.platform_backup_codes where admin_id = $1", [admin.id])).toHaveLength(10);

  await page.goto(`${consoleSite}/activity`);
  await expect(page.getByRole("row").filter({ hasText: "New backup codes made" }).first()).toContainText(admin.name);
  await expectReadable(page, "activity");
});
