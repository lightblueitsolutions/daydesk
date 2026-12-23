import { expect, test, type Browser } from "@playwright/test";
import { expectSamePicture, expectSameWords, openPrototype, openScene, type Theme } from "../pictures/compare";
import { expectEasyToUse } from "./easy-to-use";

// Tall enough for the four locations and the whole menu.
const desktop = { width: 1280, height: 1800 };
const phone = { width: 360, height: 740 };

/**
 * The prototype without what later milestones add: the offline store and the promise to
 * keep 7 days on the PC (M6). A PC that isn't set up, or that is the employee's own, tells nothing of its network. A PC that isn't set up has no use, owner or person yet. With what
 * the prototype doesn't have: the monitoring notice, which 06-build-plan.md M2 asks for, and Cancel key (04-architecture.md 3.1). Its Screenshots line contradicts
 * its own Capture Settings page, which is right.
 */
async function openPrototypePage(browser: Browser, address: string, options: { theme: Theme; state?: string }) {
  const page = await openPrototype(browser, address, { ...options, viewport: desktop });
  await page.evaluate(() => {
    const all = (selector: string) => [...document.querySelectorAll<HTMLElement>(selector)];
    const isList = location.hash === "#mon-pcs";
    const line = document.querySelector(".page-head .muted");
    // Without its data, the page can't say how many seats are used either.
    const failed = document.querySelector(".ban.danger");
    if (failed && line) line.textContent = "Every PC, one panel per location.";
    for (const button of all(".page-head .btn, .stack .ban .btn, .empty .btn"))
      if (isList && (failed ? button.closest(".page-head") : !/^(Request|Download)/.test(button.textContent!)))
        button.remove();

    const edit = all(".page-head .btn").find((button) => /set-up/.test(button.textContent!));
    if (edit) {
      const cancel = document.createElement("button");
      cancel.className = "btn";
      cancel.innerHTML = `<svg width="16" height="16"></svg><span>Cancel key</span>`;
      edit.before(cancel);
    }

    const facts = new Map(all(".kv dt").map((name) => [name.textContent!, name]));
    const set = (name: string, value: string) => (facts.get(name)!.nextElementSibling!.innerHTML = value);
    const shots = facts.get("Screenshots")?.nextElementSibling;
    const place = facts.get("Location")?.nextElementSibling?.textContent;
    if (shots?.textContent === "10 min (company default)")
      shots.textContent = place === "Mumbai Branch" ? "10 min, blurred (Mumbai Branch)" : "5 min (company default)";
    if (shots && facts.get("PC use")!.nextElementSibling!.textContent === "Multi-user")
      shots.textContent = "Per account";
    if (shots && place === "Warehouse") shots.textContent = "15 min (Warehouse)";
    for (const name of location.hash === "#pc-PC-028" ? ["Screenshots"] : []) {
      facts.get(name)?.nextElementSibling?.remove();
      facts.get(name)?.remove();
    }
    const mode = facts.get("Mode");
    if (mode) {
      const each = facts.get("PC use")!.nextElementSibling!.textContent === "Multi-user";
      const waiting = /Waiting|Unassigned/.test(document.querySelector(".stack > .ban")?.textContent ?? "");
      const notice = document.createElement("dt");
      notice.textContent = "Notice";
      const value = document.createElement("dd");
      value.textContent = each ? "Per account" : waiting ? "—" : "Not confirmed yet";
      mode.nextElementSibling!.after(notice, value);
    }
    const [network, recent] = all(".stack > .grid.g2 > .card");
    const says = (panel: HTMLElement, words: string) =>
      (panel.querySelector(".scroll, table, .empty")!.outerHTML = `<div class="empty">${words}</div>`);
    if (network && location.hash === "#pc-PC-025") says(network, "Not collected on an employee-owned PC.");
    if (network && /PC-02[89]/.test(location.hash)) says(network, "Nothing here yet.");
    if (recent?.querySelector(".empty")) says(recent, "Nothing captured yet.");
    for (const cell of recent?.querySelectorAll("td") ?? [])
      cell.innerHTML = cell.innerHTML.replace("1 failed Windows sign-ins", "1 failed Windows sign-in");
    if (/Offline/.test(document.querySelector(".page-head .badge")?.textContent ?? ""))
      set("Signed in now", facts.get("Signed in now")!.nextElementSibling!.innerHTML.replace(/^[^<]*/, "— "));
    if (location.hash === "#pc-PC-028") {
      line?.remove();
      for (const name of ["PC use", "Ownership", "Mode"]) set(name, "—");
      set("Area", "Front Desk");
    }

    // A column of buttons has a name that is only read aloud.
    for (const head of all("th:empty")) head.innerHTML = '<span class="sr">Actions</span>';
    for (const badge of all(".badge")) badge.innerHTML = badge.innerHTML.replace("Unmatched", "Not matched");
    for (const note of all(".note"))
      note.textContent = note
        .textContent!.replace("Unmatched", "Not matched")
        .replace("are ignored silently", "are ignored")
        .replace(/ Which features can be limited.*/, "");
    for (const row of all(".cb > .scroll tr, .cb > table tr")) {
      if (!/Windows account/.test(row.closest("table")!.textContent!)) break;
      const now = row.children[3]!;
      const notice = now.cloneNode() as HTMLElement;
      notice.textContent = now.tagName === "TH" ? "Notice" : "Not confirmed yet";
      notice.dataset.l = "Notice";
      now.after(notice);
    }

    for (const row of all(".t tbody tr")) {
      const cell = (name: string) => row.querySelector(`[data-l="${name}"]`)!;
      if (cell("Who")?.textContent === "Unassigned") cell("Use").textContent = cell("Ownership").textContent = "—";
    }
    // 03-screens.md has the sentence without "Retry.", which the button beside it says.
    for (const words of all(".ban.danger b")) words.textContent = words.textContent!.replace(" Retry.", "");
    for (const words of all(".stack > .ban > span"))
      if (words.textContent?.startsWith("Offline"))
        words.textContent = words.textContent.replace(" (up to 7 days kept on the PC, encrypted)", "");
  });
  return page;
}

for (const theme of ["light", "dark"] as const) {
  test.describe(`${theme} view matches the prototype`, () => {
    test("All PCs", async ({ page, browser }) => {
      const prototype = await openPrototypePage(browser, "mon-pcs", { theme });
      await openScene(page, "pcs", theme, desktop);
      await expectEasyToUse(page, "All PCs");
      await expectSamePicture(page, prototype, { page: "main.content", sidebar: ".tree", "top bar": "header.topbar" });
      await expectSameWords(page, prototype, "main.content :is(h1, h2, th, td, .chip, .ban)");
    });

    for (const state of ["loading", "empty", "error"]) {
      test(`All PCs, ${state}`, async ({ page, browser }) => {
        const prototype = await openPrototypePage(browser, "mon-pcs", { theme, state });
        await openScene(page, `pcs-${state}`, theme, desktop);
        await expectSamePicture(page, prototype, { page: "main.content" });
        await expectSameWords(page, prototype, "main.content :is(.empty, .ban)");
      });
    }

    for (const [scene, number] of [
      ["clock", "PC-010"],
      ["multi", "PC-019"],
      ["multi-own", "PC-018"],
      ["offline", "PC-012"],
      ["own", "PC-025"],
      ["shared", "PC-023"],
      ["stopped", "PC-016"],
      ["unassigned", "PC-028"],
      ["waiting", "PC-029"],
    ] as const) {
      test(`One PC, ${scene}`, async ({ page, browser }) => {
        const prototype = await openPrototypePage(browser, `pc-${number}`, { theme });
        await openScene(page, `pc-${scene}`, theme, desktop);
        await expectEasyToUse(page, number);
        await expectSamePicture(page, prototype, { page: "main.content", "top bar": "header.topbar" });
        await expectSameWords(page, prototype, "main.content :is(h1, h2, dt, dd, th, td, .note, .ban, .page-head)");
      });
    }
  });
}

test("a phone shows each PC as a card, and nothing is cut off", async ({ page }) => {
  for (const scene of ["pcs", "pcs-empty", "pc-clock", "pc-multi", "pc-own", "pc-unassigned"]) {
    await openScene(page, scene, "light", phone);
    expect(await page.evaluate(() => document.documentElement.scrollWidth), scene).toBe(phone.width);
    await expectEasyToUse(page, scene);
  }
});
