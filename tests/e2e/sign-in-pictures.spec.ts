import { expect, test, type Browser, type Page } from "@playwright/test";
import { expectSamePicture, holdStill, openPrototype, type Theme } from "../pictures/compare";
import { expectEasyToUse } from "./easy-to-use";
import { box, codeOf, invitationFor, newCustomer, openAsDemoPerson, signIn } from "./people";

// Under 641 px the product's boxes and buttons are bigger, for fingers (03-screens.md section 11). There the pictures were
// compared by eye, and the test checks the rest.
const sizes = { desktop: { width: 1280, height: 800 }, phone: { width: 390, height: 844 } };
type Size = keyof typeof sizes;

/** Takes the prototype's own controls and sample words out, and keeps their space. */
async function openPrototypePage(browser: Browser, address: string, theme: Theme, size: Size) {
  const page = await openPrototype(browser, address, { theme, viewport: sizes[size], signedOut: true });
  await page.evaluate(() => {
    // Two-factor and the checklist come with M0.5 and M0.7.
    for (const line of document.querySelectorAll("form .muted")) line.remove();
    for (const part of document.querySelectorAll<HTMLElement>('[data-act="si-back"], .brandside > .small'))
      part.style.visibility = "hidden";
    for (const box of document.querySelectorAll("input")) box.placeholder = "";
  });
  return page;
}

async function openProduct(page: Page, address: string, theme: Theme, size: Size) {
  await page.setViewportSize(sizes[size]);
  await page.emulateMedia({ colorScheme: theme });
  await page.goto(address);
  await holdStill(page);
}

async function expectSame(page: Page, prototype: Page, size: Size, parts: Record<string, string>) {
  if (size === "desktop") return expectSamePicture(page, prototype, parts);
  const { width } = sizes.phone;
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
  for (const control of await page.locator("main").locator("a, button, input").filter({ visible: true }).all()) {
    // A tap on the words beside a tick box counts too.
    const inLabel = control.locator("xpath=self::*[@type='checkbox']/parent::label");
    const { height } = (await ((await inLabel.count()) ? inLabel : control).boundingBox())!;
    expect.soft(height, await control.evaluate((part) => part.outerHTML.slice(0, 80))).toBeGreaterThanOrEqual(44);
  }
}

for (const theme of ["light", "dark"] as const)
  for (const size of ["desktop", "phone"] as const) {
    test.describe(`${theme}, ${size}`, () => {
      test("Sign in", async ({ page, browser }) => {
        const prototype = await openPrototypePage(browser, "sign-in", theme, size);
        await openProduct(page, "/sign-in", theme, size);
        await box(page, "Username or email").fill("arjun.m");
        await expectEasyToUse(page, "the page");
        await expectSame(page, prototype, size, { brand: ".brandside", form: ".formside .card" });
      });

      test("Accept an invitation", async ({ page, browser }) => {
        const prototype = await openPrototypePage(browser, "invite", theme, size);
        const person = await (await newCustomer("Demo Exports Private Limited")).add("super_admin", { invited: true });
        await openProduct(page, await invitationFor(person), theme, size);
        await expectEasyToUse(page, "the page");
        await expectSame(page, prototype, size, { brand: ".brandside", form: ".formside .card" });
      });

      test("Expired invitation", async ({ page, browser }) => {
        const prototype = await openPrototypePage(browser, "invite-expired", theme, size);
        await openProduct(page, "/invite-expired", theme, size);
        await expectEasyToUse(page, "the page");
        await expectSame(page, prototype, size, { brand: ".brandside", form: ".formside .card" });
      });

      test("My profile", async ({ page, browser }) => {
        // Rahul is a manager whose details are the same in both, apart from a mobile number that nobody has here.
        const prototype = await openPrototype(browser, "me-profile", {
          theme,
          viewport: sizes[size],
          person: "40128375",
        });
        await prototype.addStyleTag({ content: ".topban { display: none !important }" });
        await prototype
          .locator("dd")
          .nth(4)
          .evaluate((mobile) => (mobile.textContent = "—"));
        await page.setViewportSize(sizes[size]);
        await page.emulateMedia({ colorScheme: theme });
        await openAsDemoPerson(page, "rahul.v");
        await expectEasyToUse(page, "My profile");
        await expectSame(page, prototype, size, { title: ".page-head", account: "main .card" });
      });

      test("Security and Sign-in", async ({ page, browser }) => {
        const prototype = await openPrototype(browser, "set-security", { theme, viewport: sizes[size] });
        await prototype.addStyleTag({ content: ".topban { display: none !important }" });
        await prototype.evaluate(() => {
          // Roles stand by kind and then by name here, and only a Super Admin has backup codes.
          const rows = [...document.querySelectorAll("table.t tbody tr")];
          rows[2]!.before(rows[3]!);
          document.querySelectorAll(".setrow .tx span")[1]!.textContent =
            "For a Super Admin's lost phone; each one keeps their own";
        });
        await page.setViewportSize(sizes[size]);
        await page.emulateMedia({ colorScheme: theme });
        await openAsDemoPerson(page, "arjun.m", "/set-security");
        await expectEasyToUse(page, "the page");
        await expectSame(page, prototype, size, { title: ".page-head", panels: "main .grid" });
      });

      test("Hand over Super Admin", async ({ page, browser }) => {
        const prototype = await openPrototype(browser, "set-handover", { theme, viewport: sizes[size] });
        await prototype.addStyleTag({ content: ".topban { display: none !important }" });
        // The next role is picked from a list here (03-screens.md, S50), in place of one tick box.
        await prototype.evaluate(() => {
          const list = document.querySelector("main .fld")!.cloneNode(true) as HTMLElement;
          list.querySelector(".hint")!.textContent = "You get it when the hand-over is finished.";
          document.querySelector("main label.row")!.replaceWith(list);
        });
        await page.setViewportSize(sizes[size]);
        await page.emulateMedia({ colorScheme: theme });
        await openAsDemoPerson(page, "arjun.m", "/set-handover");
        await expectEasyToUse(page, "the page");
        await expectSame(page, prototype, size, { title: ".page-head", button: "main .btn.pri" });
      });

      test("Two-factor", async ({ page }) => {
        // The prototype has no page for these. They stand on the sign-in card, which is compared above.
        const person = await (await newCustomer("Test Traders", { twoFactor: true })).add("super_admin");
        await page.setViewportSize(sizes[size]);
        await page.emulateMedia({ colorScheme: theme });
        await signIn(page, person.username);
        await expect(page.getByRole("heading", { name: "Set up two-factor" })).toBeVisible();
        await expect(page).toHaveTitle(/^Set up two-factor/);
        await expectEasyToUse(page, "setting it up");
        await box(page, "Code").fill(codeOf((await page.locator("main code").innerText()).replaceAll(" ", "")));
        await page.getByRole("button", { name: "Turn on" }).click();
        await expect(page.getByRole("heading", { name: "Backup codes" })).toBeVisible();
        await expectEasyToUse(page, "the backup codes");
        await page.context().clearCookies();
        await signIn(page, person.username);
        await expect(page.getByRole("heading", { name: "Two-factor code" })).toBeVisible();
        await expect(page).toHaveTitle(/^Two-factor code/);
        await expectEasyToUse(page, "the code");
      });
    });
  }
