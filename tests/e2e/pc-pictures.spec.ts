import { expect, test, type Browser } from "./test";
import { expectSamePicture, expectSameWords, openPrototype, openScene, type Theme } from "../pictures/compare";
import { demoPc } from "@/app/fixtures/pcs";
import { deviceWords, formWords } from "@/modules/pcs/pc";
import { expectEasyToUse } from "./easy-to-use";

// Tall enough for the four locations and the whole menu.
const desktop = { width: 1280, height: 1800 };
const phone = { width: 360, height: 740 };

const newPanels = ["Who used this PC", "This PC joined before", "Network connections"];
const numbers = Array.from({ length: 30 }, (_, place) => `PC-${String(place + 1).padStart(3, "0")}`);
const prototypeLacks = {
  today: "22 Dec",
  devices: Object.fromEntries(
    numbers.map((number) => {
      const { deviceNumber, hardware, ownership } = demoPc(number);
      return [
        number,
        {
          device: deviceNumber && deviceWords(deviceNumber),
          uuid: ownership !== "employee" && hardware?.uuid,
          form: ownership !== "employee" && hardware?.form && formWords[hardware.form],
        },
      ];
    }),
  ),
};

/**
 * The prototype without what later milestones add: the offline store and the promise to
 * keep 7 days on the PC (M6). A PC that isn't set up, or that is the employee's own, tells nothing of its network. A PC that isn't set up has no use, owner or person yet. With what
 * the prototype doesn't have: the monitoring notice, which 06-build-plan.md M2 asks for, and Cancel key (04-architecture.md 3.1). Its Screenshots line contradicts
 * its own Capture Settings page, which is right.
 * And with what was asked for after the prototype: a device ID and the UUID beside the hardware, the day in Last seen, when a PC joined, and its type.
 * The panel of its connections became fuller, and who used the PC is new: `newPanels` are compared with nothing.
 */
async function openPrototypePage(browser: Browser, address: string, options: { theme: Theme; state?: string }) {
  const page = await openPrototype(browser, address, { ...options, viewport: desktop });
  await page.evaluate(({ devices, today }) => {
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
    const fact = (before: string, name: string, value: string, mono = false) => {
      const place = facts.get(before);
      place?.insertAdjacentHTML("beforebegin", `<dt>${name}</dt><dd class="${mono ? "mono" : ""}">${value}</dd>`);
    };
    const number = location.hash.slice("#pc-".length);
    const { device, uuid, form } = devices[number] ?? {};
    const half = (words: string) => `<span style="white-space:nowrap">${words}</span>`;
    const later =
      '<span class="subtle" style="font-family:var(--font-sans)">Given once this PC is set up and in contact</span>';
    const id = device ? `${half(device.slice(0, 9))} ${half(device.slice(10))}` : later;
    const ourId = `<dt>Device ID</dt><dd class="mono">${id}</dd>`;
    const hardware = all(".card").find((panel) => /^Hardware inventory/.test(panel.textContent!.trim()));
    const listed = hardware?.querySelector(".kv");
    if (uuid) listed!.insertAdjacentHTML("afterbegin", `<dt>Computer's UUID</dt><dd class="mono">${uuid}</dd>`);
    if (listed) listed.insertAdjacentHTML("afterbegin", ourId);
    fact("Screenshots", "Joined", "02 Nov 2026, 10:12", true);
    if (form) fact("Make, model", "Type", form);
    for (const name of location.hash === "#pc-PC-028" ? ["Screenshots"] : []) {
      facts.get(name)?.nextElementSibling?.remove();
      facts.get(name)?.remove();
    }
    const lastSeen = facts.get("Last seen")?.nextElementSibling;
    if (lastSeen && /^\d\d:\d\d$/.test(lastSeen.textContent!))
      lastSeen.textContent = `${today} ${lastSeen.textContent}`;
    for (const row of isList ? all(".t tbody tr") : []) {
      const cell = (name: string) => row.querySelector(`[data-l="${name}"]`)!;
      const lines = (first: string, second: string) =>
        `<div style="padding-block:4px"><span class="mono">${first}</span><div class="small muted"><span class="mono">${second}</span></div></div>`;
      const seen = cell("Last seen").textContent!.split(" ");
      cell("Last seen").innerHTML = lines(seen.slice(0, -1).join(" ") || today, seen.at(-1)!);
    }

    const [network, recent] = all(".stack > .grid.g2 > .card");
    const says = (panel: HTMLElement, words: string) =>
      (panel.querySelector(".scroll, table, .empty")!.outerHTML = `<div class="empty">${words}</div>`);
    network?.closest(".grid")!.replaceWith(recent!);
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
  }, prototypeLacks);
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
        for (const title of newPanels)
          await page
            .locator(".stack > .card", { has: page.getByRole("heading", { name: title }) })
            .evaluateAll((panels) => panels.forEach((panel) => panel.setAttribute("hidden", "")));
        await expectSamePicture(page, prototype, { page: "main.content", "top bar": "header.topbar" });
        await expectSameWords(page, prototype, "main.content :is(h1, h2, dt, dd, th, td, .note, .ban, .page-head)");
      });
    }
  });
}

test("a phone shows each PC as a card, and nothing is cut off", async ({ page }) => {
  for (const scene of [
    "pcs",
    "pcs-empty",
    "pc-again",
    "pc-clock",
    "pc-multi",
    "pc-own",
    "pc-unassigned",
    "pc-maybe",
    "pc-before",
  ]) {
    await openScene(page, scene, "light", phone);
    expect(await page.evaluate(() => document.documentElement.scrollWidth), scene).toBe(phone.width);
    await expectEasyToUse(page, scene);
  }
});

test("One PC says who used it, from when to when, also before it was removed and joined again", async ({ page }) => {
  await openScene(page, "pc-again", "light", desktop);
  const panel = (title: string) =>
    page.locator(".stack > .card", { has: page.getByRole("heading", { name: title, exact: true }) });
  const row = (title: string, name: RegExp) => panel(title).getByRole("row", { name });

  const now = row("Who used this PC", /Rohan Kulkarni/);
  await expect(now).toContainText(/30 Nov 2026\s*09:04/);
  for (const words of ["Their own PC (Personal)", "PC-012", "Until now", "22 days 2h"])
    await expect(now).toContainText(words);
  const before = row("Who used this PC", /Leela Mohan/);
  await expect(before).toContainText(/PC-004\s*04 Mar 2026\s*10:00\s*30 Oct 2026\s*17:20\s*240 days 7h/);
  await expect(panel("Who used this PC")).toContainText(
    "DayDesk knows who had this PC since 04 Mar 2026, 10:00. Who used it before was never recorded.",
  );
  await expect(row("This PC joined before", /PC-004/)).toContainText("DEX-HO-OLD-04");

  const last = row("Network connections", /Wi-Fi/);
  await expect(last).toContainText(/19 Dec 2026\s*09:05/);
  for (const words of ["Not known", "PC last seen", "9h 47m", "at least"]) await expect(last).toContainText(words);
  await expect(page.getByRole("link", { name: "All of this PC" })).toHaveAttribute("href", "/mon-network?pc=PC-012");

  // No table is cut off on a small laptop.
  expect(
    await page
      .locator(".stack .scroll")
      .evaluateAll((all) => all.filter((of) => of.scrollWidth > of.clientWidth).length),
  ).toBe(0);
});

test("One PC says plainly what it doesn't have", async ({ page }) => {
  await openScene(page, "pc-own", "light", desktop);
  await expect(page.getByText("Not collected on an employee-owned PC.")).toBeVisible();
  await openScene(page, "pc-unassigned", "light", desktop);
  await expect(page.getByText("Given once this PC is set up and in contact")).toBeVisible();
  await expect(page.getByText("Nobody yet, or nobody whom you see.")).toBeVisible();
});

test("the device ID and the computer's UUID stand on One PC, and in no list", async ({ page }) => {
  const { deviceNumber, hardware } = demoPc("PC-010");
  await openScene(page, "pc-clock", "light", desktop);
  const panel = page.locator(".card", { has: page.getByRole("heading", { name: "Hardware inventory" }) });
  await expect(panel).toContainText(deviceWords(deviceNumber!));
  await expect(panel).toContainText(hardware!.uuid!);
  for (const scene of ["pcs", "network"]) {
    await openScene(page, scene, "light", desktop);
    await expect(page.getByText("PC-010").first()).toBeVisible();
    await expect(page.locator("body")).not.toContainText(deviceWords(deviceNumber!));
    await expect(page.locator("body")).not.toContainText(hardware!.uuid!);
  }
});

test("an Admin is asked whether a PC is an earlier one, and has to choose", async ({ page }) => {
  await openScene(page, "pc-maybe", "light", desktop);
  await expect(page.getByText("This may be PC-004 again.")).toBeVisible();
  await page.getByRole("button", { name: "Say if it is" }).click();
  const popup = page.getByRole("dialog");
  await expect(popup).toContainText("Is PC-010 the PC that was PC-004?");
  await expect(popup.getByLabel("Is it the same PC?")).toHaveValue("");
  await expectEasyToUse(page, "Is it the same PC?");
});

test("the earlier number of a PC leads to the one that it has now", async ({ page }) => {
  await openScene(page, "pc-before", "light", desktop);
  await expect(page.getByText("DayDesk was installed on this PC again")).toBeVisible();
  await expect(page.getByRole("link", { name: "Open PC-030" })).toHaveAttribute("href", "/pc-PC-030");
});
