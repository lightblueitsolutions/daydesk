import { expect, test, type Browser, type Page } from "./test";
import {
  expectSamePart,
  expectSamePicture,
  expectSameWords,
  openPrototype,
  openScene,
  type Theme,
} from "../pictures/compare";
import { expectEasyToUse } from "./easy-to-use";
import { menuParts } from "./menu";

const desktop = { width: 1280, height: 1100 };
const phone = { width: 360, height: 740 };

/**
 * The prototype has a "Blocked" status, which the plan doesn't.
 */
async function openPrototypePage(
  browser: Browser,
  address: string,
  { view, ...options }: { theme: Theme; state?: string; person?: string; view?: string },
) {
  const page = await openPrototype(browser, address, { ...options, viewport: desktop });
  await page.evaluate(() => {
    const tasks = (window as unknown as { D: { tasks: { status: string }[] } }).D.tasks;
    for (const task of tasks) if (task.status === "Blocked") task.status = "To do";
    (window as unknown as { rerender: () => void }).rerender();
  });
  if (view) await page.locator(".seg button", { hasText: view }).click();
  await page.evaluate(() => {
    const all = (selector: string) => [...document.querySelectorAll<HTMLElement>(selector)];
    document.querySelector(".kcol:nth-child(5)")?.remove();
    // Their words take two lines there, and are cut off below the first.
    for (const choice of all(".grid.g3 .seg button"))
      Object.assign(choice.style, { padding: "0 5px", whiteSpace: "nowrap" });
    // The prototype's own way out of a page that it shows empty on purpose.
    for (const button of all(".empty .btn")) if (button.textContent === "Back to normal view") button.remove();
    // A note to the people who build it, about lists that exist now.
    for (const note of all(".note")) if (note.textContent!.startsWith("Starter template task lists")) note.remove();
    for (const choice of all("option")) if (choice.textContent === "Blocked") choice.remove();
    // The product has 50 on a page.
    for (const row of all("tbody tr").slice(50)) row.remove();
    // The prototype leaves the head of a column of buttons empty. Only a screen reader notices.
    for (const head of all("th"))
      if (!head.textContent)
        head.innerHTML = `<span class="sr">${!document.querySelector("td .bar") ? "Actions" : document.querySelector("h1")!.textContent === "Budgets" ? "Share of the budget" : "Share of the estimate"}</span>`;
    // 03-screens.md says "Within" where the prototype has only the share.
    for (const badge of all("td .badge.success"))
      badge.lastChild!.textContent = badge
        .lastChild!.textContent!.replace(/^\d+%$/, "Within, $&")
        // One share is exactly 89.5%, and the prototype's sum loses a little of it on the way.
        .replace("89%", "90%");
    // 03-screens.md has the sentence without "Retry.", which the button beside it says.
    for (const words of all(".ban.danger b"))
      words.textContent = words
        .textContent!.replace(" Retry.", "")
        // My Work has a sentence of its own for a page that doesn't load.
        .replace("Couldn't start the timer. Check your connection.", "Couldn't load this page.")
        // The empty page of Task vs activity says this one, for the situation that it is about.
        .replace("Check not available: no device assigned.", "Couldn't load this page.")
        // A timesheet that can't be sent says this one, beside its button.
        .replace("Couldn't submit. 2 days have no entries.", "Couldn't load this page.")
        // Clients says this one in the pop-up that archives.
        .replace("This client has projects. Archive it instead.", "Couldn't load this page.");
  });
  return page;
}

/** What the prototype doesn't have: buttons that 05-decisions.md asks for, a way to the rest of a list, and names read aloud. */
const withoutExtras = (page: Page) =>
  page.evaluate(() => {
    for (const button of document.querySelectorAll<HTMLElement>(".page-head .btn, .split .card .btn"))
      if (button.textContent === "Edit" || (button.closest(".split") && button.textContent === "Archive"))
        button.remove();
    for (const extra of document.querySelectorAll(".split a.li, .kcard :is(.sr, .inp)")) extra.remove();
    // A day to choose and limits to change, which 03-screens.md asks for, and a way to take a name off a list.
    for (const extra of document.querySelectorAll(".page-head select, .page-head .btn, p .btn"))
      if (extra.matches("select, p *") || extra.textContent === "Change limits") extra.remove();
    // A box for the checklist under the one for subtasks, and a way to change what a list holds.
    document.querySelector('[aria-label="New checklist item"]')?.closest("form")!.remove();
    for (const button of document.querySelectorAll(".li > .btn, td > .btn, td > .row > .btn"))
      if (/^Edit(?! time with reason)/.test(button.getAttribute("aria-label") ?? button.textContent!)) {
        button.remove();
      }
    // A column of buttons that has none left.
    for (const table of document.querySelectorAll("table"))
      if (
        [...table.rows]
          .slice(1)
          .every((row) => !row.lastElementChild!.childElementCount && !row.lastElementChild!.textContent!.trim())
      )
        for (const row of table.rows) row.lastElementChild!.remove();
  });

const whole = { page: "main.content", ...menuParts, "top bar": "header.topbar" };

for (const theme of ["light", "dark"] as const) {
  test.describe(`${theme} view matches the prototype`, () => {
    for (const [scene, address, name] of [
      ["work", "work-home", "Work dashboard"],
      ["mine", "work-my", "My Work"],
      ["projects", "work-projects", "Projects"],
      ["tasks", "work-tasks", "All tasks"],
      ["project", "project-P001", "One project"],
      ["task", "task-P001-TSK-004", "One task"],
      ["timesheets", "work-timesheets", "Timesheets"],
      ["reports", "work-eod", "Daily report"],
      ["untagged", "work-untagged", "Untagged time"],
      ["checks", "work-check", "Task vs activity"],
      ["estimates", "work-estimates", "Estimated vs actual"],
      ["clients", "work-clients", "Clients"],
      ["rates", "work-rates", "Rates and Currencies"],
      ["budgets", "work-budgets", "Budgets"],
      ["recurring", "work-recurring", "Recurring and checklists"],
      ["templates", "work-templates", "Templates"],
      ["fields", "work-fields", "Fields, types and skills"],
      ["org", "work-org", "Org chart and archive"],
    ] as const) {
      // My Work is empty for the person whose pages the others are.
      const person = scene === "mine" ? "40129300" : undefined;
      test(name, async ({ page, browser }) => {
        const view = scene === "tasks" ? "List" : undefined;
        const prototype = await openPrototypePage(browser, address, { theme, person, view });
        await openScene(page, scene, theme, desktop);
        await expectEasyToUse(page, name);
        await withoutExtras(page);
        await expectSamePicture(page, prototype, scene === "mine" ? { page: whole.page } : whole);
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
        // Never empty as a whole: there are always types, and people. Each panel says for itself that it has nothing.
        if (["fields", "org", "rates"].includes(scene) && state === "empty") continue;
        test(`${name}, ${state}`, async ({ page, browser }) => {
          const prototype = await openPrototypePage(browser, address, { theme, state, person });
          await openScene(page, `${scene}-${state}`, theme, desktop);
          await withoutExtras(page);
          const part = scene === "project" || scene === "task" ? ".empty, .ban.danger" : "main.content";
          if (part === "main.content") await expectSamePicture(page, prototype, { page: part });
          await expectSameWords(page, prototype, "main.content :is(.empty, .ban)");
        });
      }
    }

    for (const [scene, address, name] of [
      ["timesheets-mine", "work-timesheets", "My timesheet"],
      ["reports-mine", "work-eod", "My daily report"],
    ] as const)
      test(name, async ({ page, browser }) => {
        const prototype = await openPrototypePage(browser, address, { theme, person: "40129300" });
        await openScene(page, scene, theme, desktop);
        await expectEasyToUse(page, name);
        await withoutExtras(page);
        await expectSamePicture(page, prototype, { page: whole.page });
        await expectSameWords(page, prototype, "main.content :is(h1, h2, th, td, .page-head, .li, .tabs, .row, .fld)");
      });

    for (const [view, words] of [
      ["Board", ".kcol"],
      ["Table", ":is(th, td)"],
      ["Gantt", ":is(.gl, .hd span, .legend)"],
    ] as const)
      test(`All tasks as ${view}`, async ({ page, browser }) => {
        const prototype = await openPrototypePage(browser, "work-tasks", { theme, view });
        await openScene(page, `tasks-${view.toLowerCase()}`, theme, desktop);
        await expectEasyToUse(page, view);
        await withoutExtras(page);
        await expectSamePicture(page, prototype, { page: whole.page });
        await expectSameWords(page, prototype, `main.content ${words}`);
      });

    test("Search", async ({ page, browser }) => {
      const prototype = await openPrototypePage(browser, "work-tasks", { theme });
      await prototype.locator("#q").fill("ra");
      await prototype.locator("#q").press("Enter");
      await openScene(page, "search", theme, desktop);
      await expectEasyToUse(page, "Search");
      await expectSamePicture(page, prototype, { page: whole.page });
    });

    test("Comments and history", async ({ page, browser }) => {
      const prototype = await openPrototypePage(browser, "task-P001-TSK-004", { theme });
      await openScene(page, "task", theme, desktop);
      for (const tab of ["Comments", "History"]) {
        for (const one of [page, prototype]) await one.getByRole("tab", { name: new RegExp(`^${tab}`) }).click();
        await expectSamePart(page, prototype, tab, ".split .card");
        await expectSameWords(page, prototype, ".split .stack:first-child .li");
      }
    });

    test("Time on a task", async ({ page, browser }) => {
      const prototype = await openPrototypePage(browser, "task-P001-TSK-004", { theme });
      await openScene(page, "task", theme, desktop);
      for (const one of [page, prototype]) await one.getByRole("tab", { name: "Time" }).click();
      await expectEasyToUse(page, "Time");
      await withoutExtras(page);
      await expectSamePart(page, prototype, "Time", ".split .card");
      await expectSameWords(page, prototype, ".split .stack:first-child :is(.kpi, th, td, .li)");
    });

    test("A running timer, and one that stopped by itself", async ({ page, browser }) => {
      const prototype = await openPrototypePage(browser, "work-my", { theme, person: "40129300" });
      await prototype.evaluate(() => {
        const { S, rerender } = window as unknown as { S: { timers: object }; rerender: () => void };
        S.timers = { "40129300": { task: "P004-TSK-003", acc: 2_885_000, paused: true } };
        rerender();
      });
      await openScene(page, "mine-timer", theme, desktop);
      // The person in the prototype has no Settings and no choice of location beside it, and another name.
      for (const one of [page, prototype])
        await one.locator(".viewas").evaluate((button) => (button.style.width = "160px"));
      for (const part of ["[aria-label=Settings]", ".locsel"])
        await page.locator(`.topbar ${part}`).evaluate((one) => one.remove());
      await expectEasyToUse(page, "My Work with a timer");
      await expectSamePicture(page, prototype, { "running task": ".runbar", "in the top bar": ".tmr" });
      await expectSameWords(page, prototype, "main.content :is(.runbar, td .row)");

      const stopped = await openPrototypePage(browser, "task-P004-TSK-019", { theme });
      await openScene(page, "task-stopped", theme, desktop);
      await expectSamePart(page, stopped, "stopped", ".ban.danger");
      await expectSameWords(page, stopped, "main.content .ban.danger");
      for (const one of [page, stopped]) await one.getByRole("button", { name: "Edit time with reason" }).click();
      await expectEasyToUse(page, "Edit tracked time");
      await expectSameWords(page, stopped, ".ov.on label");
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

for (const scene of [
  "work",
  "work-empty",
  "work-quiet",
  "mine",
  "mine-private",
  "mine-timer",
  "mine-stopped",
  "mine-empty",
  "mine-none",
  "search",
  "search-none",
  "search-tasks",
  "projects",
  "projects-empty",
  "tasks",
  "tasks-board",
  "tasks-table",
  "tasks-gantt",
  "tasks-odd-board",
  "tasks-odd-gantt",
  "tasks-none-match",
  "project",
  "project-empty",
  "project-archived",
  "task",
  "task-done",
  "task-stopped",
  "task-full",
  "checks",
  "checks-all",
  "checks-empty",
  "checks-no-list",
  "checks-no-device",
  "timesheets",
  "timesheets-empty",
  "timesheets-mine",
  "timesheets-draft",
  "timesheets-returned",
  "timesheets-seen",
  "timesheets-one",
  "reports",
  "reports-empty",
  "reports-mine",
  "reports-full",
  "untagged",
  "untagged-empty",
  "untagged-mine",
  "estimates",
  "estimates-empty",
  "estimates-odd",
  "clients",
  "clients-empty",
  "clients-odd",
  "clients-read",
  "rates",
  "rates-empty",
  "rates-odd",
  "budgets",
  "budgets-empty",
  "budgets-odd",
  "recurring",
  "recurring-empty",
  "templates",
  "templates-empty",
  "fields",
  "fields-empty",
  "org",
  "org-empty",
]) {
  test(`on a phone nothing is cut off: ${scene}`, async ({ page }) => {
    await openScene(page, scene, "light", phone);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(phone.width);
    await expectEasyToUse(page, scene);
  });
}
