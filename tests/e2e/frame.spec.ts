import { expect, test, type Page } from "./test";
import { expectEasyToUse } from "./easy-to-use";
import { menuArea, menuLink } from "./menu";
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
  // The logo, four areas in the bar, and the 22 pages of Monitor.
  expect(all).toHaveLength(27);
  expect([...reached].sort()).toEqual([...new Set(all)].sort());
});

test("the page the person is on is marked in the menu, and stays in sight", async ({ page }) => {
  const areas = page.locator('.m-bar [aria-current="true"]');
  const here = page.locator('.m-list [aria-current="page"]');
  await visit(page, "/fixtures/teams");
  await expect(areas).toHaveText("Settings");
  await expect(here).toHaveText("Teams");
  await expect(page.locator(".m-head > :not(button)")).toHaveText(["Settings", "Demo Exports Private Limited"]);
  await visit(page, "/fixtures/tasks");
  await expect(areas).toHaveText("Work");
  await expect(here).toHaveText("All tasks");
  await expect(page.locator(".m-head > :not(button)")).toHaveText(["Work", "work.daydesk.in"]);
  // In a low window the list is longer than the menu.
  await page.setViewportSize({ width: 1280, height: 400 });
  await visit(page, "/fixtures/sign-ins");
  await expect(here).toHaveText("Failed sign-ins");
  await expect(here).toBeInViewport({ ratio: 1 });
  await expect(menuLink(page, "Yesterday's summary")).not.toBeInViewport();
});

test("the menu shrinks to icons and opens again, and the device remembers it", async ({ page }) => {
  await visit(page, "/fixtures/work");
  const room = () => page.locator("main").evaluate((main) => main.getBoundingClientRect().left);
  const name = menuLink(page, "Timesheets").locator(".m-name");
  /** What the eye finds there: the name hangs over the page, or it is cut away. */
  const seen = () => name.evaluate((element) => getComputedStyle(element).clipPath === "none");
  expect(await room()).toBe(296);
  await expect(page.locator(".m-title").first()).toBeVisible();

  await page.getByRole("button", { name: "Show icons only" }).click();
  expect(await room()).toBe(96);
  await expect(page.locator(".m-title").first()).toBeHidden();
  expect(await seen()).toBe(false);
  // Every page is still there by its name, and what waits is still counted.
  await expect(page.getByRole("link", { name: "Timesheets" })).toBeVisible();
  await expect(menuLink(page, "Timesheets").locator(".m-count")).toHaveText("12");
  await expectEasyToUse(page, "The menu with icons only");

  // The name comes under the mouse and for the keyboard, beside its own icon, and is not cut off by the menu.
  const beside = () =>
    expect(async () => {
      const [icon, words] = [await menuLink(page, "Timesheets").boundingBox(), await name.boundingBox()];
      expect(Math.abs(icon!.y + icon!.height / 2 - (words!.y + words!.height / 2))).toBeLessThan(2);
      const middle = [words!.x + words!.width / 2, words!.y + words!.height / 2] as const;
      await name.evaluate((element) => (element.style.pointerEvents = "auto"));
      const top = await page.evaluate(([x, y]) => document.elementFromPoint(x, y)?.textContent, middle);
      expect(top).toBe("Timesheets");
      expect(await seen()).toBe(true);
    }).toPass({ timeout: 3000 });
  await menuLink(page, "Timesheets").hover();
  await beside();
  await page.mouse.move(700, 400);
  expect(await seen()).toBe(false);
  await menuLink(page, "Recurring and checklists").focus();
  await page.keyboard.press("Tab");
  expect(await seen()).toBe(true);
  // The buttons have a name beside them too, and nothing in the narrow columns is cut off or moves sideways.
  for (const button of ["Show names", "Switch light or dark", "Sign out"]) {
    const one = page.locator(".side").getByRole("button", { name: button });
    await one.hover();
    const [icon, words] = [await one.boundingBox(), await one.locator(".m-name").boundingBox()];
    expect(words!.x).toBeGreaterThanOrEqual(icon!.x + icon!.width);
    expect(words!.width).toBeGreaterThan(60);
    expect(Math.abs(icon!.y + icon!.height / 2 - (words!.y + words!.height / 2))).toBeLessThan(2);
  }
  await menuLink(page, "Timesheets")
    .locator(".m-count")
    .evaluate((count) => (count.textContent = "1234"));
  const inside = await page.locator(".m-list").evaluate((list) => {
    const count4 = [...list.querySelectorAll(".m-count")].find((one) => one.textContent === "1234")!;
    const [box, count] = [list, count4].map((one) => one.getBoundingClientRect());
    return list.scrollWidth <= list.clientWidth && count!.left >= box!.left && count!.right <= box!.right;
  });
  expect(inside).toBe(true);

  // Also in a low window, when the list is scrolled under the keyboard or the mouse.
  await page.setViewportSize({ width: 1280, height: 330 });
  const scroll = (top: number) => page.locator(".m-list").evaluate((list, to) => (list.scrollTop = to), top);
  await scroll(60);
  await beside();
  await menuLink(page, "Timesheets").hover();
  await scroll(65);
  await beside();
  await page.setViewportSize({ width: 1280, height: 800 });

  // It comes back like that, from the first moment on: nothing jumps.
  const html = await (await page.request.get("/fixtures/teams")).text();
  expect(html).toContain('class="shell icons"');
  await visit(page, "/fixtures/teams");
  expect(await room()).toBe(96);
  await page.getByRole("button", { name: "Show names" }).click();
  expect(await room()).toBe(296);
  await page.reload();
  await expect(page.getByRole("button", { name: "Show icons only" })).toBeVisible();
});

test("light or dark view follows the device, then the person's choice, and is remembered", async ({ page }) => {
  const view = () => page.evaluate(() => document.documentElement.dataset.theme);
  await page.emulateMedia({ colorScheme: "dark" });
  await visit(page, "/fixtures/not-found");
  expect(await view()).toBe("dark");
  const change = page.getByRole("button", { name: "Switch light or dark" });
  await change.click();
  expect(await view()).toBe("light");
  await expect(toast(page)).toHaveText("Light view");
  await page.goto("/no-such-page");
  expect(await view()).toBe("light");
});

test("an area leads to its first page, and an outlined number only counts", async ({ page }) => {
  await visit(page, "/fixtures/work");
  await expect(menuLink(page, "Timesheets").locator(".m-count")).toHaveClass("m-count");
  // Nine projects are nine projects: nothing waits.
  await expect(menuLink(page, "Projects").locator(".m-count")).toHaveClass("m-count total");
  await expect(menuArea(page, "Work")).toHaveAttribute("href", "/work-home");
  await menuArea(page, "Me").click();
  await expect(page).toHaveURL("/sign-in?next=%2Fme-profile");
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

  test("the menu is whole there, also for someone who shrank it on this device", async ({ page, context }) => {
    await context.addCookies([{ name: "left-menu", value: "icons", url: test.info().project.use.baseURL! }]);
    await visit(page, "/fixtures/not-found");
    await page.getByRole("button", { name: "Open menu" }).click();
    await expect(page.locator(".m-title").first()).toBeVisible();
    const name = menuLink(page, "Working now").locator(".m-name");
    expect(await name.evaluate((element) => getComputedStyle(element).clipPath)).toBe("none");
    await expect(page.getByRole("button", { name: "Show names" })).toBeHidden();
    await menuLink(page, "Uninstall requests").click();
    await expect(page).toHaveURL("/sign-in?next=%2Fmon-uninstall");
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
