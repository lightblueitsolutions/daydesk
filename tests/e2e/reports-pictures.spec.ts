import { expect, test, type Browser } from "./test";
import { expectSamePicture, expectSameWords, openPrototype, openScene, type Theme } from "../pictures/compare";
import { expectEasyToUse } from "./easy-to-use";
import { menuParts } from "./menu";

const desktop = { width: 1280, height: 2100 };
const phone = { width: 360, height: 740 };

/** The prototype with the days of a report in boxes that open the
 * browser's calendar, as every other day in DayDesk. The scorecard can't be scheduled, so another report stands there.
 * An import asks what is in the file, and its preview has as many rows as the file. */
async function openPrototypePage(browser: Browser, address: string, theme: Theme, state?: string) {
  const page = await openPrototype(browser, address, { theme, state, viewport: desktop });
  await page.evaluate(() => {
    for (const button of document.querySelectorAll(".empty .btn"))
      if (button.textContent === "Back to normal view") button.remove();
    // For people who listen to the page, the column of buttons has a name.
    for (const head of document.querySelectorAll("main th:empty")) head.innerHTML = '<span class="sr">Actions</span>';
    for (const cell of document.querySelectorAll("main td")) {
      const said: Record<string, string> = {
        "Attendance — daily": "Attendance",
        "Weekly scorecard": "Worked and idle time",
        "Budget burn — projects": "Budget burn",
        "Mondays 08:30": "Weekly, Mondays 08:30",
      };
      const words = said[cell.textContent!.trim()];
      if (words) cell.textContent = words;
    }
    for (const [name, day] of [
      ["From", "2026-12-15"],
      ["To", "2026-12-21"],
    ] as const) {
      const box = document.createElement("input");
      Object.assign(box, { type: "date", className: "inp", value: day });
      document.querySelector(`select[aria-label="${name}"]`)?.replaceWith(box);
    }
  });
  return page;
}

const states = ["loading", "empty", "error"];
const screens = [
  { name: "Standard reports", address: "rep-list", scene: "report-list" },
  { name: "One report", address: "report-attendance", scene: "report", states: ["loading"] },
  { name: "Scheduled emails", address: "rep-schedules", scene: "schedules" },
  { name: "Weekly scorecard", address: "rep-scorecard", scene: "scorecard" },
  { name: "Targets", address: "mon-targets", scene: "targets", sidebar: true },
];

for (const theme of ["light", "dark"] as const) {
  test.describe(`${theme} view matches the prototype`, () => {
    for (const { name, address, scene, sidebar, states: own = states } of screens) {
      test(name, async ({ page, browser }) => {
        const prototype = await openPrototypePage(browser, address, theme);
        await openScene(page, scene, theme, desktop);
        await expectEasyToUse(page, name);
        await expectSamePicture(page, prototype, {
          page: "main.content",
          // The prototype gives reports a menu of their own. Here they stand in the menus of both modules.
          ...(sidebar && { ...menuParts, "top bar": "header.topbar" }),
        });
        await expectSameWords(page, prototype, "main.content :is(h1, h2, th, td, .page-head p, .card p, label, .ts)");
      });

      for (const state of own)
        test(`${name}, ${state}`, async ({ page, browser }) => {
          const prototype = await openPrototypePage(browser, address, theme, state);
          await openScene(page, `${scene}-${state}`, theme, desktop);
          await expectSamePicture(page, prototype, { page: "main.content" });
          await expectSameWords(page, prototype, "main.content :is(.empty, .ban)");
        });
    }

    test("Schedule a report", async ({ page, browser }) => {
      const prototype = await openPrototypePage(browser, "rep-schedules", theme);
      await openScene(page, "schedules", theme, desktop);
      for (const one of [page, prototype]) await one.getByRole("button", { name: "Schedule a report" }).first().click();
      await expectEasyToUse(page, "Schedule a report");
      await expectSameWords(page, prototype, ":is(dialog, .ov) :is(h2, label)");
      await expect(page.getByRole("dialog").locator(".sc-chip")).toHaveText("Arjun Menon");
      for (const one of [page, prototype])
        await expect(one.getByRole("button", { name: "Save", exact: true })).toBeVisible();
    });

    test("Import from spreadsheet", async ({ page, browser }) => {
      const prototype = await openPrototypePage(browser, "set-import", theme);
      const panels = "main.content :is(h1, h2, .page-head p, .g4 p)";
      await openScene(page, "import", theme, desktop);
      // The choice of what is in the file is new, and the prototype's own hint about its demo isn't there.
      await prototype.evaluate(() => {
        const [button, hint] = document.querySelectorAll("main .stack > .card label.btn, main .stack > .card .hint");
        const choice = document.createElement("select");
        choice.className = "inp";
        choice.style.width = "160px";
        choice.innerHTML = "<option>Users</option>";
        const row = document.createElement("div");
        row.className = "row";
        button!.before(row);
        row.append(choice, button!);
        hint!.remove();
      });
      await expectEasyToUse(page, "Import");
      await expectSamePicture(page, prototype, { page: "main.content" });
      await expectSameWords(page, prototype, panels);

      await prototype.evaluate("ACT['imp-file']()");
      await openScene(page, "import-preview", theme, desktop);
      await prototype.evaluate(() => {
        document.querySelector("main .ban .sp")!.innerHTML =
          "<b>3 rows have problems.</b> Fix them and upload again, or import only the 1 good row.";
        document.querySelector("main .btn.pri")!.textContent = "Import 1 good row";
      });
      await expectEasyToUse(page, "Import, preview");
      await expectSamePicture(page, prototype, { page: "main.content" });
      await expectSameWords(page, prototype, "main.content :is(.ban, th, td, .btn.pri)");
    });

    test("Add a target", async ({ page, browser }) => {
      const prototype = await openPrototypePage(browser, "mon-targets", theme);
      await openScene(page, "targets", theme, desktop);
      for (const one of [page, prototype]) await one.getByRole("button", { name: "Add a target" }).click();
      await expectEasyToUse(page, "Add a target");
      await expectSameWords(page, prototype, ":is(dialog, .ov) :is(h2, label)");
    });
  });
}

test("a phone shows each of them without cutting anything off", async ({ page }) => {
  for (const scene of [
    ...["report-list", "report-list-gone", "report-list-empty", "report", "report-odd", "report-large", "report-empty"],
    ...["schedules", "schedules-empty", "import", "import-preview", "import-good", "import-refused", "import-done"],
    ...["scorecard", "scorecard-empty", "targets", "targets-odd", "targets-empty"],
  ]) {
    await openScene(page, scene, "light", phone);
    expect(await page.evaluate(() => document.documentElement.scrollWidth), scene).toBe(phone.width);
    await expectEasyToUse(page, scene);
  }
});
