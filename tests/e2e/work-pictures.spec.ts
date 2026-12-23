import { expect, test, type Browser, type Page } from "@playwright/test";
import {
  expectSamePart,
  expectSamePicture,
  expectSameWords,
  openPrototype,
  openScene,
  type Theme,
} from "../pictures/compare";
import { expectEasyToUse } from "./easy-to-use";

const desktop = { width: 1280, height: 1100 };
const phone = { width: 360, height: 740 };

/**
 * The prototype without what later milestones add: the board, table and Gantt views (M21), templates, repeats,
 * dependencies and own fields (M22), the timer (M23), expected apps (M24) and budgets (M26). It also has a "Blocked"
 * status, which the plan doesn't.
 */
async function openPrototypePage(browser: Browser, address: string, options: { theme: Theme; state?: string }) {
  const page = await openPrototype(browser, address, { ...options, viewport: desktop });
  const list = page.locator(".seg button", { hasText: "List" });
  if (await list.count()) await list.click();
  await page.evaluate(() => {
    const all = (selector: string) => [...document.querySelectorAll<HTMLElement>(selector)];
    document.querySelector(".runbar")?.remove();
    document.querySelector(".seg:has(svg)")?.remove();
    document.querySelector(".stack > .grid.g3")?.remove();
    const later = ["Save view", "From template", "Save as template", "Start", "Add dependency"];
    for (const button of all(".content .btn")) if (later.includes(button.textContent!.trim())) button.remove();
    for (const card of all(".split .card")) if (/^(Timer when|Expected apps)/.test(card.textContent!)) card.remove();
    for (const tab of all(".tabs button")) if (tab.textContent === "Time") tab.remove();
    for (const title of all(".card-title"))
      if (title.textContent === "Subtasks and checklist") title.textContent = "Subtasks";
    for (const name of all(".kv dt"))
      if (/^(Recurring|Blocked by|Container no\.|Buyer PO no\.)$/.test(name.textContent!)) {
        name.nextElementSibling!.remove();
        name.remove();
      }
    for (const choice of all("option")) if (choice.textContent === "Blocked") choice.remove();
    // 03-screens.md has the sentence without "Retry.", which the button beside it says.
    for (const words of all(".ban.danger b")) words.textContent = words.textContent!.replace(" Retry.", "");
  });
  return page;
}

/** What the prototype has no button for, although 05-decisions.md asks for it. */
const withoutExtras = (page: Page) =>
  page.evaluate(() => {
    for (const button of document.querySelectorAll<HTMLElement>(".page-head .btn, .split .card .btn"))
      if (button.textContent === "Edit" || (button.closest(".split") && button.textContent === "Archive"))
        button.remove();
  });

const whole = { page: "main.content", sidebar: ".tree", "top bar": "header.topbar" };

for (const theme of ["light", "dark"] as const) {
  test.describe(`${theme} view matches the prototype`, () => {
    for (const [scene, address, name] of [
      ["projects", "work-projects", "Projects"],
      ["tasks", "work-tasks", "All tasks"],
      ["project", "project-P001", "One project"],
      ["task", "task-P001-TSK-004", "One task"],
    ] as const) {
      test(name, async ({ page, browser }) => {
        const prototype = await openPrototypePage(browser, address, { theme });
        await openScene(page, scene, theme, desktop);
        await expectEasyToUse(page, name);
        await withoutExtras(page);
        await expectSamePicture(page, prototype, whole);
        if (scene !== "tasks")
          await expectSameWords(
            page,
            prototype,
            "main.content :is(h1, h2, th, td, .page-head, .li, .kv, .tabs, .chip)",
          );
      });

      for (const state of ["loading", "empty", "error"]) {
        // The prototype has a task that is empty; the product has tabs that are.
        if (scene === "task" && state !== "error") continue;
        if (scene === "project" && state === "loading") continue;
        test(`${name}, ${state}`, async ({ page, browser }) => {
          const prototype = await openPrototypePage(browser, address, { theme, state });
          await openScene(page, `${scene}-${state}`, theme, desktop);
          await withoutExtras(page);
          const part = scene === "project" || scene === "task" ? ".empty, .ban.danger" : "main.content";
          if (part === "main.content") await expectSamePicture(page, prototype, { page: part });
          await expectSameWords(page, prototype, "main.content :is(.empty, .ban)");
        });
      }
    }

    test("Comments and history", async ({ page, browser }) => {
      const prototype = await openPrototypePage(browser, "task-P001-TSK-004", { theme });
      await openScene(page, "task", theme, desktop);
      for (const tab of ["Comments", "History"]) {
        for (const one of [page, prototype]) await one.getByRole("tab", { name: new RegExp(`^${tab}`) }).click();
        await expectSamePart(page, prototype, tab, ".split .card");
        await expectSameWords(page, prototype, ".split .stack:first-child .li");
      }
    });

    test("New task", async ({ page, browser }) => {
      const prototype = await openPrototypePage(browser, "work-tasks", { theme });
      await openScene(page, "tasks", theme, desktop);
      for (const one of [page, prototype]) await one.getByRole("button", { name: "New task" }).click();
      await expectEasyToUse(page, "New task");
      await expectSamePart(page, prototype, "pop-up", ".ov.on .box");
      await expectSameWords(page, prototype, ".ov.on label");
    });

    test("New project", async ({ page, browser }) => {
      const prototype = await openPrototypePage(browser, "work-projects", { theme });
      await openScene(page, "projects", theme, desktop);
      for (const one of [page, prototype]) await one.getByRole("button", { name: "New project" }).click();
      await expectEasyToUse(page, "New project");
      // Without a template there is no first task to count days from. A due date stands there instead.
      await expect(page.getByRole("dialog").locator("label")).toHaveText([
        "Name",
        "Code",
        "Parent project (optional)",
        "Client",
        "Team",
        "Start date",
        "Due date",
        "Billable",
      ]);
      const heads = [page, prototype].map((one) => one.locator(".ov.on .box").boundingBox());
      const [ours, theirs] = await Promise.all(heads);
      expect([ours!.width, Math.abs(ours!.height - theirs!.height) < 4]).toEqual([theirs!.width, true]);
    });
  });
}

test("on a phone nothing is cut off", async ({ page }) => {
  for (const scene of [
    "projects",
    "projects-empty",
    "tasks",
    "tasks-none-match",
    "project",
    "project-empty",
    "project-archived",
    "task",
    "task-done",
  ]) {
    await openScene(page, scene, "light", phone);
    expect(await page.evaluate(() => document.documentElement.scrollWidth), scene).toBe(phone.width);
    await expectEasyToUse(page, scene);
  }
});
