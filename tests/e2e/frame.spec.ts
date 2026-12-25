import { expect, test, type Page } from "./test";
import { expectEasyToUse } from "./easy-to-use";
import { menuGroup, menuLink } from "./menu";
import { tooSmall } from "./phone";

const phone = { width: 360, height: 740 };

/** Opens a page and waits until it answers to clicks and keys. The clock shows only from then on. */
async function visit(page: Page, address: string) {
  await page.goto(address);
  await expect(page.locator(".topbar .tclock")).toHaveText(/\d\d:\d\d/);
}

/**
 * From here on nothing that is sent to a page arrives. Ask for it before the page opens: the browser needs a moment to
 * start stopping, and a form that is sent in that moment still gets through.
 */
const loseWhatIsSent = (page: Page, address: string) =>
  page.route(`**${address}`, (route) => (route.request().method() === "POST" ? route.abort() : route.fallback()));

const toast = (page: Page) => page.locator(".toast.on");

test("an address that doesn't exist shows Page not found with a button home", async ({ page }) => {
  const response = await page.goto("/no-such-page");
  expect(response?.status()).toBe(404);
  await expect(page).toHaveTitle("Not found · DayDesk");
  await expect(page.getByRole("heading", { name: "Page not found" })).toBeVisible();
  await expect(page.getByText("This page doesn't exist.")).toBeVisible();
  await page.getByRole("link", { name: "Go home" }).click();
  await expect(page).toHaveURL("/sign-in");
});

test("every menu link can be reached and opened with a keyboard alone", async ({ page }) => {
  await visit(page, "/fixtures/not-found");
  const focused = () =>
    page.evaluate(() => {
      const element = document.activeElement as HTMLElement;
      return {
        link: element.closest(".side") ? element.getAttribute("href") : null,
        ring: getComputedStyle(element).outlineStyle,
        done: Boolean(element.closest("main")),
      };
    });
  const reached = new Set<string>();
  for (let presses = 0; presses < 150; presses++) {
    await page.keyboard.press("Tab");
    const now = await focused();
    if (now.done) break;
    if (now.link) {
      expect(now.ring, `${now.link} shows where the keyboard is`).toBe("solid");
      reached.add(now.link);
    }
  }
  const all = await page.locator(".side a").evaluateAll((links) => links.map((link) => link.getAttribute("href")!));
  // The logo, eight buttons in the bar, two modules, and the four pages of the open group.
  expect(all).toHaveLength(15);
  expect([...reached].sort()).toEqual([...new Set(all)].sort());
});

test("the page the person is on is marked in the menu", async ({ page }) => {
  await visit(page, "/fixtures/teams");
  await expect(page.locator('.m-list [aria-current="page"] b')).toHaveText("Teams");
  await expect(page.locator('.m-bar [aria-current="true"]')).toHaveText("People");
  await expect(page.locator(".m-head")).toHaveText("Settings · People");
  await visit(page, "/fixtures/tasks");
  await expect(page.locator('.m-list [aria-current="page"] b')).toHaveText("All tasks");
  await expect(page.locator('.m-bar [aria-current="true"]')).toHaveText("Projects");
  await expect(page.locator('.m-modules [aria-current="true"]')).toHaveText("Work");
});

test("light or dark view follows the device, then the person's choice, and is remembered", async ({ page }) => {
  const view = () => page.evaluate(() => document.documentElement.dataset.theme);
  await page.emulateMedia({ colorScheme: "dark" });
  await visit(page, "/fixtures/not-found");
  expect(await view()).toBe("dark");
  await page.getByRole("button", { name: "Light view" }).click();
  expect(await view()).toBe("light");
  await expect(toast(page)).toHaveText("Light view");
  await expect(page.getByRole("button", { name: "Dark view" })).toBeVisible();
  await page.goto("/no-such-page");
  expect(await view()).toBe("light");
});

test("a group says what waits in it, and leads to its first page", async ({ page }) => {
  await visit(page, "/fixtures/work");
  await expect(menuGroup(page, "Time").locator(".m-count")).toHaveText("18");
  // Nine projects are nine projects: nothing waits.
  await expect(menuGroup(page, "Projects").locator(".m-count")).toHaveCount(0);
  await menuGroup(page, "Projects").click();
  await expect(page).toHaveURL("/sign-in?next=%2Fwork-projects");
});

test("Ctrl K goes to search, and Enter opens the results", async ({ page }) => {
  await visit(page, "/fixtures/not-found");
  await page.keyboard.press("Control+k");
  await expect(page.getByRole("searchbox", { name: "Search" })).toBeFocused();
  await page.keyboard.type("Meera P");
  await page.keyboard.press("Enter");
  // Nobody is signed in here, so the page asks for that first and keeps the search.
  await expect(page).toHaveURL("/sign-in?next=%2Fsearch%3Fq%3DMeera%2BP");
});

test("the clock ticks in the chosen location's time zone", async ({ page }) => {
  await page.clock.install({ time: "2026-12-22T11:40:30+05:30" });
  await visit(page, "/fixtures/not-found");
  const clock = page.locator(".topbar .tclock");
  await expect(clock).toHaveText("11:40IST");
  await page.clock.runFor(31_000);
  await expect(clock).toHaveText("11:41IST");
  await page.getByRole("combobox", { name: "Location" }).first().selectOption({ label: "Dubai" });
  await expect(clock).toHaveText(/^10:11/);
  await expect(toast(page)).toHaveText("Showing Dubai Office only");
  await page.reload();
  await expect(page.getByRole("combobox", { name: "Location" }).first()).toHaveValue("dubai");
});

test("Refresh asks for fresh data and keeps the page as it was", async ({ page }) => {
  await visit(page, "/fixtures/not-found");
  await page.getByRole("searchbox", { name: "Search" }).fill("Half a na");
  const asked = page.waitForRequest((request) => request.url().includes("/fixtures/not-found"));
  await page.getByRole("button", { name: "Refresh" }).click();
  await asked;
  await expect(toast(page)).toHaveText("Refreshed");
  await expect(page.getByRole("searchbox", { name: "Search" })).toHaveValue("Half a na");
});

for (const [what, act] of [
  ["Refresh", (page: Page) => page.getByRole("button", { name: "Refresh" }).click()],
  [
    "another location",
    (page: Page) => page.getByRole("combobox", { name: "Location" }).first().selectOption({ label: "Dubai" }),
  ],
] as const) {
  test(`${what} without internet says so and keeps the page`, async ({ page, context }) => {
    await visit(page, "/fixtures/teams");
    await page.getByRole("button", { name: "New team" }).click();
    await page.keyboard.press("Escape");
    await context.setOffline(true);
    await act(page);
    await expect(toast(page)).toHaveText("No internet. Check the connection and try again.");
    await expect(page.getByRole("heading", { name: "Teams" }).first()).toBeVisible();
    await expect(page.getByRole("combobox", { name: "Location" }).first()).toHaveValue("");
  });
}

test("a Sign Out that fails says so, and the person stays where they are", async ({ page }) => {
  await loseWhatIsSent(page, "/fixtures/not-found");
  await visit(page, "/fixtures/not-found");
  await page.getByRole("button", { name: "Sign out", exact: true }).click();
  await expect(toast(page)).toHaveText("Couldn't sign out. Try again.");
  await page.getByRole("button", { name: /Arjun · DEX-0101/ }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Sign Out" }).click();
  await expect(toast(page)).toHaveText("Couldn't sign out. Try again.");
  // Above the open panel, not hidden under it.
  expect(await page.evaluate(() => document.querySelector(".toast")!.matches(":popover-open"))).toBe(true);
  await expect(page.getByRole("heading", { name: "Page not found" })).toBeVisible();
});

test("the first Tab offers to skip the menu", async ({ page }) => {
  await visit(page, "/fixtures/teams");
  await page.keyboard.press("Tab");
  await expect(page.getByRole("link", { name: "Skip to the page" })).toBeFocused();
  await page.keyboard.press("Enter");
  await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: "New team" })).toBeFocused();
});

test("the search box shows when the keyboard is in it", async ({ page }) => {
  await visit(page, "/fixtures/teams");
  await page.getByRole("searchbox").focus();
  expect(await page.locator(".hsearch").evaluate((box) => getComputedStyle(box).outlineStyle)).toBe("solid");
});

test("a new version shows the update bar, and Update loads it", async ({ page }) => {
  await page.clock.install();
  await visit(page, "/fixtures/not-found");
  await expect(page.getByText("New update available")).toHaveCount(0);
  await page.route("**/api/version", (route) => route.fulfill({ json: { version: "newer" } }));
  await page.clock.runFor(5 * 60_000 + 1000);
  await expect(page.getByRole("status").filter({ hasText: "New update available" })).toBeVisible();
  const loaded = page.waitForEvent("load");
  await page.getByRole("button", { name: "Update" }).click();
  await loaded;
});

test("a closed banner stays closed", async ({ page }) => {
  await visit(page, "/fixtures/not-found");
  await page.getByRole("button", { name: "Close banner" }).click();
  await expect(page.locator(".topban")).toHaveCount(0);
  // Not even for a moment: the server already leaves it out.
  await page.addInitScript(() =>
    new MutationObserver(() => {
      if (document.querySelector(".topban")) document.documentElement.dataset.flashed = "yes";
    }).observe(document, { childList: true, subtree: true }),
  );
  await page.reload();
  await expect(page.getByRole("heading", { name: "Page not found" })).toBeVisible();
  await expect(page.locator(".topban")).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.dataset.flashed)).toBeUndefined();
});

for (const theme of ["light", "dark"] as const) {
  test(`${theme} view: every screen and panel can be read, and every control has a name`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: theme });
    for (const scene of ["not-found", "teams", "loading", "empty", "error"]) {
      await visit(page, `/fixtures/${scene}`);
      await expectEasyToUse(page, scene);
    }
    await visit(page, "/fixtures/teams");
    for (const [panel, name] of [
      ["Notifications", /^Notifications/],
      ["Profile", /Arjun · DEX-0101/],
      ["New team", "New team"],
    ] as const) {
      await page.getByRole("button", { name }).click();
      await expect(page.getByRole("dialog", { name: panel })).toBeVisible();
      await expectEasyToUse(page, panel);
      await page.keyboard.press("Escape");
    }
  });
}

test("the bell shows what is waiting and stops counting it", async ({ page }) => {
  await visit(page, "/fixtures/not-found");
  const bell = page.getByRole("button", { name: /^Notifications/ });
  await expect(bell).toHaveText("7");
  await bell.click();
  const panel = page.getByRole("dialog", { name: "Notifications" });
  await expect(panel.getByRole("link")).toHaveCount(7);
  await page.keyboard.press("Escape");
  await expect(panel).toBeHidden();
  await expect(bell).toHaveText("");
  await expect(bell).toBeFocused();
});

test("the profile panel shows who is signed in, with Sign Out", async ({ page }) => {
  await visit(page, "/fixtures/not-found");
  await page.getByRole("button", { name: /Arjun · DEX-0101/ }).click();
  const panel = page.getByRole("dialog", { name: "Profile" });
  await expect(panel.getByRole("link", { name: "My profile" })).toHaveAttribute("href", "/me-profile");
  await panel.getByRole("button", { name: "Sign Out" }).click();
  await expect(page).toHaveURL("/");
});

test.describe("a pop-up form", () => {
  const popup = (page: Page) => page.getByRole("dialog", { name: "New team" });
  const open = async (page: Page) => {
    await visit(page, "/fixtures/teams");
    await page.getByRole("button", { name: "New team" }).click();
    return popup(page);
  };

  test("a mistake is explained under its field, and nothing typed is lost", async ({ page }) => {
    const form = await open(page);
    await form.getByLabel("Manager").selectOption("Rahul Varma");
    await form.getByRole("button", { name: "Save" }).click();
    await expect(form.getByLabel("Name")).toHaveAccessibleDescription("Enter a name.");
    await expect(form.getByLabel("Name")).toBeFocused();
    await expect(form.getByLabel("Name")).toHaveAttribute("aria-invalid", "true");
    await expect(form.getByLabel("Manager")).toHaveValue("Rahul Varma");
  });

  test("Save says it is saving, then closes with a short message", async ({ page }) => {
    const form = await open(page);
    await form.getByLabel("Name").fill("Night desk");
    await form.getByRole("button", { name: "Save" }).click();
    await expect(form.getByRole("button", { name: "Saving…" })).toBeDisabled();
    await expect(form).toBeHidden();
    await expect(toast(page)).toHaveText("Team created");
    await expect(page.locator(".toast")).not.toHaveClass(/\bon\b/);
  });

  test("a failed save keeps the form open with everything typed", async ({ page }) => {
    await loseWhatIsSent(page, "/fixtures/teams");
    const form = await open(page);
    await form.getByLabel("Name").fill("Night desk");
    await form.getByRole("button", { name: "Save" }).click();
    await expect(form.getByRole("alert")).toContainText("Couldn't save.");
    await expect(form.getByLabel("Name")).toHaveValue("Night desk");
    await expect(form.getByRole("button", { name: "Save" })).toBeEnabled();
  });

  test("it closes with Escape, the cross and Cancel, and gives the keyboard back", async ({ page }) => {
    const form = await open(page);
    const ways: (() => Promise<void>)[] = [
      () => page.keyboard.press("Escape"),
      () => form.getByRole("button", { name: "Close" }).click(),
      () => form.getByRole("button", { name: "Cancel" }).click(),
      () => page.mouse.click(5, 5),
    ];
    for (const close of ways) {
      await expect(form).toBeVisible();
      await close();
      await expect(form).toBeHidden();
      await expect(page.getByRole("button", { name: "New team" })).toBeFocused();
      await page.keyboard.press("Enter");
    }
  });

  test("selecting text and letting go outside keeps it open", async ({ page }) => {
    const form = await open(page);
    await form.getByLabel("Name").fill("Night desk");
    const name = (await form.getByLabel("Name").boundingBox())!;
    await page.mouse.move(name.x + 60, name.y + 10);
    await page.mouse.down();
    await page.mouse.move(5, 5);
    await page.mouse.up();
    await expect(form.getByLabel("Name")).toHaveValue("Night desk");
    await expect(form.getByText("You haven't saved what you typed.")).toBeHidden();
  });

  test("leaving with unsaved typing asks once", async ({ page }) => {
    const form = await open(page);
    await form.getByLabel("Name").fill("Night desk");
    await page.keyboard.press("Escape");
    await expect(form.getByText("You haven't saved what you typed.")).toBeVisible();
    await form.getByRole("button", { name: "Keep editing" }).click();
    await expect(form.getByLabel("Name")).toHaveValue("Night desk");
    await expect(form.getByLabel("Name")).toBeFocused();
    await expect(form.getByRole("button", { name: "Save" })).toBeEnabled();
    await page.evaluate(() => (document.activeElement as HTMLElement).blur());
    await page.keyboard.press("Escape");
    await form.getByRole("button", { name: "Leave without saving" }).click();
    await expect(form).toBeHidden();
  });

  test("asking to leave can't be answered by accident", async ({ page }) => {
    const form = await open(page);
    const question = form.getByText("You haven't saved what you typed.");
    await form.getByLabel("Name").fill("Night desk");
    await page.keyboard.press("Escape");
    await page.keyboard.press("Escape");
    await expect(question).toBeVisible();
    await expect(form.getByRole("button", { name: "Keep editing" })).toBeFocused();
    for (const again of [
      () => form.getByRole("button", { name: "Close" }).dblclick(),
      () => page.mouse.dblclick(5, 5),
      () => form.getByRole("button", { name: "Cancel" }).dblclick(),
    ]) {
      if (await form.getByRole("button", { name: "Keep editing" }).isVisible())
        await form.getByRole("button", { name: "Keep editing" }).click();
      await again();
      await page.waitForTimeout(100);
      await expect(form.getByLabel("Name")).toHaveValue("Night desk");
    }
  });

  test("nothing can be typed while it is saving", async ({ page }) => {
    const form = await open(page);
    await form.getByLabel("Name").fill("Night desk");
    await page.keyboard.press("Enter");
    await expect(form.getByRole("button", { name: "Saving…" })).toBeVisible();
    await page.keyboard.type(" lost words");
    expect(await form.locator("input").inputValue()).toBe("Night desk");
  });

  test("a save that leads to another page isn't called a failure", async ({ page }) => {
    const form = await open(page);
    let failed = false;
    await page.exposeFunction("sawFailure", () => (failed = true));
    await page.evaluate(() =>
      new MutationObserver(() => {
        if (document.body.innerText.includes("Couldn't save"))
          (window as unknown as { sawFailure(): void }).sawFailure();
      }).observe(document.body, { childList: true, subtree: true, characterData: true }),
    );
    await form.getByLabel("Name").fill("Signed out meanwhile");
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL("/fixtures/not-found");
    await expect(form).toBeHidden();
    expect(failed).toBe(false);
  });

  test("after a failed save the keyboard is on the problem", async ({ page }) => {
    await loseWhatIsSent(page, "/fixtures/teams");
    const form = await open(page);
    await form.getByLabel("Name").fill("Night desk");
    await page.keyboard.press("Enter");
    await expect(form.getByRole("alert")).toBeFocused();
  });

  test("the keyboard stays inside while it is open", async ({ page }) => {
    const form = await open(page);
    for (let presses = 0; presses < 12; presses++) {
      await page.keyboard.press("Tab");
      const outside = await page.evaluate(
        () => document.activeElement !== document.body && !document.activeElement?.closest("dialog"),
      );
      expect(outside).toBe(false);
    }
    await expect(form).toBeVisible();
  });
});

test("a screen that fails says so, and Try again brings it back", async ({ page }) => {
  await visit(page, "/fixtures/crash");
  const problem = page.getByRole("alert").filter({ hasText: "Couldn't load this page." });
  await expect(problem).toContainText("We've logged it for support.");
  await expect(page.locator(".m-bar")).toBeVisible();
  await problem.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByText("Loaded after trying again")).toBeVisible();
});

test("a table row opens its record by click and by keyboard", async ({ page }) => {
  for (const how of ["click", "keyboard"]) {
    await visit(page, "/fixtures/teams");
    const row = page.getByRole("row", { name: /Accounts/ });
    if (how === "click") {
      const cell = (await row.getByText("Head Office, Mumbai Branch").boundingBox())!;
      await page.mouse.click(cell.x + 5, cell.y + 5);
    } else {
      await row.getByRole("link", { name: "Accounts" }).focus();
      await page.keyboard.press("Enter");
    }
    await expect(page).toHaveURL("/fixtures/not-found");
  }
});

test.describe("on a phone", () => {
  test.use({ viewport: phone, hasTouch: true });

  test("the menu slides in, closes, and takes nobody by surprise", async ({ page }) => {
    await visit(page, "/fixtures/not-found");
    const menu = page.locator(".side");
    const link = page.getByRole("link", { name: "Working now" });
    await expect(link).toBeHidden();
    await page.getByRole("button", { name: "Open menu" }).click();
    await expect(link).toBeVisible();
    await expect(menu.getByRole("combobox", { name: "Location" })).toBeVisible();
    await expect(menu.locator(".tclock")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(link).toBeHidden();
    await page.getByRole("button", { name: "Open menu" }).click();
    await page.mouse.click(350, 400);
    await expect(link).toBeHidden();
    await page.getByRole("button", { name: "Open menu" }).click();
    await menu.getByRole("link", { name: "Settings" }).click();
    await expect(link).toBeHidden();
  });

  test("a tap on a group shows its pages, and the menu stays until one is chosen", async ({ page }) => {
    await visit(page, "/fixtures/not-found");
    const title = page.locator(".m-head");
    await page.getByRole("button", { name: "Open menu" }).click();
    await expect(title).toHaveText("Overview");
    await menuGroup(page, "Logs").click();
    await expect(title).toHaveText("Logs");
    await expect(page).toHaveURL("/fixtures/not-found");
    await menuGroup(page, "Me").click();
    await expect(title).toHaveText("Me");
    await menuGroup(page, "Devices").click();
    await menuLink(page, "Uninstall requests").click();
    await expect(page).toHaveURL("/sign-in?next=%2Fmon-uninstall");

    await visit(page, "/fixtures/teams");
    await page.getByRole("button", { name: "Open menu" }).click();
    await expect(title).toHaveText("Settings · People");
    await menuGroup(page, "Data").click();
    await expect(title).toHaveText("Settings · Data");
    await menuLink(page, "Audit Trail").click();
    await expect(page).toHaveURL("/sign-in?next=%2Fset-audit");
  });

  test("the menu works with a keyboard", async ({ page }) => {
    await visit(page, "/fixtures/not-found");
    const button = page.getByRole("button", { name: "Open menu" });
    await expect(button).toHaveAttribute("aria-expanded", "false");
    await button.focus();
    await page.keyboard.press("Enter");
    await expect(button).toHaveAttribute("aria-expanded", "true");
    const inside = () => page.evaluate(() => Boolean(document.activeElement?.closest(".side")));
    await expect.poll(inside).toBe(true);
    for (let presses = 0; presses < 5; presses++) {
      await page.keyboard.press("Tab");
      expect(await inside()).toBe(true);
    }
    await page.keyboard.press("Escape");
    await expect(button).toBeFocused();
  });

  test("search opens over the bar and works", async ({ page }) => {
    await visit(page, "/fixtures/not-found");
    await page.getByRole("searchbox", { name: "Search" }).click();
    await expect
      .poll(async () => (await page.getByRole("searchbox", { name: "Search" }).boundingBox())!.width)
      .toBeGreaterThan(250);
    await page.keyboard.type("Meera");
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL("/sign-in?next=%2Fsearch%3Fq%3DMeera");
  });

  test("a pop-up fills the screen", async ({ page }) => {
    await visit(page, "/fixtures/teams");
    await page.getByRole("button", { name: "New team" }).click();
    expect(await page.locator(".ov .box").boundingBox()).toEqual({ x: 0, y: 0, ...phone });
  });
});

for (const width of [360, 768]) {
  test(`at ${width} px nothing scrolls sideways and everything tapped is at least 44 px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 740 });
    for (const address of ["/fixtures/not-found", "/fixtures/teams", "/fixtures/error", "/no-such-page"]) {
      await (address.startsWith("/fixtures") ? visit(page, address) : page.goto(address));
      expect(await page.evaluate(() => document.documentElement.scrollWidth), address).toBe(width);
      expect(await tooSmall(page.locator("body")), address).toEqual([]);
      const menu = page.getByRole("button", { name: "Open menu" });
      if (await menu.isVisible()) {
        await menu.click();
        await expect(page.locator(".side")).toBeVisible();
        expect(await tooSmall(page.locator(".side")), `${address} menu`).toEqual([]);
      }
    }
    await visit(page, "/fixtures/teams");
    await page.getByRole("button", { name: "New team" }).click();
    expect(await tooSmall(page.getByRole("dialog"))).toEqual([]);
  });
}
